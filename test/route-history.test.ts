import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseDocument,
  serializeDocument,
  applyAction,
  reverseRouteAction,
} from "graph-editor-kit";

test("route undo and redo append valid history and survive reopening", () => {
  const original = parseDocument(
    readFileSync(new URL("../demo/graph.pg", import.meta.url), "utf8"),
  );
  const changed = applyAction(original, {
    actor: "user",
    expectedRevision: 4,
    ops: [
      {
        op: "layout.setEdgePath",
        id: "e1",
        via: [
          [100, 60],
          [200, 60],
        ],
      },
    ],
  });
  assert.ok(changed.ok);
  const undo = reverseRouteAction(changed.document, 5, 5);
  assert.ok(undo.ok);
  assert.deepEqual(undo.document.layout.path, original.layout.path);
  assert.equal(undo.document.events.at(-1).undoOf, 5);
  const redo = reverseRouteAction(undo.document, 6, 6);
  assert.ok(redo.ok);
  assert.deepEqual(redo.document.layout.path, changed.document.layout.path);
  assert.equal(redo.document.events.at(-1).redoOf, 6);
  assert.deepEqual(
    parseDocument(serializeDocument(redo.document)),
    redo.document,
  );
  assert.equal(reverseRouteAction(redo.document, 7, 6).ok, false);
  assert.equal(reverseRouteAction(undo.document, 5, 6).ok, false);
});
