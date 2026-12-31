import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { BaseEdge, EdgeLabelRenderer, useReactFlow } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import {
  calculateRoute,
  alignRoute,
  attachRouteToPorts,
  pullRouteSegment,
  moveRouteBend,
  closestRouteSegment,
  createEditablePath,
} from "graph-editor-kit";
import type { RouteCalculator, RoutePoint } from "graph-editor-kit";

export type EditableEdgeData = {
  points?: RoutePoint[];
  routingMode?: "manual" | "auto";
  cornerRadius?: number;
  alignment?: boolean;
  calculateRoute?: RouteCalculator;
  obstacles?: Parameters<RouteCalculator>[0]["obstacles"];
  onSelect?: () => void;
  onPointsChange?: (points: RoutePoint[]) => unknown;
  label?: string;
  self?: boolean;
  offset?: number;
  /** Legacy PG canvas route, accepted for existing custom integrations. */
  via?: [number, number][];
};

export function EditableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerStart,
  markerEnd,
  data,
  style,
  selected,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
  interactionWidth,
}: EdgeProps) {
  const edgeData = (data ?? {}) as EditableEdgeData;
  const flow = useReactFlow();
  const [draft, setDraft] = useState<RoutePoint[] | null>(null);
  const [activeSegment, setActiveSegment] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const pendingCommit = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);
  const manual = edgeData.routingMode !== "auto";
  const editable = manual;
  const pendingFocus = useRef<number | null>(null);
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  const source = { x: sourceX, y: sourceY },
    target = { x: targetX, y: targetY };
  const saved =
    edgeData.points ?? edgeData.via?.map(([x, y]) => ({ x, y })) ?? [];
  const fallback = saved.length
    ? saved
    : edgeData.self
      ? [
          { x: sourceX + 40, y: sourceY - 90 },
          { x: targetX - 40, y: targetY - 90 },
        ]
      : edgeData.offset
        ? [
            {
              x: (sourceX + targetX) / 2,
              y: (sourceY + targetY) / 2 + edgeData.offset,
            },
          ]
        : [];
  const rawPoints =
    draft ??
    (manual
      ? fallback
      : (edgeData.calculateRoute ?? calculateRoute)({
          source,
          target,
          obstacles: edgeData.obstacles ?? [],
          existingPoints: fallback,
        }));
  const aligned = !!edgeData.alignment;

  function normalizedRoute(via: RoutePoint[]) {
    return attachRouteToPorts(
      aligned ? alignRoute([source, ...via, target]) : [source, ...via, target],
      sourcePosition,
      targetPosition,
    );
  }

  const route = normalizedRoute(rawPoints);
  const points = aligned ? route.slice(1, -1) : rawPoints;
  const path = createEditablePath(
    route,
    aligned ? 0 : (edgeData.cornerRadius ?? 12),
  );
  const middleIndex = Math.floor((route.length - 1) / 2);
  const caption =
    route.length > 1
      ? {
          x: (route[middleIndex].x + route[middleIndex + 1].x) / 2,
          y: (route[middleIndex].y + route[middleIndex + 1].y) / 2,
        }
      : {
          x: (sourceX + targetX) / 2,
          y: (sourceY + targetY) / 2,
        };

  // A new host document (including rejected/remote changes) invalidates an in-flight edit.
  useEffect(() => {
    pendingCommit.current++;
    setDraft(null);
    setActiveSegment(null);
    setActive(pendingFocus.current);
    if (pendingFocus.current !== null)
      controls.current[pendingFocus.current]?.focus();
    pendingFocus.current = null;
    return () => cleanupRef.current?.();
  }, [edgeData.points, edgeData.via, edgeData.onPointsChange, manual, aligned]);
  useEffect(() => {
    if (!selected) {
      cleanupRef.current?.();
      setDraft(null);
      setActiveSegment(null);
      setActive(null);
    }
  }, [selected]);

  function commit(next: RoutePoint[]) {
    const value = aligned
      ? normalizedRoute(next).slice(1, -1)
      : next.map((point) => ({ ...point }));
    // Retain the release geometry until the host publishes its document. Clearing it
    // here paints the old route while GraphCanvas/React Flow reconcile their state.
    setDraft(value);
    const request = ++pendingCommit.current;

    const reject = () => {
      if (pendingCommit.current === request) setDraft(null);
    };

    const settle = (result: unknown) => {
      if (
        result === false ||
        (typeof result === "object" &&
          result !== null &&
          "ok" in result &&
          result.ok === false)
      )
        reject();
    };

    try {
      if (edgeData.onPointsChange) {
        const result = edgeData.onPointsChange(value);
        if (result && typeof result === "object" && "then" in result)
          void Promise.resolve(result).then(settle, reject);
        else settle(result);
      } else {
        flow.setEdges((edges) =>
          edges.map((edge) =>
            edge.id === id
              ? {
                  ...edge,
                  selected: true,
                  data: { ...edge.data, points: value, routingMode: "manual" },
                }
              : edge,
          ),
        );
      }
    } catch (error) {
      reject();
      throw error;
    }
  }

  function start(
    event: ReactPointerEvent<HTMLButtonElement | SVGPathElement>,
    index: number,
    segment = false,
  ) {
    if (event.button !== 0 || !editable) return;
    event.stopPropagation();
    event.preventDefault();
    cleanupRef.current?.();
    pendingCommit.current++;
    setActive(segment ? null : index);
    setActiveSegment(segment ? index : null);
    if (!segment) (event.currentTarget as HTMLButtonElement).focus();
    edgeData.onSelect?.();
    const pointer = event.pointerId;
    const startPosition = flow.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    const origin = points[index];
    const element =
      event.currentTarget.closest(".graph-canvas") ?? event.currentTarget;
    element.setPointerCapture?.(pointer);

    const updated = (e: PointerEvent) => {
      const position = flow.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });
      if (segment)
        return pullRouteSegment(route, index, {
          x: position.x - startPosition.x,
          y: position.y - startPosition.y,
        }).slice(1, -1);
      if (aligned)
        return moveRouteBend(route, index + 1, {
          x: origin.x + position.x - startPosition.x,
          y: origin.y + position.y - startPosition.y,
        }).slice(1, -1);
      return points.map((point, i) =>
        i === index
          ? {
              x: origin.x + position.x - startPosition.x,
              y: origin.y + position.y - startPosition.y,
            }
          : { ...point },
      );
    };

    const move = (e: PointerEvent) => {
      if (e.pointerId === pointer) {
        const next = updated(e);
        setDraft(next);
        if (segment) {
          const preview = normalizedRoute(next);
          const horizontal = route[index].y === route[index + 1].y;
          const pointerPosition = flow.screenToFlowPosition({
            x: e.clientX,
            y: e.clientY,
          });
          let bestIndex = null,
            distance = Infinity;
          for (let i = 0; i < preview.length - 1; i++) {
            if ((preview[i].y === preview[i + 1].y) !== horizontal) continue;
            const hit = closestRouteSegment(
              [preview[i], preview[i + 1]],
              pointerPosition,
            );
            if (hit.distance < distance) {
              bestIndex = i;
              distance = hit.distance;
            }
          }
          setActiveSegment(bestIndex);
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      element.removeEventListener(
        "lostpointercapture",
        cancel as EventListener,
      );
      if (element.hasPointerCapture?.(pointer))
        element.releasePointerCapture(pointer);
      if (cleanupRef.current === cleanup) cleanupRef.current = null;
    };

    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const next = updated(e);
      cleanup();
      setActiveSegment(null);
      if (
        next.length !== points.length ||
        next.some(
          (point, i) => point.x !== points[i]?.x || point.y !== points[i]?.y,
        )
      )
        commit(next);
      else setDraft(null);
    };

    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      cleanup();
      setDraft(null);
      setActiveSegment(null);
    };

    cleanupRef.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    element.addEventListener("lostpointercapture", cancel as EventListener);
  }

  return (
    <>
      <g
        className={`editable-edge${selected ? " is-selected" : ""}`}
        onDoubleClick={(event) => {
          if (!editable) return;
          event.stopPropagation();
          event.preventDefault();
          const hit = closestRouteSegment(
            route,
            flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
          );
          const next = [
            ...route.slice(1, -1).slice(0, hit.index),
            hit.point,
            ...route.slice(1, -1).slice(hit.index),
          ];
          pendingFocus.current = hit.index;
          edgeData.onSelect?.();
          commit(next);
        }}
      >
        <BaseEdge
          id={id}
          path={path}
          markerStart={markerStart}
          markerEnd={markerEnd}
          style={{
            ...style,
            strokeWidth: selected
              ? Math.max(3, Number(style?.strokeWidth) || 2)
              : style?.strokeWidth,
          }}
          interactionWidth={interactionWidth ?? 24}
          label={label ?? edgeData.label}
          labelX={caption.x}
          labelY={caption.y - 18}
          labelStyle={labelStyle}
          labelShowBg={labelShowBg}
          labelBgStyle={labelBgStyle}
          labelBgPadding={labelBgPadding}
          labelBgBorderRadius={labelBgBorderRadius}
        />
        {aligned &&
          editable &&
          route.slice(0, -1).map((point, index) => {
            const next = route[index + 1];
            return (
              <path
                key={index}
                className={`edge-segment nodrag nopan${activeSegment === index ? " is-active" : ""}`}
                data-testid={`segment-${id}-${index}`}
                d={createEditablePath([point, next])}
                fill="none"
                stroke={activeSegment === index ? "#0757b055" : "transparent"}
                strokeWidth={interactionWidth ?? 24}
                style={{
                  cursor: point.y === next.y ? "ns-resize" : "ew-resize",
                }}
                onPointerDown={(event) => start(event, index, true)}
              />
            );
          })}
      </g>
      {selected &&
        editable &&
        ((draft ?? saved).length > 0 || (aligned && points.length > 0)) && (
          <EdgeLabelRenderer>
            {points.map(({ x, y }, index) => (
              <button
                key={index}
                type="button"
                ref={(element) => {
                  controls.current[index] = element;
                }}
                className={`edge-grip nodrag nopan${active === index ? " is-active" : ""}`}
                style={{
                  transform: `translate(-50%,-50%) translate(${x}px,${y}px)`,
                }}
                title="Перетащить изгиб"
                aria-label={`Изгиб ${index + 1} связи ${id}`}
                onPointerDown={(event) => start(event, index)}
                onClick={(event) => {
                  event.stopPropagation();
                  setActive(index);
                }}
                onDoubleClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  if (event.key !== "Delete" && event.key !== "Backspace")
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  cleanupRef.current?.();
                  setDraft(null);
                  setActiveSegment(null);
                  commit(points.filter((_, i) => i !== index));
                  setActive(null);
                }}
              />
            ))}
          </EdgeLabelRenderer>
        )}
    </>
  );
}
