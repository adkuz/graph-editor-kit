/** Geometry in canvas coordinates; independent of React, DOM and file I/O. */
export type RoutePoint = { x: number; y: number };
export type RouteRequest = {
  source: RoutePoint;
  target: RoutePoint;
  obstacles: readonly { x: number; y: number; width: number; height: number }[];
  existingPoints: readonly RoutePoint[];
};
export type RouteCalculator = (request: RouteRequest) => RoutePoint[];

/** Extension point for a future obstacle router. Returns intermediate points only. */
export const calculateRoute: RouteCalculator = ({ existingPoints }) =>
  existingPoints.map((point) => ({ ...point }));

/** Sequential segments, with quadratic corners clipped to half each adjacent segment. */
export function createEditablePath(
  points: readonly RoutePoint[],
  cornerRadius = 0,
): string {
  const clean = points.filter(
    (p, i) =>
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      (!i || p.x !== points[i - 1].x || p.y !== points[i - 1].y),
  );
  if (!clean.length) return "";
  const radius = Number.isFinite(cornerRadius) ? Math.max(0, cornerRadius) : 0;
  let path = `M ${clean[0].x} ${clean[0].y}`;
  for (let i = 1; i < clean.length; i++) {
    const current = clean[i],
      previous = clean[i - 1],
      next = clean[i + 1];
    if (!next || !radius) {
      path += ` L ${current.x} ${current.y}`;
      continue;
    }
    const before = Math.hypot(current.x - previous.x, current.y - previous.y);
    const after = Math.hypot(next.x - current.x, next.y - current.y);
    const distance = Math.min(radius, before / 2, after / 2);
    if (!distance) continue;
    const entry = {
      x: current.x + ((previous.x - current.x) / before) * distance,
      y: current.y + ((previous.y - current.y) / before) * distance,
    };
    const exit = {
      x: current.x + ((next.x - current.x) / after) * distance,
      y: current.y + ((next.y - current.y) / after) * distance,
    };
    path += ` L ${entry.x} ${entry.y} Q ${current.x} ${current.y} ${exit.x} ${exit.y}`;
  }
  return path;
}

/** The segment index is also the insertion index in the intermediate-points array. */
export function closestRouteSegment(
  points: readonly RoutePoint[],
  click: RoutePoint,
) {
  let best = { index: 0, point: { ...points[0] }, distance: Infinity };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared
      ? Math.max(
          0,
          Math.min(
            1,
            ((click.x - a.x) * dx + (click.y - a.y) * dy) / lengthSquared,
          ),
        )
      : 0;
    const point = { x: a.x + t * dx, y: a.y + t * dy };
    const distance = Math.hypot(click.x - point.x, click.y - point.y);
    if (distance < best.distance) best = { index: i, point, distance };
  }
  return best;
}

/** Keep the supplied anchors, inserting axis-aligned elbows between them. */
export function alignRoute(points: readonly RoutePoint[]): RoutePoint[] {
  const result: RoutePoint[] = [];
  for (const point of points) {
    const previous = result.at(-1);
    if (previous?.x === point.x && previous.y === point.y) continue;
    if (previous && previous.x !== point.x && previous.y !== point.y)
      result.push({ x: point.x, y: previous.y });
    result.push({ ...point });
  }
  return result;
}

/** Translate a segment; only terminal segments need an extra attachment leg. */
export function pullRouteSegment(
  route: readonly RoutePoint[],
  index: number,
  delta: RoutePoint,
): RoutePoint[] {
  const result = route.map((point) => ({ ...point }));
  const a = result[index],
    b = result[index + 1];
  if (!a || !b) return result;
  const axis = a.y === b.y ? "y" : "x";
  if (!delta[axis]) return result;
  const start = a[axis];
  let destination = start + delta[axis];
  const levels = [
    index >= 2 ? route[index - 1][axis] : undefined,
    index + 3 < route.length ? route[index + 2][axis] : undefined,
  ].filter(
    (level): level is number =>
      level !== undefined &&
      level !== start &&
      (level - start) * delta[axis] > 0 &&
      Math.abs(level - start) <= Math.abs(delta[axis]),
  );
  if (levels.length)
    destination = levels.sort(
      (x, y) => Math.abs(x - start) - Math.abs(y - start),
    )[0];
  a[axis] = destination;
  b[axis] = destination;
  if (index === 0) result.unshift({ ...route[0] });
  if (index === route.length - 2) result.push({ ...route.at(-1)! });
  return simplifyRoute(result);
}

/** Remove redundant zero-length and collinear vertices. */
export function simplifyRoute(route: readonly RoutePoint[]): RoutePoint[] {
  const result: RoutePoint[] = [];
  for (const point of route) {
    const last = result.at(-1);
    if (last?.x === point.x && last.y === point.y) continue;
    result.push({ ...point });
    while (result.length >= 3) {
      const [a, b, c] = result.slice(-3);
      if (!((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)))
        break;
      result.splice(result.length - 2, 1);
    }
  }
  return result;
}

/** Move a bend and adjust its neighbours, preserving remote sections. */
export function moveRouteBend(
  route: readonly RoutePoint[],
  index: number,
  point: RoutePoint,
): RoutePoint[] {
  if (index <= 0 || index >= route.length - 1)
    return route.map((p) => ({ ...p }));
  const result = route.map((p) => ({ ...p }));
  const original = route[index];
  for (const neighbour of [index - 1, index + 1]) {
    const axis = route[neighbour].y === original.y ? "y" : "x";
    result[neighbour][axis] = point[axis];
  }
  result[index] = { ...point };
  if (index === 1) result.unshift({ ...route[0] });
  if (index === route.length - 2) result.push({ ...route.at(-1)! });
  return simplifyRoute(result);
}

/** Enforce an outward normal at both ports without changing remote bends. */
export function attachRouteToPorts(
  route: readonly RoutePoint[],
  sourceSide: "left" | "right" | "top" | "bottom",
  targetSide: "left" | "right" | "top" | "bottom",
): RoutePoint[] {
  const normal = {
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
    top: { x: 0, y: -1 },
    bottom: { x: 0, y: 1 },
  };

  const attach = (points: RoutePoint[], side: typeof sourceSide) => {
    if (points.length < 2) return points;
    const [port, next] = points;
    const n = normal[side];
    const dx = next.x - port.x,
      dy = next.y - port.y;
    if (n.x ? dy === 0 && dx * n.x > 0 : dx === 0 && dy * n.y > 0)
      return points;
    const stub = { x: port.x + n.x * 24, y: port.y + n.y * 24 };
    // A collinear point behind the port needs a detour, not an out-and-back spike.
    if (n.x ? dy === 0 : dx === 0) {
      const turn = n.x
        ? { x: stub.x, y: stub.y + 24 }
        : { x: stub.x + 24, y: stub.y };
      const approach = n.x
        ? { x: next.x, y: turn.y }
        : { x: turn.x, y: next.y };
      return simplifyRoute([port, stub, turn, approach, ...points.slice(1)]);
    }
    const elbow = n.x ? { x: stub.x, y: next.y } : { x: next.x, y: stub.y };
    // Drop the old projected endpoint: retaining it creates the spur seen during drag.
    return simplifyRoute([port, stub, elbow, ...points.slice(1)]);
  };

  return attach(
    attach(simplifyRoute(route), sourceSide).reverse(),
    targetSide,
  ).reverse();
}
