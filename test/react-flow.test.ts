import type {
  GraphCanvasProps,
  GraphNodeData,
  GraphEdgeData,
  CanvasOperation,
} from "@graph-editor-kit/react-flow";
import test, { after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createElement } from "react";
import {
  parseDocument,
  applyAction,
  serializeDocument,
} from "graph-editor-kit";
import { Handle, Position } from "@xyflow/react";
import { GraphCanvas } from "@graph-editor-kit/react-flow";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "https://example.test",
});

for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "Element",
  "SVGElement",
  "Node",
  "getComputedStyle",
  "MouseEvent",
  "MutationObserver",
]) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: dom.window[key],
  });
}

for (const [key, value] of [
  ["offsetWidth", 132],
  ["offsetHeight", 70],
  ["clientWidth", 800],
  ["clientHeight", 600],
] as const) {
  Object.defineProperty(dom.window.HTMLElement.prototype, key, {
    configurable: true,
    get() {
      return value;
    },
  });
}

dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON() {},
  };
};
dom.window.DOMMatrixReadOnly = class {
  m22 = 1;
};
dom.window.PointerEvent = class extends dom.window.MouseEvent {
  readonly pointerId: number;
  constructor(type: string, options: PointerEventInit = {}) {
    super(type, options);
    this.pointerId = options.pointerId ?? 0;
  }
};
globalThis.PointerEvent = dom.window.PointerEvent;
class TestResizeObserver {
  targets = new Set<Element>();
  callback: ResizeObserverCallback;
  constructor(callback: TestResizeObserver["callback"]) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.targets.add(target);
    queueMicrotask(() => {
      if (this.targets.has(target))
        this.callback(
          [
            {
              target,
              contentRect: target.getBoundingClientRect(),
              borderBoxSize: [],
              contentBoxSize: [],
              devicePixelContentBoxSize: [],
            },
          ],
          this,
        );
    });
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
}
globalThis.ResizeObserver = dom.window.ResizeObserver = TestResizeObserver;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(
  dom.window,
);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(
  dom.window,
);
const { render, fireEvent, screen, waitFor, cleanup } =
  await import("@testing-library/react");

const sample = readFileSync(
  new URL("../demo/graph.pg", import.meta.url),
  "utf8",
);

async function renderCanvas(props: Partial<GraphCanvasProps> = {}) {
  const doc = parseDocument(sample),
    events: CanvasOperation[][] = [],
    selected: string[] = [];
  const rendered = render(
    createElement(GraphCanvas, {
      graph: doc.graph,
      layout: doc.layout,
      onAction: (ops) => events.push(ops),
      onSelectNode: (id) => selected.push(id),
      ...props,
    }),
  );
  await waitFor(() =>
    assert.ok(screen.getByTestId("rf__node-pay").style.visibility !== "hidden"),
  );
  return { doc, events, selected, ...rendered };
}

afterEach(() => cleanup());
after(() => dom.window.close());

test("the exported canvas renders graph data and notifies the host about selection", async () => {
  const { doc, events, selected } = await renderCanvas();
  assert.ok(screen.getByText("Заказ"));
  assert.ok(screen.getByText("Оплата"));
  fireEvent.click(screen.getByText("Оплата"));
  assert.deepEqual(selected, ["pay"]);
  assert.deepEqual(events, []);
  assert.equal(doc.revision, 4);
});

test("dragging a node emits exactly one completed layout action", async () => {
  const { doc, events } = await renderCanvas();
  const node = screen.getByTestId("rf__node-pay");
  fireEvent.mouseDown(node, {
    button: 0,
    clientX: 240,
    clientY: 70,
    view: window,
  });
  fireEvent.mouseMove(window, {
    buttons: 1,
    clientX: 270,
    clientY: 80,
    view: window,
  });
  fireEvent.mouseMove(window, {
    buttons: 1,
    clientX: 310,
    clientY: 110,
    view: window,
  });
  assert.equal(events.length, 0);
  fireEvent.mouseUp(window, {
    button: 0,
    clientX: 310,
    clientY: 110,
    view: window,
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].length, 1);
  assert.equal(events[0][0].op, "layout.setNodePosition");
  assert.equal(events[0][0].id, "pay");
  assert.notDeepEqual(events[0][0].pos, [240, 0]);
  const applied = applyAction(doc, {
    actor: "user",
    expectedRevision: 4,
    ops: events[0],
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.revision, 5);
  assert.deepEqual(doc.layout.pos.pay, [240, 0]);
  assert.deepEqual(
    parseDocument(serializeDocument(applied.document)).layout.pos.pay,
    events[0][0].pos,
  );
});

test("dragging a bend emits one completed path action; cancellation emits nothing", async () => {
  const { doc, events } = await renderCanvas();
  await waitFor(() => assert.ok(screen.getByTitle("Перетащить изгиб")));
  const grip = screen.getByTitle("Перетащить изгиб");
  fireEvent.pointerDown(grip, {
    button: 0,
    pointerId: 1,
    clientX: 120,
    clientY: 40,
  });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 140, clientY: 60 });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 160, clientY: 80 });
  assert.equal(events.length, 0);
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 160, clientY: 80 });
  assert.equal(events.length, 1);
  assert.equal(events[0][0].op, "layout.setEdgePath");
  assert.equal(events[0][0].id, "e1");
  const applied = applyAction(doc, {
    actor: "user",
    expectedRevision: 4,
    ops: events[0],
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.revision, 5);
  assert.deepEqual(doc.layout.path.e1, [[120, 40]]);
  fireEvent.pointerDown(grip, {
    button: 0,
    pointerId: 2,
    clientX: 120,
    clientY: 40,
  });
  fireEvent.pointerMove(window, { pointerId: 2, clientX: 150, clientY: 80 });
  fireEvent.pointerCancel(window, { pointerId: 2 });
  assert.equal(events.length, 1);
});

test("custom components are registered and receive the complete graph entity", async () => {
  const CustomNode = ({ data }: { data: GraphNodeData }) =>
    createElement(
      "span",
      null,
      createElement(Handle, { type: "target", position: Position.Left }),
      `custom:${data.entity.id}`,
      createElement(Handle, { type: "source", position: Position.Right }),
    );

  const CustomEdge = ({ data }: { data?: GraphEdgeData }) =>
    createElement(
      "text",
      { "data-testid": "custom-edge" },
      `edge:${data?.entity.id}`,
    );

  await renderCanvas({
    nodeVariant: "custom",
    nodeTypes: { custom: CustomNode },
    edgeType: "custom",
    edgeTypes: { custom: CustomEdge },
  });
  assert.ok(screen.getByText("custom:pay"));
  await waitFor(() =>
    assert.equal(screen.getByTestId("custom-edge").textContent, "edge:e1"),
  );
});
