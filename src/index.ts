/** Portable PG v1 document model. No host or DOM APIs are used. */
export type Value = string | number | boolean;
export type Entity = {
  id: string;
  labels: string[];
  props: Record<string, Value[]>;
  from?: string;
  to?: string;
  dir?: "->" | "--";
};
export type GraphDocument = {
  graph: { nodes: Record<string, Entity>; edges: Record<string, Entity> };
  layout: { pos: Record<string, number[]>; path: Record<string, number[][]> };
  revision: number;
  events: any[];
};
export interface PgSerializable {
  toPGString(): string;
}
export type Position = readonly [x: number, y: number];
export type Node<TData> = {
  readonly id: string;
  readonly position: Position | null;
  readonly data: TData;
};
type NodeInput<T> = T | null | Promise<T | null>;
export type NodeFactory<TData> = () => NodeInput<Node<TData>>;
export type NodeUpdater<TData> = (currentData: TData) => NodeInput<TData>;

/** The host owns input collection. Returning null cancels the operation. */
export async function createNode<TData>(
  factory: NodeFactory<TData>,
): Promise<Node<TData> | null> {
  return factory();
}

export async function updateNode<TData>(
  node: Node<TData>,
  updater: NodeUpdater<TData>,
): Promise<Node<TData> | null> {
  const data = await updater(node.data);
  return data === null ? null : { ...node, data };
}

export interface DataReader<TData extends PgSerializable> {
  fromPGString(text: string): TData;
  fromLegacyNode?(node: Pick<Entity, "id" | "labels" | "props">): TData;
}
export type Action = { actor: string; expectedRevision: number; ops: any[] };
export type ActionResult =
  | { ok: true; document: GraphDocument; revision: number }
  | {
      ok: false;
      error: string;
      revision: number;
      conflict?: boolean;
      cancelled?: boolean;
    };
export type NodeDeletionRequest = { node: Entity; connectedEdges: Entity[] };
export type ActionConfirmationOptions = {
  confirmNodeDeletion?: (
    request: NodeDeletionRequest,
  ) => boolean | Promise<boolean>;
};

const own = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o, k);

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

const obj = (v: any) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const fail: (message: string) => never = (message) => {
  throw new Error(message);
};

const blank = (): GraphDocument => ({
  graph: { nodes: {}, edges: {} },
  layout: { pos: {}, path: {} },
  revision: 0,
  events: [],
});

const put = (o: any, k: string, v: any) =>
  Object.defineProperty(o, k, {
    value: v,
    writable: true,
    configurable: true,
    enumerable: true,
  });

const ident = (s: any) => typeof s === "string" && s.length > 0;

const idText = (s: string) =>
  !s.includes(":") &&
  /^[^\x00-\x20<>"{}|\\^`:,#'-][^\x00-\x20<>"{}|\\^`]*$/u.test(s)
    ? s
    : JSON.stringify(s);

const point = (p: any) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every((n: any) => typeof n === "number" && Number.isFinite(n));

const path = (p: any) => Array.isArray(p) && p.length > 0 && p.every(point);

const sorted = (x: any): any =>
  Array.isArray(x)
    ? x.map(sorted)
    : obj(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, sorted(x[k])]),
        )
      : x;

const equal = (a: any, b: any) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const entityEqual = (a: Entity, b: Entity) =>
  !!a &&
  !!b &&
  equal(
    { ...a, labels: [...a.labels].sort() },
    { ...b, labels: [...b.labels].sort() },
  );

const labels = (v: any) => {
  if (
    !Array.isArray(v) ||
    v.some((x) => !ident(x)) ||
    new Set(v).size !== v.length
  )
    fail("Некорректный список меток или ключей");
  return [...v];
};

const props = (v: any) => {
  if (!obj(v)) fail("Ожидался словарь свойств");
  for (const [k, values] of Object.entries(v))
    if (
      !ident(k) ||
      !Array.isArray(values) ||
      !values.length ||
      values.some(
        (x) =>
          !(
            typeof x === "string" ||
            typeof x === "boolean" ||
            (typeof x === "number" && Number.isFinite(x))
          ),
      )
    )
      fail("Некорректное свойство " + k);
  return clone(v);
};

// PG permits quoted identifiers and unquoted Unicode identifiers. Statements are one physical line.
function parseLine(line: string): { kind: "node" | "edge"; entity: Entity } {
  let i = 0;

  const ws = () => {
    while (i < line.length && /[\t ]/.test(line[i])) i++;
  };

  const token = (stops = "") => {
    ws();
    if (line[i] === '"' || line[i] === "'") {
      const quote = line[i++];
      let raw = "";
      while (i < line.length && line[i] !== quote) {
        if (line[i] === "\\") {
          raw += line[i++];
          if (i >= line.length) fail("Незавершённое экранирование");
          raw += line[i++];
        } else raw += line[i++];
      }
      if (line[i++] !== quote) fail("Незакрытая строка");
      try {
        if (quote === '"') return JSON.parse('"' + raw + '"');
        return JSON.parse(
          '"' + raw.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"',
        );
      } catch {
        return fail("Некорректная строка");
      }
    }
    const start = i;
    while (
      i < line.length &&
      !/[\x00-\x20<>"{}|\\^`]/u.test(line[i]) &&
      !stops.includes(line[i])
    )
      i++;
    const s = line.slice(start, i);
    if (!s || /^[:,#'-]/u.test(s)) fail("Ожидался идентификатор");
    return s;
  };

  ws();
  const firstQuoted = line[i] === '"' || line[i] === "'";
  const first = token();
  let id = first,
    kind: "node" | "edge" = "node",
    from: string | undefined,
    to: string | undefined,
    dir: any;
  // For an unquoted edge ID the token includes its terminating colon.
  let edgeAhead = false;
  if (!firstQuoted && first.endsWith(":")) {
    const saved = i;
    try {
      token();
      ws();
      edgeAhead = ["->", "--"].includes(line.slice(i, i + 2));
    } catch {
      // Without a look-ahead token, this is a node rather than an edge.
    }
    i = saved;
  }
  if (edgeAhead) {
    kind = "edge";
    id = first.slice(0, -1);
    if (!id) fail("Пустой ID связи");
    from = token();
    ws();
    dir = line.slice(i, i + 2);
    if (dir !== "->" && dir !== "--") fail("Ожидался знак связи");
    i += 2;
    to = token();
  } else if (line[i] === ":") {
    kind = "edge";
    i++;
    from = token();
    ws();
    dir = line.slice(i, i + 2);
    if (dir !== "->" && dir !== "--") fail("Ожидался знак связи");
    i += 2;
    to = token();
  }
  const ls: string[] = [],
    ps: Record<string, Value[]> = {};
  let seenProp = false;
  while (true) {
    ws();
    if (i >= line.length || line[i] === "#") break;
    if (line[i] === ":") {
      if (seenProp) fail("Метка после свойства");
      i++;
      const l = token();
      if (!ident(l)) fail("Пустая метка");
      if (!ls.includes(l)) ls.push(l);
      continue;
    }
    seenProp = true;
    let key: string;
    if (line[i] === '"' || line[i] === "'") key = token(":");
    else {
      const start = i;
      while (i < line.length && !/[\x00-\x20<>"{}|\\^`]/u.test(line[i])) i++;
      const word = line.slice(start, i);
      const end =
        word.endsWith(":") && line.slice(i).trim()
          ? word.lastIndexOf(":")
          : word.indexOf(":");
      if (end < 1) fail("Ожидалось свойство");
      key = word.slice(0, end);
      i = start + end;
      if (/^[:,#'-]/u.test(key)) fail("Некорректный ключ");
    }
    if (!ident(key)) fail("Пустой ключ");
    if (line[i] !== ":") fail("Ожидалось свойство");
    i++;
    const values: Value[] = [];
    for (;;) {
      ws();
      let v: any;
      if (line[i] === '"' || line[i] === "'") v = token();
      else {
        const start = i;
        while (i < line.length && !/[\s,]/.test(line[i])) i++;
        const raw = line.slice(start, i);
        if (!raw) fail("Ожидалось значение");
        if (raw === "true" || raw === "false") v = raw === "true";
        else if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
          v = Number(raw);
          if (!Number.isFinite(v)) fail("Неконечное число");
        } else {
          if (/^[:,#'-]/.test(raw) || /[<>"{}|\\^`]/.test(raw))
            fail("Некорректное значение");
          v = raw;
        }
      }
      values.push(v);
      ws();
      if (line[i] !== ",") break;
      i++;
    }
    put(ps, key, own(ps, key) ? [...ps[key], ...values] : values);
  }
  if (!ident(id)) fail("Пустой ID");
  return {
    kind,
    entity:
      kind === "node"
        ? { id, labels: ls, props: ps }
        : { id, from, to, dir, labels: ls, props: ps },
  };
}

function entityLine(e: Entity, kind: "node" | "edge"): string {
  const prefix =
    kind === "node"
      ? idText(e.id)
      : `${idText(e.id)}: ${idText(e.from!)} ${e.dir} ${idText(e.to!)}`;
  return [
    prefix,
    ...e.labels.map((l) => ":" + idText(l)),
    ...Object.keys(e.props).map(
      (k) =>
        idText(k) + ":" + e.props[k].map((v) => JSON.stringify(v)).join(","),
    ),
  ].join(" ");
}

function validateState(d: GraphDocument) {
  for (const e of Object.values(d.graph.edges))
    if (!own(d.graph.nodes, e.from!) || !own(d.graph.nodes, e.to!))
      fail("Связь " + e.id + " ссылается на отсутствующий узел");
  for (const [id, p] of Object.entries(d.layout.pos))
    if (!own(d.graph.nodes, id) || !point(p))
      fail("Некорректная позиция " + id);
  for (const [id, p] of Object.entries(d.layout.path))
    if (!own(d.graph.edges, id) || !path(p)) fail("Некорректный маршрут " + id);
}

function applyOps(d: GraphDocument, ops: any[]) {
  if (!Array.isArray(ops) || !ops.length)
    fail("Ожидался непустой список команд");
  for (const op of ops) {
    if (!obj(op) || !ident(op.id) || typeof op.op !== "string")
      fail("Некорректная команда");
    const allowed: Record<string, string[]> = {
      "node.add": ["labels", "props"],
      "edge.add": ["from", "to", "dir", "labels", "props"],
      "node.update": ["set", "unset", "addLabels", "dropLabels"],
      "edge.update": [
        "from",
        "to",
        "dir",
        "set",
        "unset",
        "addLabels",
        "dropLabels",
      ],
      "node.remove": [],
      "edge.remove": [],
      "layout.setNodePosition": ["pos"],
      "layout.setEdgePath": ["via"],
    };
    if (!own(allowed, op.op)) fail("Неизвестная команда " + op.op);
    if (
      Object.keys(op).some(
        (k) => !["op", "id", ...allowed[op.op]].includes(k),
      ) ||
      Object.keys(op).some(
        (k) =>
          op[k] === null &&
          !(op.op === "layout.setNodePosition" && k === "pos"),
      )
    )
      fail("Некорректные аргументы команды " + op.op);
    const id = op.id;
    const nodes = d.graph.nodes,
      edges = d.graph.edges;
    if (op.op === "node.add" || op.op === "edge.add") {
      const isNode = op.op === "node.add",
        dict = isNode ? nodes : edges;
      if (own(dict, id)) fail("ID уже существует: " + id);
      const e: Entity = {
        id,
        labels: labels(op.labels ?? []),
        props: props(op.props ?? {}),
      };
      if (!isNode) {
        if (
          !ident(op.from) ||
          !ident(op.to) ||
          !own(nodes, op.from) ||
          !own(nodes, op.to) ||
          !["->", "--"].includes(op.dir ?? "->")
        )
          fail("Некорректные концы или направление связи " + id);
        e.from = op.from;
        e.to = op.to;
        e.dir = op.dir ?? "->";
      }
      put(dict, id, e);
    } else if (op.op === "node.update" || op.op === "edge.update") {
      const isNode = op.op === "node.update",
        dict = isNode ? nodes : edges;
      if (!own(dict, id)) fail("Не найдена сущность " + id);
      const e = dict[id];
      const set = props(op.set ?? {}),
        unset = labels(op.unset ?? []),
        add = labels(op.addLabels ?? []),
        drop = labels(op.dropLabels ?? []);
      if (unset.some((k) => own(set, k)) || add.some((k) => drop.includes(k)))
        fail("Противоречивое изменение " + id);
      for (const k of unset) delete e.props[k];
      for (const [k, v] of Object.entries(set)) put(e.props, k, v);
      e.labels = e.labels.filter((l) => !drop.includes(l));
      for (const l of add) if (!e.labels.includes(l)) e.labels.push(l);
      if (!isNode) {
        for (const k of ["from", "to"] as const)
          if (op[k] !== undefined) {
            if (!ident(op[k]) || !own(nodes, op[k]))
              fail("Не найден конец связи");
            e[k] = op[k];
          }
        if (op.dir !== undefined) {
          if (!["->", "--"].includes(op.dir)) fail("Некорректное направление");
          e.dir = op.dir;
        }
      }
    } else if (op.op === "node.remove") {
      if (!own(nodes, id)) fail("Не найден узел " + id);
      delete nodes[id];
      delete d.layout.pos[id];
      for (const [eid, e] of Object.entries(edges))
        if (e.from === id || e.to === id) {
          delete edges[eid];
          delete d.layout.path[eid];
        }
    } else if (op.op === "edge.remove") {
      if (!own(edges, id)) fail("Не найдена связь " + id);
      delete edges[id];
      delete d.layout.path[id];
    } else if (op.op === "layout.setNodePosition") {
      if (!own(nodes, id) || !(op.pos === null || point(op.pos)))
        fail("Некорректная позиция узла " + id);
      if (op.pos === null) delete d.layout.pos[id];
      else put(d.layout.pos, id, clone(op.pos));
    } else if (op.op === "layout.setEdgePath") {
      if (!own(edges, id) || !Array.isArray(op.via) || !op.via.every(point))
        fail("Некорректный маршрут связи " + id);
      if (!op.via.length) delete d.layout.path[id];
      else put(d.layout.path, id, clone(op.via));
    } else fail("Неизвестная команда " + op.op);
  }
  validateState(d);
}

const parts = ["node", "edge", "pos", "path"] as const;

const dict = (d: GraphDocument, p: string): any =>
  p === "node"
    ? d.graph.nodes
    : p === "edge"
      ? d.graph.edges
      : p === "pos"
        ? d.layout.pos
        : d.layout.path;

function difference(a: GraphDocument, b: GraphDocument) {
  const out: any[] = [];
  for (const p of parts) {
    const x = dict(a, p),
      y = dict(b, p);
    for (const id of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const before = own(x, id) ? x[id] : null,
        after = own(y, id) ? y[id] : null;
      const same =
        before === null || after === null
          ? before === after
          : p === "node" || p === "edge"
            ? entityEqual(before, after)
            : equal(before, after);
      if (!same)
        out.push({
          part: p,
          id,
          before:
            before === null
              ? null
              : p === "node" || p === "edge"
                ? entityLine(before, p)
                : clone(before),
          after:
            after === null
              ? null
              : p === "node" || p === "edge"
                ? entityLine(after, p)
                : clone(after),
        });
    }
  }
  return out;
}

function changeValue(p: string, id: string, v: any) {
  if (v === null) return null;
  if (p === "node" || p === "edge") {
    if (typeof v !== "string") fail("Ожидалась строка PG");
    const parsed = parseLine(v);
    if (parsed.kind !== p || parsed.entity.id !== id)
      fail("Неверная сущность в changes");
    return parsed.entity;
  }
  if (p === "pos" ? !point(v) : !path(v)) fail("Некорректное значение changes");
  return v;
}

function checkEvent(state: GraphDocument, event: any) {
  if (
    !obj(event) ||
    event.rev !== state.revision + 1 ||
    !ident(event.actor) ||
    !Array.isArray(event.changes) ||
    !event.changes.length
  )
    fail("Некорректное событие");
  for (const key of ["undoOf", "redoOf"])
    if (
      key in event &&
      (!Number.isInteger(event[key]) ||
        event[key] < 1 ||
        event[key] >= event.rev)
    )
      fail("Некорректная ссылка " + key);
  if ("undoOf" in event && "redoOf" in event)
    fail("Событие не может быть одновременно undo и redo");
  if (
    Object.keys(event).some(
      (k) =>
        !["rev", "actor", "ops", "changes", "undoOf", "redoOf"].includes(k),
    )
  )
    fail("Неизвестное поле события");
  const next = clone(state);
  applyOps(next, event.ops);
  const expected = difference(state, next),
    observed: any[] = [];
  const seen = new Set<string>();
  for (const c of event.changes) {
    if (
      !obj(c) ||
      !parts.includes(c.part) ||
      !ident(c.id) ||
      !own(c, "before") ||
      !own(c, "after")
    )
      fail("Некорректное изменение");
    const key = JSON.stringify([c.part, c.id]);
    if (seen.has(key)) fail("Повтор изменения");
    seen.add(key);
    const before = changeValue(c.part, c.id, c.before),
      after = changeValue(c.part, c.id, c.after);
    const existing = dict(state, c.part);
    const current = own(existing, c.id) ? existing[c.id] : null;

    const same = (x: any, y: any) =>
      x === null || y === null
        ? x === y
        : c.part === "node" || c.part === "edge"
          ? entityEqual(x, y)
          : equal(x, y);

    if (!same(before, current))
      fail("before не совпадает с предыдущим состоянием: " + c.id);
    if (same(before, after)) fail("Пустое изменение");
    observed.push({ part: c.part, id: c.id, before, after });
  }
  const normalized = expected.map((c) => ({
    part: c.part,
    id: c.id,
    before: changeValue(c.part, c.id, c.before),
    after: changeValue(c.part, c.id, c.after),
  }));

  const byKey = (arr: any[]) =>
    arr.sort((a, b) =>
      JSON.stringify([a.part, a.id]).localeCompare(
        JSON.stringify([b.part, b.id]),
      ),
    );

  // Labels are sets for comparisons.
  const norm = (arr: any[]) =>
    byKey(arr).map((c) => ({
      ...c,
      before:
        c.before && (c.part === "node" || c.part === "edge")
          ? { ...c.before, labels: [...c.before.labels].sort() }
          : c.before,
      after:
        c.after && (c.part === "node" || c.part === "edge")
          ? { ...c.after, labels: [...c.after.labels].sort() }
          : c.after,
    }));

  if (!equal(norm(observed), norm(normalized)))
    fail("changes не совпадает с результатом ops");
  if (event.undoOf || event.redoOf) {
    const ref = state.events[(event.undoOf || event.redoOf) - 1];
    if (event.redoOf && !ref.undoOf) fail("redoOf должен ссылаться на отмену");
    const inverse = ref.changes.map((c: any) => ({
      part: c.part,
      id: c.id,
      before: changeValue(c.part, c.id, c.after),
      after: changeValue(c.part, c.id, c.before),
    }));
    if (!equal(norm(observed), norm(inverse)))
      fail("Изменения отмены не обращают указанное событие");
  }
  next.revision = event.rev;
  next.events.push(clone(event));
  return next;
}

export function parseDocument(text: string): GraphDocument {
  if (typeof text !== "string") fail("Ожидался текст документа");
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const top = blank();
  let section = false,
    editor: any,
    layout: any,
    editorLine = 0,
    layoutLine = 0;
  const events: { value: any; line: number }[] = [];
  let sawEdge = false;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) continue;
    try {
      if (line.startsWith("#@")) {
        section = true;
        const m = /^#@(editor|layout|event) (\{.*\})$/.exec(line);
        if (!m) fail("Неизвестная или некорректная служебная запись");
        let value;
        try {
          value = JSON.parse(m[2]);
        } catch {
          fail("Некорректный служебный JSON");
        }
        if (!obj(value)) fail("Ожидался JSON-объект");
        if (m[1] === "editor") {
          if (editor || layout || events.length)
            fail("Повтор или неверный порядок #@editor");
          editor = value;
          editorLine = n + 1;
        } else if (m[1] === "layout") {
          if (!editor || layout || events.length)
            fail("Повтор или неверный порядок #@layout");
          layout = value;
          layoutLine = n + 1;
        } else {
          if (!layout) fail("Событие до #@layout");
          events.push({ value, line: n + 1 });
        }
      } else {
        if (section) fail("Неизвестная запись в служебном блоке");
        if (line.trimStart().startsWith("#")) continue;
        const parsed = parseLine(line);
        if (parsed.kind === "node" && sawEdge) fail("Узел после связей");
        if (parsed.kind === "edge") sawEdge = true;
        const dst = parsed.kind === "node" ? top.graph.nodes : top.graph.edges;
        if (own(dst, parsed.entity.id)) fail("Повтор ID " + parsed.entity.id);
        put(dst, parsed.entity.id, parsed.entity);
      }
    } catch (e) {
      throw new Error(`Строка ${n + 1}: ${(e as Error).message}`, { cause: e });
    }
  }
  if (!editor || !layout) fail("Отсутствует #@editor или #@layout");
  if (Object.keys(editor).some((k) => !["v", "rev"].includes(k)))
    fail(`Строка ${editorLine}: неизвестное поле #@editor`);
  if (Object.keys(layout).some((k) => !["pos", "path"].includes(k)))
    fail(`Строка ${layoutLine}: неизвестное поле #@layout`);
  if (editor.v !== 1 || !Number.isInteger(editor.rev) || editor.rev < 0)
    fail(`Строка ${editorLine}: некорректная версия или ревизия #@editor`);
  if (!obj(layout.pos) || !obj(layout.path))
    fail(`Строка ${layoutLine}: некорректная #@layout`);
  top.layout = clone(layout);
  try {
    validateState(top);
  } catch (e) {
    fail(`Строка ${layoutLine}: ${(e as Error).message}`);
  }
  let state = blank();
  for (const e of events) {
    try {
      state = checkEvent(state, e.value);
    } catch (err) {
      throw new Error(
        `Строка ${e.line}, ревизия ${e.value.rev}: ${(err as Error).message}`,
        { cause: err },
      );
    }
  }
  if (state.revision !== editor.rev)
    fail(`Строка ${editorLine}: ревизия #@editor не совпадает с историей`);
  if (difference(state, top).length)
    fail(`Ревизия ${editor.rev}: текущее состояние не совпадает с историей`);
  top.revision = editor.rev;
  top.events = events.map((e) => clone(e.value));
  return top;
}

export function serializeDocument(d: GraphDocument): string {
  const lines = [
    ...Object.values(d.graph.nodes).map((e) => entityLine(e, "node")),
    ...Object.values(d.graph.edges).map((e) => entityLine(e, "edge")),
    "",
    "#@editor " + JSON.stringify({ v: 1, rev: d.revision }),
    "#@layout " + JSON.stringify(d.layout),
    ...d.events.map((e) => "#@event " + JSON.stringify(e)),
    "",
  ];
  return lines.join("\n");
}

export function readGraph(text: string): string {
  const d = parseDocument(text);
  return [
    ...Object.values(d.graph.nodes).map((e) => entityLine(e, "node")),
    ...Object.values(d.graph.edges).map((e) => entityLine(e, "edge")),
  ].join("\n");
}

export function readNode<TData extends PgSerializable>(
  document: GraphDocument,
  id: string,
  reader: DataReader<TData>,
): Node<TData> {
  if (!own(document.graph.nodes, id)) fail("Не найден узел " + id);
  const entity = document.graph.nodes[id];
  const pos = own(document.layout.pos, id) ? document.layout.pos[id] : null;
  try {
    let data: TData;
    if (own(entity.props, "payload")) {
      const payload = entity.props.payload;
      if (payload.length !== 1 || typeof payload[0] !== "string")
        return fail("Свойство payload должно содержать одну строку");
      data = reader.fromPGString(payload[0]);
    } else {
      if (!reader.fromLegacyNode) return fail("Отсутствует свойство payload");
      data = reader.fromLegacyNode(clone(entity));
    }
    if (typeof data?.toPGString !== "function")
      return fail("У данных отсутствует метод toPGString");
    return { id, position: pos && [pos[0], pos[1]], data };
  } catch (error) {
    throw new Error(
      `Узел ${id}: ${(error as Error)?.message ?? String(error)}`,
      { cause: error },
    );
  }
}

function payloadProperty(id: string, data: PgSerializable) {
  try {
    const text = data.toPGString();
    if (typeof text !== "string")
      fail("Метод toPGString должен вернуть строку");
    return { payload: [text] };
  } catch (error) {
    throw new Error(
      `Узел ${id}: ${(error as Error)?.message ?? String(error)}`,
      { cause: error },
    );
  }
}

/** Pass the returned operations together to applyAction. */
export function addNodeOps<TData extends PgSerializable>(
  node: Node<TData>,
  labels: readonly string[] = [],
) {
  const add = {
    op: "node.add",
    id: node.id,
    labels: [...labels],
    props: payloadProperty(node.id, node.data),
  };
  if (node.position === null) return [add];
  return [
    add,
    { op: "layout.setNodePosition", id: node.id, pos: [...node.position] },
  ];
}

export function updateNodeDataOp<TData extends PgSerializable>(
  id: string,
  data: TData,
) {
  return { op: "node.update", id, set: payloadProperty(id, data) };
}

export function applyAction(
  document: GraphDocument,
  action: Action,
): ActionResult {
  if (action.expectedRevision !== document.revision)
    return {
      ok: false,
      error: "Конфликт ревизии",
      revision: document.revision,
      conflict: true,
    };
  try {
    if (!ident(action.actor)) fail("Пустой actor");
    const next = clone(document);
    applyOps(next, action.ops);
    const changes = difference(document, next);
    if (changes.length) {
      next.revision++;
      next.events.push({
        rev: next.revision,
        actor: action.actor,
        ops: clone(action.ops),
        changes,
      });
    }
    return { ok: true, document: next, revision: next.revision };
  } catch (e) {
    return {
      ok: false,
      error: (e as Error).message,
      revision: document.revision,
    };
  }
}

/** Validate first, ask the host about node deletions, then recheck the live document. */
export async function applyActionWithConfirmation(
  getDocument: () => GraphDocument,
  action: Action,
  options: ActionConfirmationOptions = {},
): Promise<ActionResult> {
  const original = getDocument();
  const preview = applyAction(original, action);
  const confirmNodeDeletion = options.confirmNodeDeletion;
  if (!preview.ok || !confirmNodeDeletion) return preview;
  let planned: Action;
  try {
    planned = clone(action);
  } catch (error) {
    return {
      ok: false,
      error: (error as Error).message,
      revision: original.revision,
    };
  }
  const snapshotPreview = applyAction(original, planned);
  if (!snapshotPreview.ok) return snapshotPreview;

  // Reproduce the batch locally so callbacks see the actual node and incident
  // edges immediately before each deletion, including earlier operations.
  const working = clone(original);
  for (const op of planned.ops) {
    if (op.op === "node.remove") {
      const request: NodeDeletionRequest = {
        node: clone(working.graph.nodes[op.id]),
        connectedEdges: clone(
          Object.values(working.graph.edges).filter(
            (edge) => edge.from === op.id || edge.to === op.id,
          ),
        ),
      };
      let approved: boolean;
      try {
        approved = await confirmNodeDeletion(request);
      } catch (error) {
        const current = getDocument();
        return {
          ok: false,
          error: `Ошибка подтверждения: ${(error as Error)?.message ?? String(error)}`,
          revision: current.revision,
        };
      }
      const current = getDocument();
      if (
        current !== original ||
        current.revision !== planned.expectedRevision
      ) {
        return {
          ok: false,
          error: "Документ изменился во время подтверждения",
          revision: current.revision,
          conflict: true,
        };
      }
      if (approved !== true)
        return {
          ok: false,
          error: "Действие отменено",
          revision: current.revision,
          cancelled: true,
        };
    }
    applyOps(working, [op]);
  }
  const current = getDocument();
  if (current !== original || current.revision !== planned.expectedRevision) {
    return {
      ok: false,
      error: "Документ изменился во время подтверждения",
      revision: current.revision,
      conflict: true,
    };
  }
  return applyAction(current, planned);
}

export {
  calculateRoute,
  createEditablePath,
  closestRouteSegment,
  alignRoute,
  attachRouteToPorts,
  pullRouteSegment,
  moveRouteBend,
  simplifyRoute,
} from "./routing.js";
export type { RoutePoint, RouteRequest, RouteCalculator } from "./routing.js";

/** Undo/redo a route-only event by appending its inverse to the journal. */
export function reverseRouteAction(
  document: GraphDocument,
  revision: number,
  expectedRevision: number,
): ActionResult {
  const event = document.events.find((item) => item.rev === revision);
  if (
    !event ||
    !event.changes.length ||
    event.changes.some((c: any) => c.part !== "path") ||
    event.changes.some(
      (c: any) => !equal(document.layout.path[c.id] ?? null, c.after),
    )
  )
    return {
      ok: false,
      error: "Маршрут уже изменился или действие не является правкой маршрута",
      revision: document.revision,
    };
  const result = applyAction(document, {
    actor: "user",
    expectedRevision,
    ops: event.changes.map((c: any) => ({
      op: "layout.setEdgePath",
      id: c.id,
      via: c.before ?? [],
    })),
  });
  if (result.ok && result.revision !== document.revision) {
    const last = result.document.events.at(-1);
    last[event.undoOf ? "redoOf" : "undoOf"] = revision;
  }
  return result;
}
