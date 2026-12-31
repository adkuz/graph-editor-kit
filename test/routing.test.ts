import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateRoute,
  attachRouteToPorts,
  moveRouteBend,
  alignRoute,
  pullRouteSegment,
  closestRouteSegment,
  createEditablePath,
} from "graph-editor-kit";

test("path follows source, intermediate points and target in order", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 30 },
    { x: 80, y: 60 },
  ];
  assert.equal(createEditablePath(points), "M 0 0 L 40 0 L 40 30 L 80 60");
  assert.equal(
    createEditablePath([{ x: -10, y: 4 }, ...points.slice(1)]),
    "M -10 4 L 40 0 L 40 30 L 80 60",
  );
});

test("rounded corners are clipped and support diagonal segments", () => {
  assert.equal(
    createEditablePath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      50,
    ),
    "M 0 0 L 5 0 Q 10 0 10 5 L 10 10",
  );
  assert.equal(
    createEditablePath(
      [
        { x: 0, y: 0 },
        { x: 6, y: 8 },
        { x: 12, y: 0 },
      ],
      5,
    ),
    "M 0 0 L 3 4 Q 6 8 9 4 L 12 0",
  );
});

test("coincident and missing points never produce invalid SVG", () => {
  assert.equal(createEditablePath([]), "");
  assert.equal(
    createEditablePath(
      [
        { x: 4, y: 2 },
        { x: 4, y: 2 },
      ],
      12,
    ),
    "M 4 2",
  );
  assert.equal(
    createEditablePath(
      [
        { x: 4, y: 2 },
        { x: 4, y: 2 },
        { x: 10, y: 2 },
      ],
      12,
    ),
    "M 4 2 L 10 2",
  );
  assert.equal(
    createEditablePath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      NaN,
    ),
    "M 0 0 L 10 10",
  );
});

test("insertion projects onto the nearest segment, including endpoints and zero length segments", () => {
  const route = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  assert.deepEqual(closestRouteSegment(route, { x: 110, y: 60 }), {
    index: 1,
    point: { x: 100, y: 60 },
    distance: 10,
  });
  assert.deepEqual(closestRouteSegment(route, { x: -10, y: 0 }).point, {
    x: 0,
    y: 0,
  });
  assert.deepEqual(
    closestRouteSegment(
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      { x: 5, y: 7 },
    ).point,
    { x: 6, y: 6 },
  );
});

test("auto routing fallback preserves intermediate points without mutating input", () => {
  const existingPoints = [{ x: 20, y: 80 }];
  const route = calculateRoute({
    source: { x: 0, y: 0 },
    target: { x: 40, y: 0 },
    obstacles: [],
    existingPoints,
  });
  assert.deepEqual(route, existingPoints);
  route[0].x = 100;
  assert.equal(existingPoints[0].x, 20);
});

test("alignment inserts orthogonal elbows and preserves anchors and endpoints", () => {
  const input = [
    { x: 0, y: 0 },
    { x: 60, y: 40 },
    { x: 100, y: 0 },
  ];
  const route = alignRoute(input);
  assert.deepEqual(route, [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 40 },
    { x: 100, y: 40 },
    { x: 100, y: 0 },
  ]);
  assert.deepEqual(alignRoute(route), route);
  assert.deepEqual(
    alignRoute([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]),
    [{ x: 0, y: 0 }],
  );
  assert.equal(input.length, 3);
});

test("terminal segments add only the attachment legs required to keep endpoints fixed", () => {
  assert.deepEqual(
    pullRouteSegment(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      0,
      { x: 12, y: -40 },
    ),
    [
      { x: 0, y: 0 },
      { x: 0, y: -40 },
      { x: 100, y: -40 },
      { x: 100, y: 0 },
    ],
  );
  assert.deepEqual(
    pullRouteSegment(
      [
        { x: 10, y: 100 },
        { x: 10, y: 0 },
      ],
      0,
      { x: 30, y: 12 },
    ),
    [
      { x: 10, y: 100 },
      { x: 40, y: 100 },
      { x: 40, y: 0 },
      { x: 10, y: 0 },
    ],
  );
});

test("repeated segment and bend edits preserve orthogonality without accumulating elbows", () => {
  const route = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 80 },
    { x: 140, y: 80 },
    { x: 140, y: 0 },
    { x: 200, y: 0 },
  ];
  let next = route;
  for (let i = 0; i < 20; i++) next = pullRouteSegment(next, 2, { x: 0, y: 2 });
  assert.equal(next.length, route.length);
  assert.deepEqual(next.slice(0, 2), route.slice(0, 2));
  assert.deepEqual(next.slice(-2), route.slice(-2));
  next = moveRouteBend(next, 2, { x: 60, y: 100 });
  assert.equal(next.length, route.length);
  assert.deepEqual(next[0], route[0]);
  assert.deepEqual(next.at(-1), route.at(-1));
  for (let i = 1; i < next.length; i++)
    assert.ok(next[i].x === next[i - 1].x || next[i].y === next[i - 1].y);
});

test("ports keep outward normals on all four sides, including wrong-way approaches", () => {
  const normals = {
    left: [-1, 0],
    right: [1, 0],
    top: [0, -1],
    bottom: [0, 1],
  };
  for (const source of Object.keys(normals) as (keyof typeof normals)[]) {
    for (const target of Object.keys(normals) as (keyof typeof normals)[]) {
      const route = attachRouteToPorts(
        [
          { x: 0, y: 0 },
          { x: 80, y: 60 },
          { x: 200, y: 100 },
        ],
        source,
        target,
      );
      for (const [a, b, side] of [
        [route[0], route[1], source],
        [route.at(-1)!, route.at(-2)!, target],
      ] as const) {
        const [nx, ny] = normals[side];
        assert.equal(nx ? b.y - a.y : b.x - a.x, 0);
        assert.ok((b.x - a.x) * nx + (b.y - a.y) * ny > 0);
      }
      assert.deepEqual(attachRouteToPorts(route, source, target), route);
    }
  }
});

test("crossing an adjacent parallel segment collapses the elbow even when the pointer skips its level", () => {
  const route = [
    { x: 0, y: -40 },
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 40 },
    { x: 100, y: 40 },
    { x: 100, y: 100 },
  ];
  const collapsed = pullRouteSegment(route, 1, { x: 0, y: 65 });
  assert.deepEqual(collapsed, [
    { x: 0, y: -40 },
    { x: 0, y: 40 },
    { x: 100, y: 40 },
    { x: 100, y: 100 },
  ]);
  const vertical = route.map(({ x, y }) => ({ x: y, y: x }));
  assert.deepEqual(
    pullRouteSegment(vertical, 1, { x: 65, y: 0 }),
    collapsed.map(({ x, y }) => ({ x: y, y: x })),
  );
  assert.equal(
    pullRouteSegment(route, 1, { x: 0, y: 39 }).length,
    route.length,
  );
  assert.deepEqual(pullRouteSegment(route, 1, { x: 0, y: 40 }), collapsed);
});

test("terminal drag and port attachment compose without a backward spur in every orientation", () => {
  const base = [
    { x: 0, y: 0 },
    { x: 140, y: 0 },
    { x: 140, y: -100 },
    { x: 240, y: -100 },
  ];
  const expected = [
    { x: 0, y: 0 },
    { x: 24, y: 0 },
    { x: 24, y: 40 },
    { x: 140, y: 40 },
    { x: 140, y: -100 },
    { x: 240, y: -100 },
  ];
  const sides = ["right", "bottom", "left", "top"] as const;

  const rotate = (
    { x, y }: { x: number; y: number },
    turns: number,
  ): { x: number; y: number } =>
    turns ? rotate({ x: -y, y: x }, turns - 1) : { x: x || 0, y: y || 0 };

  for (let turns = 0; turns < 4; turns++) {
    for (const reverse of [false, true]) {
      const source = sides[turns],
        target = sides[(turns + 2) % 4];
      const route = base.map((p) => rotate(p, turns));
      const wanted = expected.map((p) => rotate(p, turns));
      if (reverse) {
        route.reverse();
        wanted.reverse();
      }
      const result = attachRouteToPorts(
        pullRouteSegment(
          route,
          reverse ? route.length - 2 : 0,
          rotate({ x: 0, y: 40 }, turns),
        ),
        reverse ? target : source,
        reverse ? source : target,
      );
      assert.deepEqual(result, wanted);
      assert.deepEqual(
        attachRouteToPorts(
          result,
          reverse ? target : source,
          reverse ? source : target,
        ),
        result,
      );
      const movedIndex = 2;
      let repeated = result;
      for (let i = 0; i < 10; i++) {
        repeated = attachRouteToPorts(
          pullRouteSegment(repeated, movedIndex, rotate({ x: 0, y: 2 }, turns)),
          reverse ? target : source,
          reverse ? source : target,
        );
        assert.equal(repeated.length, wanted.length);
      }
    }
  }
});

test("wrong-way collinear approaches detour without reversing along the same line", () => {
  const route = attachRouteToPorts(
    [
      { x: 0, y: 0 },
      { x: -100, y: 0 },
    ],
    "right",
    "left",
  );
  assert.deepEqual(attachRouteToPorts(route, "right", "left"), route);
  for (let i = 1; i < route.length - 1; i++) {
    const a = route[i - 1],
      b = route[i],
      c = route[i + 1];
    assert.ok((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) >= 0);
  }
});
