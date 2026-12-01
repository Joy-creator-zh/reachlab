'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const model = require('../planner.js');

const detour = model.scenarios[0];
const targetFor = scenario => scenario.target ?? model.forward(scenario.destination)[2];

function plan(scenario, method, target = targetFor(scenario)) {
  return model.plan({ start: scenario.start, circle: scenario.obstacle, target, method });
}

test('forward kinematics reproduces a fully extended pose and both inverse branches', () => {
  const tip = q => model.forward(q)[2];
  assert.deepEqual(tip([0, 0]), { x: 2, y: 0 });
  assert.deepEqual(model.inverse({ x: 2, y: 0 }), [[0, 0]]);
  for (const q1 of [-160, -85, -25, 35, 103, 160]) {
    for (const q2 of [-145, -80, -10, 10, 80, 145]) {
      const target = tip([q1, q2]);
      const solutions = model.inverse(target);
      assert.ok(solutions.some(q => Math.hypot(q[0] - q1, q[1] - q2) < 1e-8));
      for (const solution of solutions) {
        const position = tip(solution);
        assert.ok(Math.hypot(position.x - target.x, position.y - target.y) < 1e-9);
        assert.ok(model.withinLimits(solution));
      }
    }
  }
  assert.equal(model.inverse({ x: 1.2, y: 0.2 }).length, 2);
  assert.equal(model.inverse({ x: -2, y: 0 }).length, 0);
  assert.equal(model.inverse({ x: 0, y: 0 }).length, 0);
});

test('in the detour scenario, direct motion is blocked by an actual link collision', () => {
  const direct = plan(detour, 'direct');
  assert.equal(direct.status, 'blocked');
  assert.equal(direct.reason, 'collision');
  assert.ok(model.clearance(direct.blocked, detour.obstacle) <= 0);
});

test('A* produces a deterministic detour and a positive clearance lower bound', () => {
  const result = plan(detour, 'astar');
  assert.equal(result.status, 'success');
  assert.ok(result.visited.length > 0);
  assert.ok(result.waypoints.length > 2);
  assert.deepEqual(result.waypoints, plan(detour, 'astar').waypoints);
  assert.deepEqual(result.waypoints[0], detour.start);
  assert.ok(result.metrics.clearanceBound > 0);
  assert.ok(result.metrics.minClearance >= result.metrics.clearanceBound);
  assert.ok(result.metrics.error < 1e-9);
  assert.ok(result.metrics.length > 0);

  for (let i = 1; i < result.waypoints.length; i++) {
    const from = result.waypoints[i - 1];
    const to = result.waypoints[i];
    for (let j = 0; j <= 100; j++) {
      const q = from.map((angle, k) => angle + (to[k] - angle) * j / 100);
      assert.ok(model.withinLimits(q));
      assert.ok(model.clearance(q, detour.obstacle) >= result.metrics.clearanceBound - 1e-12);
    }
  }
});

test('both planners take the clear route and reject an unreachable target', () => {
  const [, open, outside] = model.scenarios;
  for (const method of ['direct', 'astar']) {
    const clear = plan(open, method);
    assert.equal(clear.status, 'success');
    assert.equal(clear.waypoints.length, 2);
    assert.equal(clear.visited.length, 0);
    assert.ok(clear.metrics.error < 1e-9);
    assert.ok(clear.metrics.clearanceBound > 0);
    assert.equal(plan(outside, method).status, 'unreachable');
  }
});

test('distinguishes a blocked target, invalid start, and zero-length movement', () => {
  assert.equal(plan(detour, 'astar', detour.obstacle).status, 'goal-blocked');
  const invalid = { ...detour, start: [180, 0] };
  assert.equal(plan(invalid, 'astar').status, 'invalid-start');
  const stationary = plan(detour, 'astar', model.forward(detour.start)[2]);
  assert.equal(stationary.status, 'success');
  assert.ok(stationary.metrics.length < 1e-8);
  assert.ok(stationary.metrics.clearanceBound > 0);
});
