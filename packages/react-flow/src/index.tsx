import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  useReactFlow,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import type {
  Edge,
  Connection,
  EdgeTypes,
  Node,
  NodeProps,
  NodeTypes,
  OnNodeDrag,
} from "@xyflow/react";
import type { Entity, GraphDocument } from "graph-editor-kit";
import { EditableEdge } from "./editable-edge.js";
import type { EditableEdgeData } from "./editable-edge.js";
export { EditableEdge } from "./editable-edge.js";
export type { EditableEdgeData } from "./editable-edge.js";
export {
  calculateRoute,
  createEditablePath,
  closestRouteSegment,
  alignRoute,
  attachRouteToPorts,
  pullRouteSegment,
  moveRouteBend,
  simplifyRoute,
} from "graph-editor-kit";
export type {
  RoutePoint,
  RouteRequest,
  RouteCalculator,
} from "graph-editor-kit";

export type Point = [number, number];
export type CanvasOperation =
  | { op: "layout.setNodePosition"; id: string; pos: Point }
  | { op: "layout.setEdgePath"; id: string; via: Point[] }
  | {
      op: "edge.add";
      id: string;
      from: string;
      to: string;
      props: Entity["props"];
    }
  | {
      op: "edge.update";
      id: string;
      from: string;
      to: string;
      set: Entity["props"];
      unset: string[];
    }
  | { op: "edge.remove"; id: string }
  | { op: "node.add"; id: string; labels: string[] }
  | { op: "node.remove"; id: string };

export type GraphCanvasProps = {
  graph: GraphDocument["graph"];
  layout: GraphDocument["layout"];
  onAction: (ops: CanvasOperation[]) => unknown;
  onSelectNode?: (id: string) => void;
  nodeVariant?: string;
  dashed?: boolean;
  nodeTypes?: NodeTypes;
  edgeTypes?: EdgeTypes;
  edgeType?: string;
  cornerRadius?: number;
  alignment?: boolean;
  routingMode?: "manual" | "auto";
  calculateRoute?: EditableEdgeData["calculateRoute"];
};

export type GraphCanvasHandle = {
  getViewportCenter: () => Point;
  centerOn: (point: Point) => void;
};

export type GraphNodeData = { name: string; labels: string[]; entity: Entity };
export type GraphEdgeData = EditableEdgeData & { entity: Entity };

const nodeOrigin: Point = [0.5, 0.5];

const fitViewOptions = { padding: 0.35, maxZoom: 1.65 };

function Ports() {
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
    </>
  );
}

export function TaskCard({ id, data }: NodeProps) {
  const { name, labels } = data as GraphNodeData;
  return (
    <div className="card">
      <Ports />
      <div className="entity">
        {labels.map((label) => ":" + label).join(" ")}
      </div>
      <strong>{name}</strong>
      <small>{id}</small>
    </div>
  );
}

export function CompactTask({ data }: NodeProps) {
  const { name } = data as GraphNodeData;
  return (
    <div className="compact">
      <Ports />
      {name}
    </div>
  );
}

/** Existing relation registrations keep using the editable renderer. */
export const RelationEdge = EditableEdge;

function FreeEndpoint() {
  return (
    <div className="free-endpoint">
      <Handle type="source" position={Position.Right} />
      <Handle type="target" position={Position.Left} />
    </div>
  );
}

const defaultNodeTypes: NodeTypes = {
  card: TaskCard,
  compact: CompactTask,
  freeEndpoint: FreeEndpoint,
};

const defaultEdgeTypes: EdgeTypes = {
  relation: RelationEdge,
  editable: EditableEdge,
};

function canvasNodes(
  graph: GraphDocument["graph"],
  layout: GraphDocument["layout"],
  variant: string,
  previous: Node[] = [],
): Node[] {
  const old = new Map(previous.map((node) => [node.id, node]));
  return Object.values(graph.nodes).map((node, i) => {
    const [x, y] = layout.pos[node.id] ?? [
      (i % 4) * 240,
      Math.floor(i / 4) * 150,
    ];
    return {
      ...old.get(node.id),
      id: node.id,
      type: node.labels.includes("connectorEndpoint")
        ? "freeEndpoint"
        : variant,
      draggable: !node.labels.includes("connectorEndpoint"),
      selectable: !node.labels.includes("connectorEndpoint"),
      data: {
        name: String(node.props.name?.[0] ?? node.id),
        labels: node.labels,
        entity: node,
      },
      position: { x, y },
    };
  });
}

const GraphCanvasInner = forwardRef<GraphCanvasHandle, GraphCanvasProps>(
  function GraphCanvasInner(
    {
      graph,
      layout,
      onAction,
      onSelectNode,
      nodeVariant = "card",
      dashed = false,
      nodeTypes,
      edgeTypes,
      edgeType = "editable",
      cornerRadius = 12,
      alignment = false,
      routingMode = "manual",
      calculateRoute,
    },
    ref,
  ) {
    const flow = useReactFlow();
    const container = useRef<HTMLDivElement>(null);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<GraphEdgeData>>(
      [],
    );
    const [initialNodes] = useState(() =>
      canvasNodes(graph, layout, nodeVariant),
    );
    const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
    const registeredNodes = useMemo(
      () => ({ ...defaultNodeTypes, ...nodeTypes }),
      [nodeTypes],
    );
    const registeredEdges = useMemo(
      () => ({ ...defaultEdgeTypes, ...edgeTypes }),
      [edgeTypes],
    );

    useEffect(() => {
      setNodes((previous) => canvasNodes(graph, layout, nodeVariant, previous));
    }, [graph, layout, nodeVariant, setNodes]);
    useImperativeHandle(
      ref,
      () => ({
        getViewportCenter() {
          const rect = container.current?.getBoundingClientRect();
          if (!rect) return [0, 0];
          const position = flow.screenToFlowPosition({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          });
          return [Math.round(position.x), Math.round(position.y)];
        },
        centerOn([x, y]) {
          void flow.setCenter(x, y, { zoom: flow.getZoom(), duration: 200 });
        },
      }),
      [flow],
    );

    const projectedEdges = useMemo(() => {
      const edgeList = Object.values(graph.edges);
      return edgeList.map((edge) => ({
        id: edge.id,
        source: edge.from!,
        target: edge.to!,
        type: edgeType,
        sourceHandle:
          typeof edge.props.sourceHandle?.[0] === "string"
            ? edge.props.sourceHandle[0]
            : null,
        targetHandle:
          typeof edge.props.targetHandle?.[0] === "string"
            ? edge.props.targetHandle[0]
            : null,
        data: {
          entity: edge,
          via: layout.path[edge.id] as Point[] | undefined,
          points: (layout.path[edge.id] ?? []).map(([x, y]) => ({ x, y })),
          routingMode,
          cornerRadius,
          alignment,
          calculateRoute,
          label: edge.labels.join(", "),
          self: edge.from === edge.to,
          offset:
            edgeList
              .filter(
                (e) =>
                  (e.from === edge.from && e.to === edge.to) ||
                  (e.from === edge.to && e.to === edge.from),
              )
              .findIndex((e) => e.id === edge.id) * 30,
          onSelect: () =>
            setEdges((previous) =>
              previous.map((item) => ({
                ...item,
                selected: item.id === edge.id,
              })),
            ),
          onPointsChange: (points: { x: number; y: number }[]) =>
            onAction([
              {
                op: "layout.setEdgePath",
                id: edge.id,
                via: points.map(({ x, y }) => [x, y]),
              },
            ]),
        },
        markerEnd:
          edge.dir === "->"
            ? { type: MarkerType.ArrowClosed, color: "#00796c" }
            : undefined,
        style: {
          stroke: "#00796c",
          strokeWidth: 2,
          strokeDasharray: dashed ? "7 5" : undefined,
        },
      }));
    }, [
      graph.edges,
      layout.path,
      dashed,
      onAction,
      edgeType,
      routingMode,
      cornerRadius,
      alignment,
      calculateRoute,
      setEdges,
    ]);

    useEffect(() => {
      setEdges((previous) =>
        projectedEdges.map((edge) => ({
          ...edge,
          selected:
            previous.find((old) => old.id === edge.id)?.selected ?? false,
        })),
      );
    }, [projectedEdges, setEdges]);

    const connect = useCallback(
      (connection: Connection, id?: string, prefix: CanvasOperation[] = []) => {
        const props: Entity["props"] = {};
        const unset: string[] = [];
        for (const key of ["sourceHandle", "targetHandle"] as const) {
          if (connection[key] != null) props[key] = [connection[key]];
          else unset.push(key);
        }
        if (id)
          onAction([
            ...prefix,
            {
              op: "edge.update",
              id,
              from: connection.source,
              to: connection.target,
              set: props,
              unset,
            },
            ...[graph.edges[id].from!, graph.edges[id].to!]
              .filter(
                (node, i, all) =>
                  all.indexOf(node) === i &&
                  node !== connection.source &&
                  node !== connection.target &&
                  graph.nodes[node]?.labels.includes("connectorEndpoint") &&
                  !Object.values(graph.edges).some(
                    (e) => e.id !== id && (e.from === node || e.to === node),
                  ),
              )
              .map((node): CanvasOperation => ({
                op: "node.remove",
                id: node,
              })),
          ]);
        else {
          let number = 1;
          while (Object.hasOwn(graph.edges, `e${number}`)) number++;
          onAction([
            {
              op: "edge.add",
              id: `e${number}`,
              from: connection.source,
              to: connection.target,
              props,
            },
          ]);
        }
      },
      [graph.edges, graph.nodes, onAction],
    );

    const onNodeDragStop = useCallback<OnNodeDrag<Node>>(
      (_, node, dragged) => {
        onAction(
          (dragged?.length ? dragged : [node]).map((n) => ({
            op: "layout.setNodePosition",
            id: n.id,
            pos: [Math.round(n.position.x), Math.round(n.position.y)],
          })),
        );
      },
      [onAction],
    );

    return (
      <div
        className="graph-canvas"
        ref={container}
        onKeyDown={(event) => {
          if (event.key !== "Delete" && event.key !== "Backspace") return;
          const target = event.target as HTMLElement;
          if (
            target.closest(
              "input, textarea, select, [contenteditable=true], .edge-grip",
            )
          )
            return;
          const selected = edges.filter((edge) => edge.selected);
          if (!selected.length) return;
          event.preventDefault();
          onAction([
            ...selected.map((edge): CanvasOperation => ({
              op: "edge.remove",
              id: edge.id,
            })),
            ...Object.values(graph.nodes)
              .filter(
                (node) =>
                  node.labels.includes("connectorEndpoint") &&
                  selected.some(
                    (edge) =>
                      edge.source === node.id || edge.target === node.id,
                  ) &&
                  !Object.values(graph.edges).some(
                    (edge) =>
                      !selected.some((item) => item.id === edge.id) &&
                      (edge.from === node.id || edge.to === node.id),
                  ),
              )
              .map((node): CanvasOperation => ({
                op: "node.remove",
                id: node.id,
              })),
          ]);
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeOrigin={nodeOrigin}
          nodeTypes={registeredNodes}
          edgeTypes={registeredEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={(connection) => connect(connection)}
          onReconnect={(edge, connection) => connect(connection, edge.id)}
          onReconnectEnd={(event, edge, fixedHandleType, state) => {
            const handleType =
              fixedHandleType === "source" ? "target" : "source";
            if (state.isValid || state.toNode) return;
            const pointer =
              "changedTouches" in event ? event.changedTouches[0] : event;
            if (!pointer) return;
            const point = flow.screenToFlowPosition({
              x: pointer.clientX,
              y: pointer.clientY,
            });
            const old = handleType === "source" ? edge.source : edge.target;
            let anchor = old;
            const ops: CanvasOperation[] = [];
            if (!graph.nodes[old]?.labels.includes("connectorEndpoint")) {
              let index = 1;
              while (Object.hasOwn(graph.nodes, `endpoint${index}`)) index++;
              anchor = `endpoint${index}`;
              ops.push({
                op: "node.add",
                id: anchor,
                labels: ["connectorEndpoint"],
              });
            }
            ops.push({
              op: "layout.setNodePosition",
              id: anchor,
              pos: [point.x, point.y],
            });
            connect(
              {
                source: handleType === "source" ? anchor : edge.source,
                target: handleType === "target" ? anchor : edge.target,
                sourceHandle:
                  handleType === "source" ? null : (edge.sourceHandle ?? null),
                targetHandle:
                  handleType === "target" ? null : (edge.targetHandle ?? null),
              },
              edge.id,
              ops,
            );
          }}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={(_, node) => {
            if (node.type !== "freeEndpoint") onSelectNode?.(node.id);
          }}
          autoPanOnConnect={false}
          autoPanOnNodeDrag={false}
          autoPanOnNodeFocus={false}
          nodesConnectable
          deleteKeyCode={null}
          fitView
          fitViewOptions={fitViewOptions}
          minZoom={0.35}
          maxZoom={3}
        >
          <Background color="#b8c7c0" gap={17} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    );
  },
);

/** Controlled canvas: the host owns the graph, layout, history and completed actions. */
export const GraphCanvas = forwardRef<GraphCanvasHandle, GraphCanvasProps>(
  function GraphCanvas(props, ref) {
    return (
      <ReactFlowProvider nodeOrigin={nodeOrigin}>
        <GraphCanvasInner {...props} ref={ref} />
      </ReactFlowProvider>
    );
  },
);
