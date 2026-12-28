import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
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
import "@xyflow/react/dist/style.css";
import "./style.css";
import sample from "./graph.pg";
import {
  parseDocument,
  serializeDocument,
  readGraph,
  applyAction,
  applyActionWithConfirmation,
} from "../src/index.ts";
import { nodeFormValues, nodeFormCommands } from "./node-actions.mjs";

function Ports() {
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
    </>
  );
}

function TaskCard({ id, data }) {
  return (
    <div className="card">
      <Ports />
      <div className="entity">{data.labels.map((l) => ":" + l).join(" ")}</div>
      <strong>{data.name}</strong>
      <small>{id}</small>
    </div>
  );
}

function CompactTask({ data }) {
  return (
    <div className="compact">
      <Ports />
      {data.name}
    </div>
  );
}

const nodeTypes = { card: TaskCard, compact: CompactTask };

function Link({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  data,
  style,
}) {
  const points = data.via?.length
    ? data.via
    : [
        [
          (sourceX + targetX) / 2,
          (sourceY + targetY) / 2 + (data.self ? -80 : data.offset),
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
            onPointerDown={(e) => data.start(e, points, index)}
            title="Перетащить изгиб"
          >
            <span className="edge-caption">
              {index === 0 ? data.label : ""}
            </span>
          </div>
        ))}
      </EdgeLabelRenderer>
    </>
  );
}

const edgeTypes = { relation: Link };

const nodeOrigin = [0.5, 0.5];

const fitViewOptions = { padding: 0.35, maxZoom: 1.65 };

function canvasNodes(graph, layout, variant, previous = []) {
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
      },
      position: { x, y },
    };
  });
}

function Canvas({ document, variant, dashed, onAction, onSelectNode }) {
  const flow = useReactFlow(),
    [draft, setDraft] = useState(null);
  const { graph, layout } = document;
  const [nodes, setNodes, onNodesChange] = useNodesState(() =>
    canvasNodes(graph, layout, variant),
  );
  useEffect(() => {
    setNodes((previous) => canvasNodes(graph, layout, variant, previous));
  }, [graph, layout, variant, setNodes]);
  const commit = useCallback(
    (part, id, value) => {
      setDraft(null);
      onAction([
        part === "pos"
          ? { op: "layout.setNodePosition", id, pos: value }
          : { op: "layout.setEdgePath", id, via: value },
      ]);
    },
    [onAction],
  );
  const startBend = useCallback(
    (e, id, points, index) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const pointer = e.pointerId;

      const pointerPos = (event) => {
        const p = flow.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });
        return [Math.round(p.x), Math.round(p.y)];
      };

      const offset = pointerPos(e).map((v, i) => points[index][i] - v);

      const updated = (ev) => {
        const p = pointerPos(ev).map((v, i) => v + offset[i]);
        return points.map((old, i) => (i === index ? p : old));
      };

      const move = (ev) => {
        if (ev.pointerId === pointer)
          setDraft({ part: "path", id, value: updated(ev) });
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", cancel);
      };

      const end = (ev) => {
        if (ev.pointerId === pointer) {
          commit("path", id, updated(ev));
          cleanup();
        }
      };

      const cancel = (ev) => {
        if (ev.pointerId === pointer) {
          setDraft(null);
          cleanup();
        }
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", cancel);
    },
    [flow, commit],
  );
  const edges = useMemo(() => {
    const edgeList = Object.values(graph.edges);
    return edgeList.map((edge) => ({
      id: edge.id,
      source: edge.from,
      target: edge.to,
      type: "relation",
      data: {
        via:
          draft?.part === "path" && draft.id === edge.id
            ? draft.value
            : layout.path[edge.id],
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
        start: (e, points, index) => startBend(e, edge.id, points, index),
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
  }, [graph.edges, layout.path, draft, dashed, startBend]);
  const onNodeDragStop = useCallback(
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
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeOrigin={nodeOrigin}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeDragStop={onNodeDragStop}
      onNodeClick={(_, node) => onSelectNode(node.id)}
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
  );
}

function NodeForm({ node, nodes, onSubmit, onCancel, onDelete }) {
  const [values, setValues] = useState(() => nodeFormValues(node, nodes)),
    [formError, setFormError] = useState("");

  const change = (key) => (event) =>
    setValues((old) => ({ ...old, [key]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    setFormError("");
    try {
      onSubmit(node, values);
    } catch (error) {
      setFormError(error.message);
    }
  }

  return (
    <form className="node-form" onSubmit={submit}>
      <div className="node-form-heading">
        <div>
          <h2>{node ? "Изменить узел" : "Новый узел"}</h2>
          <p>
            {node
              ? "ID сохраняется при изменении узла."
              : "Создание узла и его позиции — одно действие."}
          </p>
        </div>
      </div>
      {formError && (
        <div role="alert" className="form-error">
          {formError}
        </div>
      )}
      <div className="node-fields">
        <label>
          ID
          <input
            value={values.id}
            onChange={change("id")}
            readOnly={!!node}
            required
            aria-describedby="node-id-help"
          />
          <small id="node-id-help">
            {node
              ? "Постоянный идентификатор"
              : "Уникальный идентификатор узла"}
          </small>
        </label>
        <label>
          Название
          <input
            value={values.name}
            onChange={change("name")}
            placeholder="Например, Проверка"
          />
          <small>Отображается на карточке; пустое поле удаляет название.</small>
        </label>
      </div>
      <label>
        Метки <span className="field-note">JSON-массив строк</span>
        <input
          value={values.labelsText}
          onChange={change("labelsText")}
          spellCheck={false}
        />
        <small>Например: ["task", "review"]</small>
      </label>
      <label>
        Другие свойства <span className="field-note">JSON-объект</span>
        <textarea
          value={values.propertiesText}
          onChange={change("propertiesText")}
          rows={4}
          spellCheck={false}
        />
        <small>
          Каждое свойство — непустой массив значений, например{" "}
          {`{"weight":[1], "tags":["заказ"]}`}. Название задаётся выше.
        </small>
      </label>
      <div className="form-actions">
        <button className="primary" type="submit">
          {node ? "Применить изменения" : "Создать узел"}
        </button>
        <button type="button" onClick={onCancel}>
          Отмена
        </button>
        {node && (
          <button
            type="button"
            className="danger"
            onClick={() => onDelete(node)}
          >
            Удалить узел
          </button>
        )}
      </div>
    </form>
  );
}

function DeleteNodeDialog({ request, onResolve }) {
  const dialog = useRef(null),
    cancelButton = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    cancelButton.current?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);
  const { node, connectedEdges } = request;
  return (
    <dialog
      ref={dialog}
      className="delete-dialog"
      aria-labelledby="delete-dialog-title"
      aria-describedby="delete-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        onResolve(false);
      }}
    >
      <h2 id="delete-dialog-title">Удалить узел?</h2>
      <p id="delete-dialog-description">
        Узел <strong>{String(node.props.name?.[0] ?? node.id)}</strong> (
        {node.id}) будет удалён.
        {connectedEdges.length > 0 && (
          <>
            {" "}
            Вместе с ним будут удалены связи:{" "}
            <strong>{connectedEdges.length}</strong>, а также их маршруты.
          </>
        )}
      </p>
      <div className="dialog-actions">
        <button
          ref={cancelButton}
          type="button"
          onClick={() => onResolve(false)}
        >
          Отмена
        </button>
        <button
          type="button"
          className="danger-confirm"
          onClick={() => onResolve(true)}
        >
          Удалить узел
        </button>
      </div>
    </dialog>
  );
}

function readConfirmationSetting() {
  try {
    return (
      localStorage.getItem("graph-editor-confirm-node-deletion") !== "false"
    );
  } catch {
    return true;
  }
}

function App() {
  const [doc, setDoc] = useState(() => parseDocument(sample)),
    [filename, setFilename] = useState("graph.pg"),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  const [variant, setVariant] = useState("card"),
    [dashed, setDashed] = useState(false),
    [tab, setTab] = useState("pg"),
    [selectedId, setSelectedId] = useState(null),
    [creating, setCreating] = useState(false);
  const stageRef = useRef(null),
    docRef = useRef(doc),
    flow = useReactFlow();
  const [confirmDeletion, setConfirmDeletion] = useState(
      readConfirmationSetting,
    ),
    [pendingDeletion, setPendingDeletion] = useState(null);
  const selectedNode =
    selectedId !== null &&
    Object.prototype.hasOwnProperty.call(doc.graph.nodes, selectedId)
      ? doc.graph.nodes[selectedId]
      : null;
  const action = useCallback((ops) => {
    const current = docRef.current;
    const result = applyAction(current, {
      actor: "user",
      expectedRevision: current.revision,
      ops,
    });
    if (result.ok) {
      docRef.current = result.document;
      setDoc(result.document);
      setError("");
    } else setError(result.error);
    return result;
  }, []);
  const selectNode = useCallback((id) => {
    setSelectedId(id);
    setCreating(false);
    setTab("node");
  }, []);

  function beginCreate() {
    setSelectedId(null);
    setCreating(true);
    setTab("node");
    setError("");
  }

  function cancelForm() {
    setSelectedId(null);
    setCreating(false);
    setTab("pg");
    setError("");
  }

  function newPosition() {
    const rect = stageRef.current.getBoundingClientRect();
    const center = flow.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    const existing = Object.values(doc.graph.nodes).map(
      (node, i) =>
        doc.layout.pos[node.id] ?? [(i % 4) * 240, Math.floor(i / 4) * 150],
    );
    let x = Math.round(center.x),
      y = Math.round(center.y);
    for (let i = 0; i < existing.length + 1; i++) {
      const candidate = [
        Math.round(center.x) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 180,
        Math.round(center.y) + Math.floor(i / 7) * 120,
      ];
      if (
        existing.every(
          ([px, py]) =>
            Math.abs(px - candidate[0]) >= 160 ||
            Math.abs(py - candidate[1]) >= 100,
        )
      ) {
        [x, y] = candidate;
        break;
      }
    }
    return [x, y];
  }

  function submitNode(node, values) {
    const position = node ? null : newPosition();
    const commands = nodeFormCommands(node, values, position);
    const result = action(commands);
    if (!result.ok) throw new Error(result.error);
    if (!node) {
      setSelectedId(values.id);
      setCreating(false);
      flow.setCenter(position[0], position[1], {
        zoom: flow.getZoom(),
        duration: 200,
      });
    }
  }

  function changeConfirmationSetting(event) {
    const enabled = event.target.checked;
    setConfirmDeletion(enabled);
    try {
      localStorage.setItem(
        "graph-editor-confirm-node-deletion",
        String(enabled),
      );
    } catch {
      /* The setting still works for this session. */
    }
  }

  const confirmNodeDeletion = useCallback(
    (request) =>
      new Promise((resolve) => setPendingDeletion({ request, resolve })),
    [],
  );

  function resolveDeletion(approved) {
    if (!pendingDeletion) return;
    const { resolve } = pendingDeletion;
    setPendingDeletion(null);
    resolve(approved);
  }

  async function deleteNode(node) {
    const expected = docRef.current;
    const result = await applyActionWithConfirmation(
      () => docRef.current,
      {
        actor: "user",
        expectedRevision: expected.revision,
        ops: [{ op: "node.remove", id: node.id }],
      },
      confirmDeletion ? { confirmNodeDeletion } : {},
    );
    if (result.ok) {
      if (docRef.current !== expected) {
        setError("Документ изменился во время подтверждения");
        return;
      }
      docRef.current = result.document;
      setDoc(result.document);
      cancelForm();
    } else if (!result.cancelled) setError(result.error);
  }

  async function open(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const next = parseDocument(await file.text());
      docRef.current = next;
      setDoc(next);
      setFilename(file.name);
      setGeneration((n) => n + 1);
      setSelectedId(null);
      setCreating(false);
      setTab("pg");
      setError("");
    } catch (err) {
      setError("Не удалось открыть " + file.name + ": " + err.message);
    }
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([serializeDocument(doc)], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <main>
      <header>
        <div className="app-icon" aria-hidden="true">
          ◇
        </div>
        <h1>Редактор графа</h1>
        <label className="open">
          Открыть .pg
          <input type="file" accept=".pg,text/plain" onChange={open} />
        </label>
        <button className="save" onClick={download}>
          Сохранить .pg
        </button>
      </header>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <section className="workspace">
        <div className="toolbar">
          <strong>{filename}</strong>
          <button className="add-node" type="button" onClick={beginCreate}>
            + Добавить узел
          </button>
          <label>
            Узлы{" "}
            <select
              value={variant}
              onChange={(e) => setVariant(e.target.value)}
            >
              <option value="card">Карточки</option>
              <option value="compact">Компактные</option>
            </select>
          </label>
          <label className="confirmation-setting">
            <input
              type="checkbox"
              checked={confirmDeletion}
              onChange={changeConfirmationSetting}
            />{" "}
            Подтверждать удаление
          </label>
          <label>
            Связи{" "}
            <select
              value={String(dashed)}
              onChange={(e) => setDashed(e.target.value === "true")}
            >
              <option value="false">Сплошные</option>
              <option value="true">Пунктирные</option>
            </select>
          </label>
        </div>
        <div className="stage" ref={stageRef}>
          <Canvas
            key={generation}
            document={doc}
            variant={variant}
            dashed={dashed}
            onAction={action}
            onSelectNode={selectNode}
          />
        </div>
        <div className="hint">
          Выберите карточку для изменения или перетащите её. Точку на линии
          можно перемещать.
        </div>
      </section>
      <section className="inspector">
        <nav>
          {[
            ["node", "Узел"],
            ["pg", "Граф для агента"],
            ["layout", "Раскладка"],
            ["history", "История"],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {name}
            </button>
          ))}
          <span>Ревизия {doc.revision}</span>
        </nav>
        <div hidden={tab !== "node"}>
          {creating || selectedNode ? (
            <NodeForm
              key={`${generation}:${creating ? "create:" : `edit:${selectedId}`}`}
              node={creating ? null : selectedNode}
              nodes={doc.graph.nodes}
              onSubmit={submitNode}
              onCancel={cancelForm}
              onDelete={deleteNode}
            />
          ) : (
            <p className="empty-selection">
              Выберите узел на холсте или добавьте новый.
            </p>
          )}
        </div>
        {tab === "pg" ? (
          <pre>{readGraph(serializeDocument(doc))}</pre>
        ) : tab === "layout" ? (
          <pre>{JSON.stringify(doc.layout, null, 2)}</pre>
        ) : tab === "history" ? (
          <ol reversed>
            {[...doc.events].reverse().map((e) => (
              <li key={e.rev}>
                <b>#{e.rev}</b>{" "}
                {e.ops.map((o) => o.op + " · " + o.id).join(" / ")}
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      {pendingDeletion && (
        <DeleteNodeDialog
          request={pendingDeletion.request}
          onResolve={resolveDeletion}
        />
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <ReactFlowProvider nodeOrigin={nodeOrigin}>
    <App />
  </ReactFlowProvider>,
);
