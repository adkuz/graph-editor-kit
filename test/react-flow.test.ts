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
import type { EdgeProps, ReactFlowInstance } from "@xyflow/react";
import {
  parseDocument,
  applyAction,
  serializeDocument,
  readGraph,
} from "graph-editor-kit";
import { Handle, Position, useReactFlow } from "@xyflow/react";
import { EditableEdge, GraphCanvas } from "@graph-editor-kit/react-flow";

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
Object.defineProperty(dom.window.SVGElement.prototype, "getBBox", {
  value: () => ({ x: 0, y: 0, width: 60, height: 14 }),
});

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
const { render, fireEvent, screen, waitFor, cleanup, act } =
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
  await waitFor(() => assert.ok(screen.getByTestId("rf__edge-e1")));
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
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

async function renderEditableCanvas(
  initial = parseDocument(sample),
  alignment = false,
  deferAction = false,
) {
  let current = initial;
  let flow: ReactFlowInstance;
  const renderedEdges = new Map<string, EdgeProps>();
  const events: CanvasOperation[][] = [];
  let finish: ((accepted: boolean) => void) | undefined;

  const ProbeEdge = (props: EdgeProps) => {
    flow = useReactFlow();
    renderedEdges.set(props.id, props);
    return createElement(EditableEdge, props);
  };

  const edgeTypes = { probe: ProbeEdge };

  const onAction = (ops: CanvasOperation[]) => {
    events.push(ops);

    const apply = () => {
      const result = applyAction(current, {
        actor: "user",
        expectedRevision: current.revision,
        ops,
      });
      assert.equal(result.ok, true);
      current = result.document;
      view.rerender(element());
      return result;
    };

    if (deferAction)
      return new Promise((resolve) => {
        finish = (accepted) => resolve(accepted ? apply() : { ok: false });
      });
    return apply();
  };

  const element = () =>
    createElement(GraphCanvas, {
      graph: current.graph,
      layout: current.layout,
      onAction,
      alignment,
      edgeType: "probe",
      edgeTypes,
    });

  const view = render(element());
  await waitFor(() => assert.ok(renderedEdges.get("e1")));
  return {
    ...view,
    events,
    renderedEdges,
    finish(accepted = true) {
      assert.ok(finish);
      finish(accepted);
    },
    get doc() {
      return current;
    },
    get flow() {
      return flow;
    },
    replace(next: typeof current) {
      current = next;
      view.rerender(element());
    },
  };
}

function edgePath(id = "e1") {
  return screen
    .getByTestId(`rf__edge-${id}`)
    .querySelector(".react-flow__edge-path")!;
}

test("double click projects a point, selects it, and deleting the last point preserves the edge", async () => {
  const doc = parseDocument(sample);
  const empty = applyAction(doc, {
    actor: "user",
    expectedRevision: 4,
    ops: [{ op: "layout.setEdgePath", id: "e1", via: [] }],
  });
  assert.ok(empty.ok);
  const view = await renderEditableCanvas(empty.document);
  await act(() => view.flow.setViewport({ x: 70, y: 80, zoom: 2 }));
  assert.equal(screen.queryAllByTitle("Перетащить изгиб").length, 0);
  const edge = view.renderedEdges.get("e1")!;
  const x = (edge.sourceX + edge.targetX) / 2;
  const y = (edge.sourceY + edge.targetY) / 2;
  const screenPoint = view.flow.flowToScreenPosition({ x, y: y + 7 });
  fireEvent.doubleClick(edgePath(), {
    clientX: screenPoint.x,
    clientY: screenPoint.y,
  });
  assert.deepEqual(view.doc.layout.path.e1, [[x, y]]);
  const grip = await screen.findByRole("button", { name: "Изгиб 1 связи e1" });
  assert.equal(document.activeElement, grip);
  fireEvent.keyDown(grip, { key: "Backspace" });
  assert.equal(view.doc.layout.path.e1, undefined);
  assert.ok(view.doc.graph.edges.e1);
  assert.equal(view.doc.revision, empty.document.revision + 2);
  assert.equal(screen.queryAllByTitle("Перетащить изгиб").length, 0);
  assert.ok(edgePath().getAttribute("d")?.includes("L"));
});

test("point drag converts zoom/pan coordinates, updates immediately, and round trips one event", async () => {
  const view = await renderEditableCanvas();
  await act(() => view.flow.setViewport({ x: 70, y: -30, zoom: 2 }));
  const viewport = view.flow.getViewport();
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  const grip = screen.getByTitle("Перетащить изгиб");
  const beforePath = edgePath().getAttribute("d");
  const start = view.flow.flowToScreenPosition({ x: 120, y: 40 });
  fireEvent.pointerDown(grip, {
    button: 0,
    pointerId: 5,
    clientX: start.x,
    clientY: start.y,
  });
  fireEvent.pointerMove(window, {
    pointerId: 6,
    clientX: start.x + 500,
    clientY: start.y,
  });
  assert.equal(edgePath().getAttribute("d"), beforePath);
  fireEvent.pointerMove(window, {
    pointerId: 5,
    clientX: start.x + 80,
    clientY: start.y + 40,
  });
  assert.notEqual(edgePath().getAttribute("d"), beforePath);
  assert.deepEqual(view.events, []);
  fireEvent.pointerUp(window, {
    pointerId: 5,
    clientX: start.x + 80,
    clientY: start.y + 40,
  });
  assert.deepEqual(view.doc.layout.path.e1, [[160, 60]]);
  assert.deepEqual(view.flow.getViewport(), viewport);
  assert.equal(view.events.length, 1);
  assert.equal(view.doc.revision, 5);
  assert.equal(readGraph(serializeDocument(view.doc)), readGraph(sample));
  const restored = parseDocument(serializeDocument(view.doc));
  assert.deepEqual(restored, view.doc);
  assert.deepEqual(restored.events.slice(0, 4), parseDocument(sample).events);
});

test("node movement updates endpoints while manual bends remain absolute", async () => {
  const view = await renderEditableCanvas();
  const before = edgePath().getAttribute("d");
  const result = applyAction(view.doc, {
    actor: "user",
    expectedRevision: 4,
    ops: [{ op: "layout.setNodePosition", id: "pay", pos: [450, 160] }],
  });
  assert.ok(result.ok);
  view.replace(result.document);
  await waitFor(() => assert.notEqual(edgePath().getAttribute("d"), before));
  assert.deepEqual(view.doc.layout.path.e1, [[120, 40]]);
  assert.deepEqual(view.renderedEdges.get("e1")?.data?.points, [
    { x: 120, y: 40 },
  ]);
});

test("parallel edges keep independent points, labels, markers, selection and deletion", async () => {
  const initial = parseDocument(sample);
  const result = applyAction(initial, {
    actor: "user",
    expectedRevision: 4,
    ops: [
      {
        op: "edge.add",
        id: "e2",
        from: "order",
        to: "pay",
        labels: ["second"],
      },
      {
        op: "layout.setEdgePath",
        id: "e2",
        via: [
          [120, 100],
          [160, 100],
        ],
      },
    ],
  });
  assert.ok(result.ok);
  const view = await renderEditableCanvas(result.document);
  fireEvent.click(screen.getByTestId("rf__edge-e2"));
  assert.equal(screen.queryAllByRole("button", { name: /связи e1/ }).length, 0);
  assert.equal(screen.getAllByRole("button", { name: /связи e2/ }).length, 2);
  assert.ok(edgePath("e2").getAttribute("marker-end"));
  assert.ok(screen.getByText("requires"));
  assert.ok(screen.getByText("second"));
  fireEvent.keyDown(screen.getByRole("button", { name: "Изгиб 1 связи e2" }), {
    key: "Delete",
  });
  assert.deepEqual(view.doc.layout.path.e2, [[160, 100]]);
  assert.deepEqual(view.doc.layout.path.e1, [[120, 40]]);
  const restored = parseDocument(serializeDocument(view.doc));
  assert.deepEqual(restored.layout.path, view.doc.layout.path);
  fireEvent.keyDown(screen.getByTestId("rf__edge-e2"), { key: "Delete" });
  assert.equal(view.doc.graph.edges.e2, undefined);
  assert.equal(view.doc.layout.path.e2, undefined);
  assert.ok(view.doc.graph.edges.e1);
});

test("host document changes and unmount cancel an in-flight point drag", async () => {
  const view = await renderEditableCanvas();
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  const grip = screen.getByTitle("Перетащить изгиб");
  fireEvent.pointerDown(grip, {
    button: 0,
    pointerId: 1,
    clientX: 120,
    clientY: 40,
  });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 180, clientY: 80 });
  const updated = applyAction(view.doc, {
    actor: "agent",
    expectedRevision: 4,
    ops: [{ op: "layout.setEdgePath", id: "e1", via: [[10, 20]] }],
  });
  assert.ok(updated.ok);
  view.replace(updated.document);
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 100 });
  assert.deepEqual(view.events, []);
  assert.deepEqual(view.doc.layout.path.e1, [[10, 20]]);
  fireEvent.pointerDown(screen.getByTitle("Перетащить изгиб"), {
    button: 0,
    pointerId: 2,
    clientX: 10,
    clientY: 20,
  });
  view.unmount();
  fireEvent.pointerUp(window, { pointerId: 2, clientX: 200, clientY: 100 });
  assert.deepEqual(view.events, []);
});

test("legacy edges without data.points render a straight selectable path", async () => {
  const LegacyEdge = (props: EdgeProps) =>
    createElement(EditableEdge, { ...props, data: undefined });

  await renderCanvas({ edgeType: "legacy", edgeTypes: { legacy: LegacyEdge } });
  await waitFor(() => assert.ok(edgePath()));
  assert.match(
    edgePath().getAttribute("d")!,
    /^M [-\d.]+ [-\d.]+ L [-\d.]+ [-\d.]+$/,
  );
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  assert.equal(screen.queryAllByTitle("Перетащить изгиб").length, 0);
});

test("auto mode delegates geometry and disables manual controls and insertion", async () => {
  const calls: unknown[] = [];
  const { events } = await renderCanvas({
    routingMode: "auto",
    calculateRoute: (request) => {
      calls.push(request);
      return [{ x: 100, y: -120 }];
    },
  });
  await waitFor(() => assert.ok(edgePath()));
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  fireEvent.doubleClick(edgePath(), { clientX: 100, clientY: 0 });
  assert.ok(calls.length);
  assert.ok(edgePath().getAttribute("d")?.includes("-120"));
  assert.deepEqual(events, []);
  assert.equal(screen.queryAllByTitle("Перетащить изгиб").length, 0);
});

test("connecting ports creates distinct parallel edges without changing the existing route", async () => {
  const view = await renderEditableCanvas();
  const source = screen.getByTestId("rf__node-order").querySelector(".source")!;
  const target = screen.getByTestId("rf__node-pay").querySelector(".target")!;
  document.elementFromPoint = () => target;
  fireEvent.click(source);
  fireEvent.click(target);
  assert.equal(view.doc.graph.edges.e2.from, "order");
  assert.equal(view.doc.graph.edges.e2.to, "pay");
  document.elementFromPoint = () => target;
  fireEvent.click(source);
  fireEvent.click(target);
  assert.ok(view.doc.graph.edges.e3);
  assert.deepEqual(view.doc.layout.path.e1, [[120, 40]]);
  assert.equal(view.events.length, 2);
});

test("aligned segment pull previews a U at zoom/pan and saves exactly one route action", async () => {
  const initial = parseDocument(sample);
  const empty = applyAction(initial, {
    actor: "user",
    expectedRevision: 4,
    ops: [{ op: "layout.setEdgePath", id: "e1", via: [] }],
  });
  assert.ok(empty.ok);
  const view = await renderEditableCanvas(empty.document, true);
  await act(() => view.flow.setViewport({ x: 70, y: -30, zoom: 2 }));
  const viewport = view.flow.getViewport();
  const edge = view.renderedEdges.get("e1")!;
  const x = (edge.sourceX + edge.targetX) / 2;
  const start = view.flow.flowToScreenPosition({ x, y: edge.sourceY });
  const segment = screen.getByTestId("segment-e1-0");
  const before = edgePath().getAttribute("d");
  fireEvent.pointerDown(segment, {
    button: 0,
    pointerId: 8,
    clientX: start.x,
    clientY: start.y,
  });
  fireEvent.pointerMove(window, {
    pointerId: 8,
    clientX: start.x + 10,
    clientY: start.y - 80,
  });
  assert.notEqual(edgePath().getAttribute("d"), before);
  assert.equal(view.events.length, 0);
  const preview = edgePath().getAttribute("d");
  const highlighted = document.querySelector(".edge-segment.is-active")!;
  assert.equal(
    highlighted.getAttribute("d"),
    `M ${edge.sourceX + 24} ${edge.sourceY - 40} L ${edge.targetX - 24} ${edge.targetY - 40}`,
  );
  fireEvent.pointerUp(window, {
    pointerId: 8,
    clientX: start.x + 10,
    clientY: start.y - 80,
  });
  assert.equal(view.events.length, 1);
  const via = view.doc.layout.path.e1;
  assert.deepEqual(via, [
    [edge.sourceX + 24, edge.sourceY],
    [edge.sourceX + 24, edge.sourceY - 40],
    [edge.targetX - 24, edge.targetY - 40],
    [edge.targetX - 24, edge.targetY],
  ]);
  assert.equal(edgePath().getAttribute("d"), preview);
  assert.deepEqual(view.flow.getViewport(), viewport);
  assert.deepEqual(
    parseDocument(serializeDocument(view.doc)).layout.path.e1,
    via,
  );
  assert.equal(readGraph(serializeDocument(view.doc)), readGraph(sample));
  const current = edgePath().getAttribute("d");
  fireEvent.pointerDown(screen.getByTestId("segment-e1-0"), {
    button: 0,
    pointerId: 9,
    clientX: start.x,
    clientY: start.y,
  });
  fireEvent.pointerMove(window, {
    pointerId: 9,
    clientX: start.x,
    clientY: start.y + 60,
  });
  fireEvent.pointerCancel(window, { pointerId: 9 });
  assert.equal(edgePath().getAttribute("d"), current);
  assert.equal(view.events.length, 1);
});

test("dropping an endpoint in empty space detaches it and preserves its route on save", async () => {
  const view = await renderEditableCanvas();
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  const updater = screen
    .getByTestId("rf__edge-e1")
    .querySelector(".react-flow__edgeupdater-target")!;
  document.elementFromPoint = () => document.body;
  fireEvent.mouseDown(updater, {
    button: 0,
    clientX: 240,
    clientY: 0,
    view: window,
  });
  fireEvent.mouseMove(document, {
    buttons: 1,
    clientX: 650,
    clientY: 450,
    view: window,
  });
  fireEvent.mouseUp(document, {
    button: 0,
    clientX: 650,
    clientY: 450,
    view: window,
  });
  assert.notEqual(view.doc.graph.edges.e1.to, "pay");
  const anchor = view.doc.graph.edges.e1.to!;
  assert.deepEqual(view.doc.graph.nodes[anchor].labels, ["connectorEndpoint"]);
  assert.deepEqual(view.doc.layout.path.e1, [[120, 40]]);
  assert.deepEqual(parseDocument(serializeDocument(view.doc)), view.doc);
  const target = screen.getByTestId("rf__node-pay").querySelector(".target")!;
  document.elementFromPoint = () => target;
  await screen.findByTestId("rf__edge-e1");
  const freeUpdater = screen
    .getByTestId("rf__edge-e1")
    .querySelector(".react-flow__edgeupdater-target")!;
  fireEvent.mouseDown(freeUpdater, {
    button: 0,
    clientX: 650,
    clientY: 450,
    view: window,
  });
  fireEvent.mouseMove(document, {
    buttons: 1,
    clientX: 240,
    clientY: 0,
    view: window,
  });
  fireEvent.mouseUp(document, {
    button: 0,
    clientX: 240,
    clientY: 0,
    view: window,
  });
  assert.equal(view.doc.graph.edges.e1.to, "pay");
  assert.equal(view.doc.graph.nodes[anchor], undefined);
  assert.deepEqual(view.doc.layout.path.e1, [[120, 40]]);
});

for (const aligned of [false, true]) {
  test(`release retains ${aligned ? "segment" : "bend"} geometry until the host acknowledges it`, async () => {
    const view = await renderEditableCanvas(
      parseDocument(sample),
      aligned,
      true,
    );
    fireEvent.click(screen.getByTestId("rf__edge-e1"));
    const target = aligned
      ? screen.getByTestId("segment-e1-0")
      : screen.getByTitle("Перетащить изгиб");
    const before = edgePath().getAttribute("d");
    const start = view.flow.flowToScreenPosition({ x: 120, y: 40 });
    fireEvent.pointerDown(target, {
      button: 0,
      pointerId: 41,
      clientX: start.x,
      clientY: start.y,
    });
    fireEvent.pointerMove(window, {
      pointerId: 41,
      clientX: start.x,
      clientY: start.y + 90,
    });
    const preview = edgePath().getAttribute("d");
    assert.notEqual(preview, before);
    const oldValues: (string | null)[] = [];
    const observer = new MutationObserver((records) => {
      oldValues.push(...records.map((record) => record.oldValue));
    });
    observer.observe(edgePath(), {
      attributes: true,
      attributeFilter: ["d"],
      attributeOldValue: true,
    });
    try {
      fireEvent.pointerUp(window, {
        pointerId: 41,
        clientX: start.x,
        clientY: start.y + 90,
      });
      assert.equal(view.events.length, 1);
      assert.equal(view.doc.revision, 4);
      for (let frame = 0; frame < 2; frame++) {
        await act(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            ),
        );
        assert.equal(edgePath().getAttribute("d"), preview);
      }
      await act(async () => view.finish());
      assert.equal(view.doc.revision, 5);
      assert.equal(edgePath().getAttribute("d"), preview);
      assert.ok(
        !oldValues.includes(before),
        "old geometry must never be painted during handoff",
      );
    } finally {
      observer.disconnect();
    }
  });
}

test("a rejected route action rolls the retained preview back to the host document", async () => {
  const view = await renderEditableCanvas(parseDocument(sample), false, true);
  fireEvent.click(screen.getByTestId("rf__edge-e1"));
  const before = edgePath().getAttribute("d");
  fireEvent.pointerDown(screen.getByTitle("Перетащить изгиб"), {
    button: 0,
    pointerId: 42,
    clientX: 120,
    clientY: 40,
  });
  fireEvent.pointerMove(window, { pointerId: 42, clientX: 160, clientY: 80 });
  fireEvent.pointerUp(window, { pointerId: 42, clientX: 160, clientY: 80 });
  assert.notEqual(edgePath().getAttribute("d"), before);
  await act(async () => view.finish(false));
  assert.equal(edgePath().getAttribute("d"), before);
  assert.equal(view.doc.revision, 4);
});
