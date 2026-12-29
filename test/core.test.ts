import type { Action, GraphDocument } from "graph-editor-kit";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseDocument,
  serializeDocument,
  readGraph,
  applyAction,
} from "graph-editor-kit";
const sample = readFileSync(
  new URL("../demo/graph.pg", import.meta.url),
  "utf8",
);

const doc = () => parseDocument(sample);

const run = (
  d: GraphDocument,
  ops: Action["ops"],
  expectedRevision = d.revision,
) => applyAction(d, { actor: "user", expectedRevision, ops });

test("example opens and logical projection excludes metadata", () => {
  const d = doc();
  assert.equal(d.revision, 4);
  assert.equal(Object.keys(d.graph.nodes).length, 2);
  assert.equal(d.graph.edges.e1.props.weight[0], 1);
  assert.equal(readGraph(sample).split("\n").length, 3);
  assert.doesNotMatch(readGraph(sample), /#@|240/);
});
test("move produces one revision, round trips, conflicts and no-ops", () => {
  const before = doc(),
    logic = readGraph(sample),
    result = run(before, [
      { op: "layout.setNodePosition", id: "pay", pos: [300, 80] },
    ]);
  assert.equal(result.ok, true);
  const d = result.document;
  assert.equal(d.revision, 5);
  assert.deepEqual(d.events.at(-1).changes, [
    { part: "pos", id: "pay", before: [240, 0], after: [300, 80] },
  ]);
  assert.equal(readGraph(serializeDocument(d)), logic);
  assert.deepEqual(parseDocument(serializeDocument(d)), d);
  const conflict = run(
    d,
    [{ op: "layout.setNodePosition", id: "pay", pos: [1, 1] }],
    4,
  );
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.revision, 5);
  const noop = run(d, [
    { op: "layout.setNodePosition", id: "pay", pos: [300, 80] },
  ]);
  assert.equal(noop.ok, true);
  assert.equal(noop.revision, 5);
  assert.equal(noop.document.events.length, 5);
});
test("failed batch leaves the input untouched", () => {
  const d = doc(),
    before = serializeDocument(d);
  const r = run(d, [
    { op: "layout.setNodePosition", id: "pay", pos: [2, 3] },
    { op: "layout.setNodePosition", id: "absent", pos: [1, 2] },
  ]);
  assert.equal(r.ok, false);
  assert.equal(serializeDocument(d), before);
});
test("bend persists without changing the logical graph", () => {
  const d = doc(),
    r = run(d, [
      {
        op: "layout.setEdgePath",
        id: "e1",
        via: [
          [10, 11],
          [12, 13],
        ],
      },
    ]);
  assert.equal(r.ok, true);
  assert.deepEqual(
    parseDocument(serializeDocument(r.document)).layout.path.e1,
    [
      [10, 11],
      [12, 13],
    ],
  );
  assert.equal(readGraph(serializeDocument(r.document)), readGraph(sample));
});
test("validates before, ops and final state", () => {
  assert.throws(
    () => parseDocument(sample.replace("pay :task name:", "pay :other name:")),
    /истор/,
  );
  assert.throws(
    () =>
      parseDocument(
        sample.replace(
          '"before":null,"after":[240,0]',
          '"before":[1,2],"after":[240,0]',
        ),
      ),
    /before/,
  );
  assert.throws(
    () => parseDocument(sample.replace('"weight":[1]', '"weight":[2]')),
    /changes/,
  );
  assert.throws(
    () => parseDocument(sample.replace("#@layout {", "#@layout {broken")),
    /Строка/,
  );
});
test("all historical operations, metadata, Unicode and unusual identifiers survive", () => {
  let d = parseDocument(
    '#@editor {"v":1,"rev":0}\n#@layout {"pos":{},"path":{}}\n',
  );
  const actions = [
    [
      {
        op: "node.add",
        id: "a:b",
        labels: ["слово"],
        props: { "a:b": ['строка\n"', true, 4] },
      },
      { op: "node.add", id: "other" },
    ],
    [
      {
        op: "edge.add",
        id: "x",
        from: "a:b",
        to: "a:b",
        dir: "--",
        labels: ["loop"],
      },
      { op: "edge.add", id: "y", from: "a:b", to: "other" },
    ],
    [
      { op: "node.update", id: "other", set: { name: ["Готово"] } },
      { op: "edge.update", id: "y", to: "a:b", set: { weight: [2] } },
    ],
    [
      { op: "layout.setEdgePath", id: "x", via: [[1, 2]] },
      { op: "layout.setNodePosition", id: "a:b", pos: [4, 5] },
    ],
    [{ op: "node.remove", id: "a:b" }],
  ];
  for (const ops of actions) {
    const r = run(d, ops);
    assert.equal(r.ok, true, JSON.stringify(r));
    d = r.document;
    d = parseDocument(serializeDocument(d));
  }
  assert.equal(Object.keys(d.graph.edges).length, 0);
  assert.equal(
    d.events.at(-1).changes.filter((c: { part: string }) => c.part === "edge")
      .length,
    2,
  );
});
test("accepts recorded undo and redo and rejects forged undo", () => {
  let d = doc();
  const moved = run(d, [
    { op: "layout.setNodePosition", id: "pay", pos: [300, 80] },
  ]);
  assert.equal(moved.ok, true);
  d = moved.document;
  const undone = run(d, [
    { op: "layout.setNodePosition", id: "pay", pos: [240, 0] },
  ]);
  assert.equal(undone.ok, true);
  d = undone.document;
  d.events.at(-1).undoOf = 5;
  assert.equal(parseDocument(serializeDocument(d)).revision, 6);
  const redone = run(d, [
    { op: "layout.setNodePosition", id: "pay", pos: [300, 80] },
  ]);
  assert.equal(redone.ok, true);
  d = redone.document;
  d.events.at(-1).redoOf = 6;
  assert.equal(parseDocument(serializeDocument(d)).revision, 7);
  d.events.at(-1).redoOf = 5;
  assert.throws(() => parseDocument(serializeDocument(d)), /redoOf/);
});
test("parses PG labels and keys with colons, quoted identifiers, and unquoted values", () => {
  const text = `"a:b" :"kind:x" a:b: hello\n\n#@editor {"v":1,"rev":1}\n#@layout {"pos":{},"path":{}}\n#@event {"rev":1,"actor":"a","ops":[{"op":"node.add","id":"a:b","labels":["kind:x"],"props":{"a:b":["hello"]}}],"changes":[{"part":"node","id":"a:b","before":null,"after":"\\"a:b\\" :\\"kind:x\\" \\"a:b\\":\\"hello\\""}]}\n`;
  const d = parseDocument(text);
  assert.deepEqual(d.graph.nodes["a:b"].props["a:b"], ["hello"]);
  assert.deepEqual(parseDocument(serializeDocument(d)), d);
});
