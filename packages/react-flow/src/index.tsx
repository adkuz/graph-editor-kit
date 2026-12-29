import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  Handle,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  MarkerType,
  useReactFlow,
  useNodesState,
} from "@xyflow/react";
import type {
  EdgeProps,
  EdgeTypes,
  Node,
  NodeProps,
  NodeTypes,
  OnNodeDrag,
} from "@xyflow/react";
import type { Entity, GraphDocument } from "graph-editor-kit";

export type Point = [number, number];
export type CanvasOperation =
  | { op: "layout.setNodePosition"; id: string; pos: Point }
  | { op: "layout.setEdgePath"; id: string; via: Point[] };

export type GraphCanvasProps = {
  graph: GraphDocument["graph"];
  layout: GraphDocument["layout"];
  onAction: (ops: CanvasOperation[]) => void;
  onSelectNode?: (id: string) => void;
  nodeVariant?: string;
  dashed?: boolean;
  nodeTypes?: NodeTypes;
  edgeTypes?: EdgeTypes;
  edgeType?: string;
};

export type GraphCanvasHandle = {
  getViewportCenter: () => Point;
  centerOn: (point: Point) => void;
};

export type GraphNodeData = { name: string; labels: string[]; entity: Entity };
export type GraphEdgeData = {
  entity: Entity;
  via?: Point[];
  label: string;
  self: boolean;
  offset: number;
  start: (
    event: ReactPointerEvent<HTMLDivElement>,
    points: Point[],
    index: number,
  ) => void;
};
type PathDraft = { id: string; value: Point[] };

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

export function RelationEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  data,
  style,
}: EdgeProps) {
  const edgeData = data as GraphEdgeData;
  const points: Point[] = edgeData.via?.length
    ? edgeData.via
    : [
        [
          (sourceX + targetX) / 2,
          (sourceY + targetY) / 2 + (edgeData.self ? -80 : edgeData.offset),
        ],
      ];
  const path =
    `M ${sourceX} ${sourceY} ` +
    points.map(([x, y]) => `L ${x} ${y}`).join(" ") +
    ` L ${targetX} ${targetY}`;
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      <EdgeLabelRenderer>
        {points.map(([x, y], index) => (
          <div
            key={index}
            className="edge-grip nodrag nopan"
            style={{
              transform: `translate(-50%,-50%) translate(${x}px,${y}px)`,
            }}
            onPointerDown={(event) => edgeData.start(event, points, index)}
            title="Перетащить изгиб"
          >
            <span className="edge-caption">
              {index === 0 ? edgeData.label : ""}
            </span>
          </div>
        ))}
      </EdgeLabelRenderer>
    </>
  );
}

const defaultNodeTypes: NodeTypes = { card: TaskCard, compact: CompactTask };

const defaultEdgeTypes: EdgeTypes = { relation: RelationEdge };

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
      type: variant,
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
      edgeType = "relation",
    },
    ref,
  ) {
    const flow = useReactFlow();
    const container = useRef<HTMLDivElement>(null);
    const dragCleanup = useRef<(() => void) | null>(null);
    const [draft, setDraft] = useState<PathDraft | null>(null);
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
    useEffect(() => () => dragCleanup.current?.(), []);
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

    const startBend = useCallback(
      (
        event: ReactPointerEvent<HTMLDivElement>,
        id: string,
        points: Point[],
        index: number,
      ) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        dragCleanup.current?.();
        const pointer = event.pointerId;

        const pointerPos = (e: PointerEvent | ReactPointerEvent): Point => {
          const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          return [Math.round(p.x), Math.round(p.y)];
        };

        const start = pointerPos(event);
        const offset: Point = [
          points[index][0] - start[0],
          points[index][1] - start[1],
        ];

        const updated = (e: PointerEvent): Point[] => {
          const p = pointerPos(e);
          const next: Point = [p[0] + offset[0], p[1] + offset[1]];
          return points.map((old, i) => (i === index ? next : old));
        };

        const move = (e: PointerEvent) => {
          if (e.pointerId === pointer) setDraft({ id, value: updated(e) });
        };

        const cleanup = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", end);
          window.removeEventListener("pointercancel", cancel);
          if (dragCleanup.current === cleanup) dragCleanup.current = null;
        };

        const end = (e: PointerEvent) => {
          if (e.pointerId === pointer) {
            const via = updated(e);
            cleanup();
            setDraft(null);
            onAction([{ op: "layout.setEdgePath", id, via }]);
          }
        };

        const cancel = (e: PointerEvent) => {
          if (e.pointerId === pointer) {
            setDraft(null);
            cleanup();
          }
        };

        dragCleanup.current = cleanup;
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", cancel);
      },
      [flow, onAction],
    );

    const edges = useMemo(() => {
      const edgeList = Object.values(graph.edges);
      return edgeList.map((edge) => ({
        id: edge.id,
        source: edge.from!,
        target: edge.to!,
        type: edgeType,
        data: {
          entity: edge,
          via: draft?.id === edge.id ? draft.value : layout.path[edge.id],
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
          start: (
            event: ReactPointerEvent<HTMLDivElement>,
            points: Point[],
            index: number,
          ) => startBend(event, edge.id, points, index),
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
    }, [graph.edges, layout.path, draft, dashed, startBend, edgeType]);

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
      <div className="graph-canvas" ref={container}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeOrigin={nodeOrigin}
          nodeTypes={registeredNodes}
          edgeTypes={registeredEdges}
          onNodesChange={onNodesChange}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={(_, node) => onSelectNode?.(node.id)}
          autoPanOnNodeDrag={false}
          autoPanOnNodeFocus={false}
          nodesConnectable={false}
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
