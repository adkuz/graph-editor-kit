import type { ChangeEvent, FormEvent } from "react";
import type {
  Action,
  Entity,
  GraphDocument,
  Node,
  NodeDeletionRequest,
  Position,
} from "graph-editor-kit";
import type {
  CanvasOperation,
  GraphCanvasHandle,
  Point,
} from "@graph-editor-kit/react-flow";
import type { NodeData, FormValues } from "./node-actions.ts";
import { useState, useRef, useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { GraphCanvas } from "@graph-editor-kit/react-flow";
import "@graph-editor-kit/react-flow/style.css";
import "./style.css";
import sample from "./graph.pg";
import {
  createNode,
  updateNode,
  parseDocument,
  reverseRouteAction,
  serializeDocument,
  readGraph,
  applyAction,
  applyActionWithConfirmation,
} from "graph-editor-kit";
import { demoNodeTypes, ShapePicker } from "./shape-nodes.tsx";
import { nodeFormValues, nodeFormData, nodeCommands } from "./node-actions.ts";

type EditorValue = Node<NodeData> | null;
type EditorState = {
  original: GraphDocument;
  node: Entity | null;
  nodes: GraphDocument["graph"]["nodes"];
  position: Position | null;
  resolve: (value: EditorValue) => void;
};
type DeletionState = {
  request: NodeDeletionRequest;
  resolve: (approved: boolean) => void;
};

function NodeDialog({
  node,
  nodes,
  position,
  onResolve,
  onDelete,
}: Pick<EditorState, "node" | "nodes" | "position"> & {
  onResolve: EditorState["resolve"];
  onDelete: (node: Entity) => void;
}) {
  const [values, setValues] = useState(() => nodeFormValues(node, nodes)),
    [formError, setFormError] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  const change =
    (key: keyof FormValues) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues((old) => ({ ...old, [key]: event.target.value }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    try {
      const data = nodeFormData(node, values);
      if (!node && Object.hasOwn(nodes, values.id))
        throw new Error("Узел с таким ID уже существует.");
      onResolve({ id: values.id, position, data });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <dialog
      ref={dialog}
      className="node-dialog"
      aria-labelledby="node-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onResolve(null);
      }}
    >
      <form className="node-form" onSubmit={submit}>
        <div className="node-form-heading">
          <h2 id="node-dialog-title">
            {node ? "Изменить узел" : "Новый узел"}
          </h2>
        </div>
        {formError && (
          <div role="alert" className="form-error">
            {formError}
          </div>
        )}
        <div className="node-fields">
          <label>
            ID
            <input
              value={values.id}
              onChange={change("id")}
              readOnly={!!node}
              required
              aria-describedby="node-id-help"
            />
            <small id="node-id-help">
              {node
                ? "Постоянный идентификатор"
                : "Уникальный идентификатор узла"}
            </small>
          </label>
          <label>
            Название
            <input
              value={values.name}
              onChange={change("name")}
              placeholder="Например, Проверка"
            />
            <small>
              Отображается на карточке; пустое поле удаляет название.
            </small>
          </label>
        </div>
        <ShapePicker value={values.shape} onChange={change("shape")} />
        <label>
          Метки <span className="field-note">JSON-массив строк</span>
          <input
            value={values.labelsText}
            onChange={change("labelsText")}
            spellCheck={false}
          />
          <small>Например: ["task", "review"]</small>
        </label>
        <label>
          Другие свойства <span className="field-note">JSON-объект</span>
          <textarea
            value={values.propertiesText}
            onChange={change("propertiesText")}
            rows={4}
            spellCheck={false}
          />
          <small>
            Каждое свойство — непустой массив значений, например{" "}
            {`{"weight":[1], "tags":["заказ"]}`}. Название задаётся выше.
          </small>
        </label>
        <div className="form-actions">
          <button className="primary" type="submit">
            {node ? "Применить изменения" : "Создать узел"}
          </button>
          <button type="button" onClick={() => onResolve(null)}>
            Отмена
          </button>
          {node && (
            <button
              type="button"
              className="danger"
              onClick={() => onDelete(node)}
            >
              Удалить узел
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function DeleteNodeDialog({
  request,
  onResolve,
}: {
  request: NodeDeletionRequest;
  onResolve: DeletionState["resolve"];
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    cancelButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    cancelButton.current?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);
  const { node, connectedEdges } = request;
  return (
    <dialog
      ref={dialog}
      className="delete-dialog"
      aria-labelledby="delete-dialog-title"
      aria-describedby="delete-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        onResolve(false);
      }}
    >
      <h2 id="delete-dialog-title">Удалить узел?</h2>
      <p id="delete-dialog-description">
        Узел <strong>{String(node.props.name?.[0] ?? node.id)}</strong> (
        {node.id}) будет удалён.
        {connectedEdges.length > 0 && (
          <>
            {" "}
            Вместе с ним будут удалены связи:{" "}
            <strong>{connectedEdges.length}</strong>, а также их маршруты.
          </>
        )}
      </p>
      <div className="dialog-actions">
        <button
          ref={cancelButton}
          type="button"
          onClick={() => onResolve(false)}
        >
          Отмена
        </button>
        <button
          type="button"
          className="danger-confirm"
          onClick={() => onResolve(true)}
        >
          Удалить узел
        </button>
      </div>
    </dialog>
  );
}

function readConfirmationSetting() {
  try {
    return (
      localStorage.getItem("graph-editor-confirm-node-deletion") !== "false"
    );
  } catch {
    return true;
  }
}

function App() {
  const [doc, setDoc] = useState(() => parseDocument(sample)),
    [filename, setFilename] = useState("graph.pg"),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  const [variant, setVariant] = useState("card"),
    [dashed, setDashed] = useState(false),
    [alignment, setAlignment] = useState(true),
    [sidebarOpen, setSidebarOpen] = useState(
      () => window.matchMedia("(min-width: 701px)").matches,
    ),
    [tab, setTab] = useState("pg"),
    [editor, setEditor] = useState<EditorState | null>(null);
  const canvasRef = useRef<GraphCanvasHandle>(null),
    docRef = useRef(doc);
  const [confirmDeletion, setConfirmDeletion] = useState(
      readConfirmationSetting,
    ),
    [pendingDeletion, setPendingDeletion] = useState<DeletionState | null>(
      null,
    );
  const routeUndo = useRef<number[]>([]),
    routeRedo = useRef<number[]>([]);
  const action = useCallback(
    (ops: Action["ops"], expected = docRef.current) => {
      const current = docRef.current;
      if (current !== expected) {
        setError("Документ изменился во время редактирования.");
        return;
      }
      const result = applyAction(current, {
        actor: "user",
        expectedRevision: expected.revision,
        ops,
      });
      if (result.ok) {
        if (result.revision !== current.revision) {
          routeRedo.current = [];
          if (ops.every((op) => op.op === "layout.setEdgePath"))
            routeUndo.current.push(result.revision);
        }
        docRef.current = result.document;
        setDoc(result.document);
        setError("");
      } else setError(result.error);
      return result;
    },
    [],
  );

  const canvasAction = useCallback(
    (ops: CanvasOperation[]) => action(ops, doc),
    [action, doc],
  );

  function reverseRoute(redo = false) {
    const stack = redo ? routeRedo.current : routeUndo.current;
    const revision = stack.at(-1);
    if (!revision) return;
    const result = reverseRouteAction(
      docRef.current,
      revision,
      docRef.current.revision,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    stack.pop();
    (redo ? routeUndo.current : routeRedo.current).push(result.revision);
    docRef.current = result.document;
    setDoc(result.document);
    setError("");
  }

  function newPosition(): Point {
    const [centerX, centerY] = canvasRef.current?.getViewportCenter() ?? [0, 0];
    const existing = Object.values(doc.graph.nodes).map(
      (node, i) =>
        doc.layout.pos[node.id] ?? [(i % 4) * 240, Math.floor(i / 4) * 150],
    );
    let x = centerX,
      y = centerY;
    for (let i = 0; i < existing.length + 1; i++) {
      const candidate = [
        centerX + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 180,
        centerY + Math.floor(i / 7) * 120,
      ];
      if (
        existing.every(
          ([px, py]) =>
            Math.abs(px - candidate[0]) >= 160 ||
            Math.abs(py - candidate[1]) >= 100,
        )
      ) {
        [x, y] = candidate;
        break;
      }
    }
    return [x, y];
  }

  async function editNode(id: string | null = null) {
    const original = docRef.current;
    const nodes = original.graph.nodes;
    const previous = id === null ? null : nodes[id];
    const position = previous
      ? Object.hasOwn(original.layout.pos, previous.id)
        ? (original.layout.pos[previous.id] as Point)
        : null
      : newPosition();

    function openEditor(node: Entity | null) {
      return new Promise<EditorValue>((resolve) =>
        setEditor({ original, node, nodes, position, resolve }),
      );
    }

    try {
      const next = previous
        ? await updateNode(
            {
              id: previous.id,
              position,
              data: { labels: previous.labels, props: previous.props },
            },
            async (data) =>
              (await openEditor({ id: previous.id, ...data }))?.data ?? null,
          )
        : await createNode(() => openEditor(null));
      if (!next) return;
      const result = action(nodeCommands(previous, next), original);
      if (result?.ok && !previous && next.position)
        canvasRef.current?.centerOn([...next.position]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function resolveEditor(value: EditorValue) {
    setEditor(null);
    editor?.resolve(value);
  }

  function changeConfirmationSetting(event: ChangeEvent<HTMLInputElement>) {
    const enabled = event.target.checked;
    setConfirmDeletion(enabled);
    try {
      localStorage.setItem(
        "graph-editor-confirm-node-deletion",
        String(enabled),
      );
    } catch {
      /* The setting still works for this session. */
    }
  }

  const confirmNodeDeletion = useCallback(
    (request: NodeDeletionRequest) =>
      new Promise<boolean>((resolve) =>
        setPendingDeletion({ request, resolve }),
      ),
    [],
  );

  function resolveDeletion(approved: boolean) {
    if (!pendingDeletion) return;
    const { resolve } = pendingDeletion;
    setPendingDeletion(null);
    resolve(approved);
  }

  async function deleteNode(node: Entity) {
    if (!editor) return;
    const expected = editor.original;
    if (expected !== docRef.current) {
      resolveEditor(null);
      setError("Документ изменился во время редактирования.");
      return;
    }
    const result = await applyActionWithConfirmation(
      () => docRef.current,
      {
        actor: "user",
        expectedRevision: expected.revision,
        ops: [{ op: "node.remove", id: node.id }],
      },
      confirmDeletion ? { confirmNodeDeletion } : {},
    );
    if (result.ok) {
      if (docRef.current !== expected) {
        setError("Документ изменился во время подтверждения");
        return;
      }
      docRef.current = result.document;
      setDoc(result.document);
      resolveEditor(null);
      setError("");
    } else if (!result.cancelled) setError(result.error);
  }

  async function open(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const next = parseDocument(await file.text());
      routeUndo.current = [];
      routeRedo.current = [];
      docRef.current = next;
      setDoc(next);
      setFilename(file.name);
      setGeneration((n) => n + 1);
      if (editor) resolveEditor(null);
      setTab("pg");
      setError("");
    } catch (err) {
      setError(
        "Не удалось открыть " +
          file.name +
          ": " +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([serializeDocument(doc)], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <main
      onKeyDown={(event) => {
        if (
          !(event.ctrlKey || event.metaKey) ||
          !["z", "y"].includes(event.key.toLowerCase()) ||
          (event.target as HTMLElement).closest(
            "input, textarea, [contenteditable=true]",
          )
        )
          return;
        event.preventDefault();
        reverseRoute(event.shiftKey || event.key.toLowerCase() === "y");
      }}
    >
      <header>
        <div className="app-icon" aria-hidden="true">
          ◇
        </div>
        <h1>Редактор графа</h1>
        <button
          className="panel-toggle"
          type="button"
          aria-expanded={sidebarOpen}
          aria-controls="graph-sidebar"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          {sidebarOpen ? "Скрыть панель" : "Показать панель"}
        </button>
        <label className="open">
          Открыть .pg
          <input type="file" accept=".pg,text/plain" onChange={open} />
        </label>
        <button className="save" onClick={download}>
          Сохранить .pg
        </button>
        <button
          disabled={!routeUndo.current.length}
          onClick={() => reverseRoute()}
        >
          Отменить маршрут
        </button>
        <button
          disabled={!routeRedo.current.length}
          onClick={() => reverseRoute(true)}
        >
          Повторить маршрут
        </button>
      </header>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <section className="workspace">
        <aside
          id="graph-sidebar"
          aria-label="Панель графа"
          inert={!sidebarOpen}
        >
          <div className="document-info">
            <strong>{filename}</strong>
            <span>Ревизия {doc.revision}</span>
          </div>
          <div className="toolbar">
            <button
              className="add-node"
              type="button"
              onClick={() => editNode()}
            >
              + Добавить узел
            </button>
            <label>
              Узлы{" "}
              <select
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
              >
                <option value="card">Карточки</option>
                <option value="compact">Компактные</option>
              </select>
            </label>
            <label className="confirmation-setting">
              <input
                type="checkbox"
                checked={confirmDeletion}
                onChange={changeConfirmationSetting}
              />{" "}
              Подтверждать удаление
            </label>
            <label>
              Связи{" "}
              <select
                value={String(dashed)}
                onChange={(e) => setDashed(e.target.value === "true")}
              >
                <option value="false">Сплошные</option>
                <option value="true">Пунктирные</option>
              </select>
            </label>
            <label className="confirmation-setting">
              <input
                type="checkbox"
                checked={alignment}
                onChange={(event) => setAlignment(event.target.checked)}
              />
              Выравнивание
            </label>
          </div>
          <div className="hint">
            Соедините порты карточек, чтобы создать связь. Выберите линию и
            перетащите изгиб; двойной щелчок добавляет точку. Delete удаляет
            выбранную точку или связь. В режиме «Выравнивание» тяните участок
            линии, чтобы сдвинуть его вместе с соседними изгибами. Концы
            выбранной связи можно переподключить.
          </div>
          <section className="inspector">
            <nav>
              {[
                ["pg", "Граф для агента"],
                ["layout", "Раскладка"],
                ["history", "История"],
              ].map(([id, name]) => (
                <button
                  key={id}
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                >
                  {name}
                </button>
              ))}
            </nav>
            {tab === "pg" ? (
              <pre>{readGraph(serializeDocument(doc))}</pre>
            ) : tab === "layout" ? (
              <pre>{JSON.stringify(doc.layout, null, 2)}</pre>
            ) : tab === "history" ? (
              <ol reversed>
                {[...doc.events].reverse().map((e) => (
                  <li key={e.rev}>
                    <b>#{e.rev}</b>{" "}
                    {e.ops
                      .map(
                        (o: { op: string; id: string }) => o.op + " · " + o.id,
                      )
                      .join(" / ")}
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
        </aside>
        <div className="stage">
          <GraphCanvas
            key={generation}
            ref={canvasRef}
            graph={doc.graph}
            layout={doc.layout}
            nodeVariant={variant}
            dashed={dashed}
            alignment={alignment}
            onAction={canvasAction}
            nodeTypes={demoNodeTypes}
            onSelectNode={editNode}
          />
        </div>
      </section>
      {editor && (
        <NodeDialog
          {...editor}
          onResolve={resolveEditor}
          onDelete={deleteNode}
        />
      )}
      {pendingDeletion && (
        <DeleteNodeDialog
          request={pendingDeletion.request}
          onResolve={resolveDeletion}
        />
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
