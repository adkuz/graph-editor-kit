import type { NodeDeletionRequest, Value } from "graph-editor-kit";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseDocument,
  serializeDocument,
  applyAction,
  applyActionWithConfirmation,
} from "graph-editor-kit";
const sample = readFileSync(
  new URL("../demo/graph.pg", import.meta.url),
  "utf8",
);

const remove = (id = "pay", revision = 4) => ({
  actor: "user",
  expectedRevision: revision,
  ops: [{ op: "node.remove", id }],
});

test("confirmation is optional and a synchronous callback receives the node and its edges", async () => {
  const doc = parseDocument(sample),
    without = await applyActionWithConfirmation(() => doc, remove());
  assert.equal(without.ok, true);
  assert.equal(without.revision, 5);
  assert.equal(Object.hasOwn(without.document.graph.edges, "e1"), false);
  let request: NodeDeletionRequest | undefined;
  const confirmed = await applyActionWithConfirmation(() => doc, remove(), {
    confirmNodeDeletion: (info) => {
      request = info;
      return true;
    },
  });
  assert.ok(request);
  assert.equal(request.node.id, "pay");
  assert.deepEqual(
    request.connectedEdges.map((edge) => edge.id),
    ["e1"],
  );
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.document.events.length, 5);
  assert.equal(confirmed.document.events.at(-1).ops.length, 1);
  assert.equal(
    parseDocument(serializeDocument(confirmed.document)).revision,
    5,
  );
  assert.equal(doc.revision, 4);
});

test("asynchronous rejection cancels the entire action without mutation", async () => {
  const doc = parseDocument(sample),
    before = serializeDocument(doc);
  const action = {
    actor: "user",
    expectedRevision: 4,
    ops: [
      { op: "layout.setNodePosition", id: "order", pos: [40, 50] },
      { op: "node.remove", id: "pay" },
    ],
  };
  const result = await applyActionWithConfirmation(() => doc, action, {
    confirmNodeDeletion: async () => false,
  });
  assert.equal(result.ok, false);
  assert.equal(result.cancelled, true);
  assert.equal(result.revision, 4);
  assert.equal(serializeDocument(doc), before);
});

test("invalid action and stale expected revision never open a confirmation", async () => {
  const doc = parseDocument(sample);
  let count = 0;
  const options = {
    confirmNodeDeletion: () => {
      count++;
      return true;
    },
  };
  const bad = await applyActionWithConfirmation(
    () => doc,
    {
      ...remove(),
      ops: [
        { op: "node.remove", id: "pay" },
        { op: "node.remove", id: "missing" },
      ],
    },
    options,
  );
  assert.equal(bad.ok, false);
  assert.equal(count, 0);
  const unsupported = await applyActionWithConfirmation(
    () => doc,
    {
      ...remove(),
      ops: [{ op: "node.remove", id: "pay", unknown: undefined }],
    },
    options,
  );
  assert.equal(unsupported.ok, false);
  assert.equal(count, 0);
  const conflict = await applyActionWithConfirmation(
    () => doc,
    remove("pay", 3),
    options,
  );
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.revision, 4);
  assert.equal(count, 0);
});

test("an updated or replaced document conflicts while a confirmation is open", async () => {
  let current = parseDocument(sample),
    finish!: (approved: boolean) => void;

  const confirmNodeDeletion = () =>
    new Promise<boolean>((resolve) => {
      finish = resolve;
    });

  let pending = applyActionWithConfirmation(() => current, remove(), {
    confirmNodeDeletion,
  });
  const moved = applyAction(current, {
    actor: "user",
    expectedRevision: 4,
    ops: [{ op: "layout.setNodePosition", id: "order", pos: [10, 20] }],
  });
  assert.equal(moved.ok, true);
  current = moved.document;
  finish(true);
  let result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(result.revision, 5);
  assert.ok(current.graph.nodes.pay);
  current = parseDocument(sample);
  pending = applyActionWithConfirmation(() => current, remove(), {
    confirmNodeDeletion,
  });
  current = parseDocument(sample);
  finish(true);
  result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(result.revision, 4);
  assert.ok(current.graph.nodes.pay);
});

test("multiple deletion prompts reflect earlier commands and cancellation is atomic", async () => {
  const doc = parseDocument(sample),
    seen: [Value, number][] = [];
  const action = {
    actor: "user",
    expectedRevision: 4,
    ops: [
      { op: "node.update", id: "pay", set: { name: ["Платёж"] } },
      { op: "node.remove", id: "pay" },
      { op: "node.remove", id: "order" },
    ],
  };
  const result = await applyActionWithConfirmation(() => doc, action, {
    confirmNodeDeletion: ({ node, connectedEdges }) => {
      seen.push([node.props.name[0], connectedEdges.length]);
      return seen.length === 1;
    },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(seen, [
    ["Платёж", 1],
    ["Заказ", 0],
  ]);
  assert.equal(result.cancelled, true);
  assert.equal(doc.revision, 4);
  assert.ok(doc.graph.edges.e1);
});

test("callback errors and changes to callback input or original action cannot apply unapproved operations", async () => {
  const doc = parseDocument(sample),
    action = remove();
  let finish!: (approved: boolean) => void;
  const pending = applyActionWithConfirmation(() => doc, action, {
    confirmNodeDeletion: (request) => {
      request.node.id = "order";
      action.ops[0].id = "order";
      return new Promise<boolean>((resolve) => {
        finish = resolve;
      });
    },
  });
  finish(true);
  const result = await pending;
  assert.equal(result.ok, true);
  assert.ok(result.document.graph.nodes.order);
  assert.equal(Object.hasOwn(result.document.graph.nodes, "pay"), false);
  const failed = await applyActionWithConfirmation(() => doc, remove(), {
    confirmNodeDeletion: async () => {
      throw new Error("диалог недоступен");
    },
  });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /диалог недоступен/);
  assert.equal(doc.revision, 4);
});
