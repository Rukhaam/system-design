const test = require("node:test");
const assert = require("node:assert/strict");
const { routes, sample, position } = require("../routes");

test("each courier has a unique key and a dedicated partition", () => {
  assert.deepEqual(
    routes.map((r) => r.partition),
    [0, 1, 2, 3],
  );
  assert.equal(new Set(routes.map((r) => r.id)).size, 4);
});

test("position follows street corners instead of cutting across blocks", () => {
  const path = [
    [0, 0],
    [10, 0],
    [10, 30],
  ];
  assert.deepEqual(position(path, 0.25), { x: 10, y: 0, distance: 40 });
  assert.deepEqual(position(path, 0.5), { x: 10, y: 10, distance: 40 });
  assert.deepEqual(position(path, 1), { x: 10, y: 30, distance: 40 });
});

test("every simulated route advances and repeats after four minutes", () => {
  for (const route of routes) {
    const first = sample(route, 0);
    const next = sample(route, 2000);
    assert.ok(next.metersLeft < first.metersLeft);
    assert.equal(first.secondsLeft - next.secondsLeft, 2);
    assert.equal(first.progress, sample(route, 240000).progress);
  }
});
