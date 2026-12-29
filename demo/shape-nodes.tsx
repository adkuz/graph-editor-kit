import type { ChangeEventHandler } from "react";
import type { Node, NodeProps } from "@xyflow/react";
import type { GraphNodeData } from "@graph-editor-kit/react-flow";
import { Handle, Position } from "@xyflow/react";
import { CompactTask, TaskCard } from "@graph-editor-kit/react-flow";
import { nodeShape, shapes } from "./shapes.ts";

const shapeOptions = [
  ["", "Авто", "M14 8H106V64H14Z M24 24H49 M24 36H87"],
  ...shapes,
];

function ShapeSymbol({ path }: { path: string }) {
  return (
    <svg className="shape-symbol" viewBox="0 0 120 72" aria-hidden="true">
      <path d={path} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ShapePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
}) {
  return (
    <fieldset className="shape-picker">
      <legend>Фигура · {shapeOptions.find(([id]) => id === value)?.[1]}</legend>
      <div className="shape-options">
        {shapeOptions.map(([id, title, path]) => (
          <label key={id} className="shape-option">
            <input
              type="radio"
              name="shape"
              value={id}
              checked={value === id}
              onChange={onChange}
            />
            <ShapeSymbol path={path} />
            {title}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DiagramNode(props: NodeProps<Node<GraphNodeData>>) {
  const { type } = props;
  const { entity, name } = props.data;
  const currentShape = nodeShape(entity.props);
  const shape = shapes.find(([id]) => id === currentShape);
  if (!shape)
    return type === "compact" ? (
      <CompactTask {...props} />
    ) : (
      <TaskCard {...props} />
    );
  return (
    <div className={`diagram-node diagram-${type}`}>
      <div className="diagram-symbol" title={shape[1]}>
        <ShapeSymbol path={shape[2]} />
        <Handle type="target" position={Position.Left} />
        <Handle type="source" position={Position.Right} />
      </div>
      <strong>{name}</strong>
      {type === "card" && (
        <small>
          {[entity.id, ...entity.labels.map((label) => ":" + label)].join(
            " · ",
          )}
        </small>
      )}
    </div>
  );
}

export const demoNodeTypes = { card: DiagramNode, compact: DiagramNode };
