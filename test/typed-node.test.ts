import type { Action, Entity, GraphDocument, Node } from "graph-editor-kit";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addNodeOps,
  createNode,
  updateNode,
  applyAction,
  parseDocument,
  readNode,
  serializeDocument,
  updateNodeDataOp,
} from "graph-editor-kit";

const sample = readFileSync(
  new URL("../demo/graph.pg", import.meta.url),
  "utf8",
);

class Note {
  text: string;

  constructor(text: string) {
    this.text = text;
  }
  toPGString() {
    return this.text;
  }
  static fromPGString(text: string) {
    return new Note(text);
  }
  static fromLegacyNode(node: Entity) {
    return new Note(String(node.props.name[0]));
  }
}

function apply(document: GraphDocument, ops: Action["ops"]) {
  const result = applyAction(document, {
    actor: "test",
    expectedRevision: document.revision,
    ops,
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.document;
}

test("custom data, id and position survive a PG round trip and independent edits", () => {
  const original = parseDocument(sample);
  const node: Node<Note> = {
    id: "__proto__",
    position: [12, -4],
    data: new Note('Заметка\n"текст"\\'),
  };
  const added = apply(original, addNodeOps(node, ["note"]));
  assert.equal(added.revision, original.revision + 1);
  assert.deepEqual(
    added.events.at(-1).changes.map((change: { part: string }) => change.part),
    ["node", "pos"],
  );
  const reopened = parseDocument(serializeDocument(added));
  const view = readNode(reopened, node.id, Note);
  assert.deepEqual(view, node);
  assert.notEqual(view.position, reopened.layout.pos[node.id]);

  const edited = apply(reopened, [updateNodeDataOp(node.id, new Note(""))]);
  assert.deepEqual(
    edited.events.at(-1).changes.map((change: { part: string }) => change.part),
    ["node"],
  );
  const moved = apply(edited, [
    { op: "layout.setNodePosition", id: node.id, pos: [8, 3] },
  ]);
  assert.deepEqual(moved.graph, edited.graph);
  assert.deepEqual(
    readNode(parseDocument(serializeDocument(moved)), node.id, Note),
    {
      id: node.id,
      position: [8, 3],
      data: new Note(""),
    },
  );
  const auto = { ...node, id: "constructor", position: null };
  const unplaced = apply(moved, addNodeOps(auto));
  assert.deepEqual(readNode(unplaced, auto.id, Note), auto);
  assert.equal(Object.hasOwn(unplaced.layout.pos, auto.id), false);
});

test("legacy reads are side-effect free and explicit payload updates preserve PG metadata", () => {
  const document = parseDocument(sample);
  const before = serializeDocument(document);
  const node = readNode(document, "pay", Note);
  assert.deepEqual(node, {
    id: "pay",
    position: [240, 0],
    data: new Note("Оплата"),
  });
  assert.equal(serializeDocument(document), before);
  const next = apply(document, [
    updateNodeDataOp(node.id, new Note("Новая оплата")),
  ]);
  const reopened = parseDocument(serializeDocument(next));
  const pay = document.graph.nodes.pay;
  assert.deepEqual(reopened.graph.nodes.pay, {
    ...pay,
    props: { ...pay.props, payload: ["Новая оплата"] },
  });
  assert.deepEqual(reopened.layout, document.layout);
  assert.deepEqual(reopened.graph.edges, document.graph.edges);
  assert.deepEqual(reopened.events.slice(0, -1), document.events);
  assert.equal(readNode(reopened, "pay", Note).data.text, "Новая оплата");
});

test("invalid payloads and codec failures identify the affected node", () => {
  const document = parseDocument(sample);
  assert.throws(() => readNode(document, "toString", Note), /toString/);
  assert.throws(
    () => readNode(document, "pay", { fromPGString: Note.fromPGString }),
    /pay.*payload/,
  );
  for (const payload of [[1], ["a", "b"]]) {
    const invalid = apply(document, [
      { op: "node.update", id: "pay", set: { payload } },
    ]);
    assert.throws(() => readNode(invalid, "pay", Note), /pay.*payload/);
  }
  const next = apply(document, [updateNodeDataOp("pay", new Note("invalid"))]);
  assert.throws(
    () =>
      readNode(next, "pay", {
        fromPGString: () => {
          throw new Error("bad data");
        },
      }),
    /pay.*bad data/,
  );
  assert.throws(
    // @ts-expect-error Exercise the runtime guard for an invalid codec.
    () => updateNodeDataOp("pay", { toPGString: () => 7 }),
    /pay.*строку/,
  );
});

test("node factories and updaters support immediate and deferred host input", async () => {
  const seed: Node<Note> = {
    id: "review",
    position: [100, 20],
    data: new Note("draft"),
  };
  const added = await createNode(() => seed);
  assert.ok(added);
  const edited = await updateNode(
    added,
    async (current) => new Note(current.text + "!"),
  );
  assert.deepEqual(edited, { ...seed, data: new Note("draft!") });
  assert.equal(seed.data.text, "draft");

  assert.ok(edited);
  const restored = apply(parseDocument(sample), addNodeOps(edited));
  assert.deepEqual(readNode(restored, seed.id, Note), edited);
  assert.deepEqual(await createNode(async () => seed), seed);
  assert.deepEqual(await updateNode(seed, () => new Note("sync")), {
    ...seed,
    data: new Note("sync"),
  });
  assert.equal(await createNode(() => null), null);
  assert.equal(await updateNode(seed, async () => null), null);
  await assert.rejects(
    createNode(() => {
      throw new Error("offline");
    }),
    /offline/,
  );
  await assert.rejects(
    updateNode(seed, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
});
