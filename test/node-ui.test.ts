import type { Action, Entity, GraphDocument, Position } from "graph-editor-kit";
import type { FormValues } from "../demo/node-actions.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseDocument,
  serializeDocument,
  applyAction,
} from "graph-editor-kit";
import {
  nodeFormValues,
  nodeFormData,
  nodeCommands,
} from "../demo/node-actions.ts";
const sample = readFileSync(
  new URL("../demo/graph.pg", import.meta.url),
  "utf8",
);

const act = (d: GraphDocument, ops: Action["ops"]) =>
  applyAction(d, { actor: "user", expectedRevision: d.revision, ops });

function nodeFormCommands(
  node: Entity | null,
  values: FormValues,
  position: Position | null,
) {
  return nodeCommands(node, {
    id: values.id,
    position,
    data: nodeFormData(node, values),
  });
}

test("create form adds node and position as one action that survives reopening", () => {
  const original = parseDocument(sample),
    values = nodeFormValues(null, original.graph.nodes);
  values.name = "Проверка";
  values.labelsText = '["task", "review"]';
  values.propertiesText = '{"priority":[2],"tags":["счёт","заказ"]}';
  const result = act(original, nodeFormCommands(null, values, [320, 120]));
  assert.equal(result.ok, true);
  const restored = parseDocument(serializeDocument(result.document));
  assert.equal(restored.revision, 5);
  assert.equal(restored.events.at(-1).ops.length, 2);
  assert.deepEqual(restored.layout.pos[values.id], [320, 120]);
  assert.deepEqual(restored.graph.nodes[values.id].props, {
    priority: [2],
    tags: ["счёт", "заказ"],
    name: ["Проверка"],
  });
  assert.deepEqual(restored.graph.nodes[values.id].labels, ["task", "review"]);
});

test("editing preserves ID, connected edges, and untouched multi-value name", () => {
  let d = parseDocument(sample);
  let r = act(d, [
    {
      op: "node.update",
      id: "pay",
      set: { name: ["Оплата", "Payment"], flag: [true] },
    },
  ]);
  assert.equal(r.ok, true);
  d = r.document;
  let node = d.graph.nodes.pay,
    values = nodeFormValues(node, d.graph.nodes);
  values.labelsText = '["billing"]';
  values.propertiesText = '{"flag":[false],"cost":[1,2]}';
  r = act(d, nodeFormCommands(node, values, null));
  assert.equal(r.ok, true);
  d = parseDocument(serializeDocument(r.document));
  assert.deepEqual(d.graph.nodes.pay.props, {
    flag: [false],
    cost: [1, 2],
    name: ["Оплата", "Payment"],
  });
  assert.deepEqual(d.graph.nodes.pay.labels, ["billing"]);
  assert.equal(d.graph.edges.e1.to, "pay");
  assert.equal(d.graph.edges.e1.props.weight[0], 1);
  node = d.graph.nodes.pay;
  values = nodeFormValues(node, d.graph.nodes);
  values.name = "Платёж";
  r = act(d, nodeFormCommands(node, values, null));
  assert.equal(r.ok, true);
  assert.deepEqual(r.document.graph.nodes.pay.props.name, ["Платёж"]);
  assert.equal(r.document.graph.edges.e1.to, "pay");
});

test("remove cascades through linked edge and layout in one event", () => {
  const d = parseDocument(sample),
    r = act(d, [{ op: "node.remove", id: "pay" }]);
  assert.equal(r.ok, true);
  const restored = parseDocument(serializeDocument(r.document));
  assert.equal(restored.revision, 5);
  assert.equal(Object.hasOwn(restored.graph.nodes, "pay"), false);
  assert.equal(Object.hasOwn(restored.graph.edges, "e1"), false);
  assert.equal(Object.hasOwn(restored.layout.pos, "pay"), false);
  assert.equal(Object.hasOwn(restored.layout.path, "e1"), false);
  assert.deepEqual(
    new Set(
      restored.events.at(-1).changes.map((c: { part: string }) => c.part),
    ),
    new Set(["node", "edge", "pos", "path"]),
  );
});

test("invalid form input and duplicate IDs leave document unchanged", () => {
  const d = parseDocument(sample),
    before = serializeDocument(d),
    values = nodeFormValues(null, d.graph.nodes);
  values.labelsText = '["task", "task"]';
  assert.throws(() => nodeFormCommands(null, values, [0, 0]), /повторов/);
  values.labelsText = "[]";
  values.propertiesText = '{"name":["x"]}';
  assert.throws(() => nodeFormCommands(null, values, [0, 0]), /отдельном поле/);
  values.propertiesText = "{}";
  values.id = "pay";
  const result = act(d, nodeFormCommands(null, values, [0, 0]));
  assert.equal(result.ok, false);
  assert.match(result.error, /существует/);
  assert.equal(serializeDocument(d), before);
});

test("unchanged form does not create a revision; name can be removed", () => {
  const d = parseDocument(sample),
    node = d.graph.nodes.pay,
    values = nodeFormValues(node, d.graph.nodes);
  let result = act(d, nodeFormCommands(node, values, null));
  assert.equal(result.ok, true);
  assert.equal(result.revision, 4);
  values.name = "";
  result = act(d, nodeFormCommands(node, values, null));
  assert.equal(result.ok, true);
  assert.equal(
    Object.hasOwn(result.document.graph.nodes.pay.props, "name"),
    false,
  );
  assert.equal(parseDocument(serializeDocument(result.document)).revision, 5);
});

test("invalid property values do not change the selected node", () => {
  const d = parseDocument(sample),
    node = d.graph.nodes.pay,
    values = nodeFormValues(node, d.graph.nodes);
  values.propertiesText = '{"empty":[]}';
  assert.throws(() => nodeFormData(node, values), /свойство/);
  assert.equal(d.revision, 4);
  assert.equal(d.graph.nodes.pay.props.name[0], "Оплата");
});

test("a shape edit round trips, can be reset, and preserves unrelated graph data", () => {
  let document = parseDocument(sample);
  const original = document;
  for (const shape of ["database", "queue", ""]) {
    const node = document.graph.nodes.pay;
    const values = { ...nodeFormValues(node, document.graph.nodes), shape };
    const result = act(document, nodeFormCommands(node, values, null));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.revision, document.revision + 1);
    document = parseDocument(serializeDocument(result.document));
    assert.equal(
      nodeFormValues(document.graph.nodes.pay, document.graph.nodes).shape,
      shape,
    );
    assert.deepEqual(document.layout, original.layout);
    assert.deepEqual(document.graph.edges, original.graph.edges);
  }
  assert.deepEqual(document.graph, original.graph);
});

test("unrecognized shape metadata stays editable and survives a form round trip", () => {
  const node = {
    id: "pay",
    labels: [],
    props: { diagramShape: ["external", 42] },
  };
  const values = nodeFormValues(node, {});
  assert.equal(values.shape, "");
  assert.deepEqual(nodeFormData(node, values).props, node.props);
});
