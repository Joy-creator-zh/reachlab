(function (root) {
  'use strict';

  const rad = degrees => degrees * Math.PI / 180;
  const deg = radians => radians * 180 / Math.PI;
  const links = [1.15, 0.85];
  const limits = [[-165, 165], [-150, 150]];
  const linkRadius = 0.045;
  const gridStep = 5;
  const sampleStep = 0.75;
  const obstacle = { x: 1.38, y: -0.12, radius: 0.18 };
  const scenarios = [
    { id: 'detour', name: 'Obstacle detour', start: [-80, 55], destination: [35, 80], obstacle },
    { id: 'open', name: 'Clear path', start: [-100, 75], destination: [-53, 62], obstacle },
    { id: 'outside', name: 'Out of reach', start: [-80, 55], target: { x: 1.96, y: 1.25 }, obstacle },
  ];

  function interpolate(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function jointDistance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  function forward(q) {
    const base = { x: 0, y: 0 };
    const elbow = { x: links[0] * Math.cos(rad(q[0])), y: links[0] * Math.sin(rad(q[0])) };
    const tip = {
      x: elbow.x + links[1] * Math.cos(rad(q[0] + q[1])),
      y: elbow.y + links[1] * Math.sin(rad(q[0] + q[1])),
    };
    return [base, elbow, tip];
  }

  function withinLimits(q) {
    return limits.every(([min, max], index) => q[index] >= min - 1e-9 && q[index] <= max + 1e-9);
  }

  function inverse({ x, y }) {
    const [l1, l2] = links;
    const factor = (x * x + y * y - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    if (!Number.isFinite(factor) || Math.abs(factor) > 1 + 1e-10) return [];
    const angle = Math.acos(Math.max(-1, Math.min(1, factor)));
    return (angle < 1e-9 ? [0] : [angle, -angle])
      .map(q2 => {
        const q1 = Math.atan2(y, x) - Math.atan2(l2 * Math.sin(q2), l1 + l2 * Math.cos(q2));
        const normalized = Math.atan2(Math.sin(q1), Math.cos(q1));
        return [deg(normalized), deg(q2)];
      })
      .filter(withinLimits);
  }

  function pointSegmentDistance(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const fraction = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, fraction));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function clearance(q, circle) {
    const [base, elbow, tip] = forward(q);
    const centerDistance = Math.min(pointSegmentDistance(circle, base, elbow), pointSegmentDistance(circle, elbow, tip));
    return centerDistance - circle.radius - linkRadius;
  }

  function inspectMove(a, b, circle, collect = false) {
    const delta1 = b[0] - a[0];
    const delta2 = b[1] - a[1];
    const pieces = Math.max(1, Math.ceil(Math.max(Math.abs(delta1), Math.abs(delta2)) / sampleStep));
    // The farthest link point travels at most this far to its nearest sample.
    const bound = (links[0] * Math.abs(rad(delta1)) + links[1] * Math.abs(rad(delta1 + delta2))) / (2 * pieces);
    const samples = collect ? [] : null;
    let minimum = Infinity;
    let lastDistance;
    let firstUncertain;
    for (let i = 0; i <= pieces; i += 1) {
      const q = interpolate(a, b, i / pieces);
      const distance = clearance(q, circle);
      minimum = Math.min(minimum, distance);
      if (collect) samples.push(q);
      if (distance <= 0 || !withinLimits(q)) {
        return { valid: false, reason: 'collision', blocked: q, samples, minimum };
      }
      if (i > 0 && Math.min(distance, lastDistance) <= bound && !firstUncertain) {
        firstUncertain = interpolate(a, b, (i - 0.5) / pieces);
        if (!collect) return { valid: false };
      }
      lastDistance = distance;
    }
    if (firstUncertain) return { valid: false, reason: 'clearance', blocked: firstUncertain, samples, minimum };
    return { valid: true, samples, minimum, lowerBound: minimum - bound };
  }

  function makeGrid(circle) {
    const width = (limits[0][1] - limits[0][0]) / gridStep + 1;
    const height = (limits[1][1] - limits[1][0]) / gridStep + 1;
    const points = Array.from({ length: width * height }, (_, i) => [
      limits[0][0] + (i % width) * gridStep,
      limits[1][0] + Math.floor(i / width) * gridStep,
    ]);
    const free = points.map(q => clearance(q, circle) > 0);

    function adjacent(index, allowSame = false) {
      const x = index % width;
      const y = Math.floor(index / width);
      const neighbors = [];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if ((!dx && !dy && !allowSame) || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
          const next = index + dy * width + dx;
          if (free[next]) neighbors.push(next);
        }
      }
      return neighbors;
    }

    function anchors(q) {
      const x = Math.round((q[0] - limits[0][0]) / gridStep);
      const y = Math.round((q[1] - limits[1][0]) / gridStep);
      return adjacent(y * width + x, true).filter(i => inspectMove(q, points[i], circle).valid);
    }

    return { points, free, adjacent, anchors };
  }

  class MinHeap {
    constructor() { this.nodes = []; }

    push(node) {
      const nodes = this.nodes;
      let index = nodes.length;
      nodes.push(node);
      while (index > 0) {
        const parent = Math.floor((index - 1) / 2);
        if (nodes[parent].priority <= node.priority) break;
        nodes[index] = nodes[parent];
        index = parent;
      }
      nodes[index] = node;
    }

    pop() {
      const nodes = this.nodes;
      const first = nodes[0];
      const last = nodes.pop();
      if (!nodes.length) return first;
      let index = 0;
      while (2 * index + 1 < nodes.length) {
        const left = 2 * index + 1;
        const right = left + 1;
        const child = right < nodes.length && nodes[right].priority < nodes[left].priority ? right : left;
        if (last.priority <= nodes[child].priority) break;
        nodes[index] = nodes[child];
        index = child;
      }
      nodes[index] = last;
      return first;
    }
  }

  function shortestGridPath(start, goals, circle, grid) {
    const { points } = grid;
    const goalEdges = new Map();
    goals.forEach(q => grid.anchors(q).forEach(index => {
      if (!goalEdges.has(index)) goalEdges.set(index, []);
      goalEdges.get(index).push(q);
    }));

    const visited = [];
    if (!goalEdges.size) return { visited };
    const frontier = new MinHeap();
    const distances = Array(points.length).fill(Infinity);
    const parents = new Int32Array(points.length).fill(-1);
    const closed = new Uint8Array(points.length);
    const heuristic = q => Math.min(...goals.map(goal => jointDistance(q, goal)));

    function queue(index, distance, parent) {
      if (distance >= distances[index]) return;
      distances[index] = distance;
      parents[index] = parent;
      frontier.push({ index, priority: distance + heuristic(points[index]) });
    }

    grid.anchors(start).forEach(index => queue(index, jointDistance(start, points[index]), -1));
    let bestEnd;
    let bestDistance = Infinity;
    while (frontier.nodes.length) {
      const { index, priority } = frontier.pop();
      if (priority >= bestDistance) break;
      if (closed[index]) continue;
      closed[index] = 1;
      const current = points[index];
      visited.push(current);
      for (const goal of goalEdges.get(index) || []) {
        const distance = distances[index] + jointDistance(current, goal);
        if (distance < bestDistance) {
          bestEnd = { index, goal };
          bestDistance = distance;
        }
      }
      for (const next of grid.adjacent(index)) {
        if (closed[next] || !inspectMove(current, points[next], circle).valid) continue;
        queue(next, distances[index] + jointDistance(current, points[next]), index);
      }
    }

    if (!bestEnd) return { visited };
    const waypoints = [bestEnd.goal];
    for (let i = bestEnd.index; i !== -1; i = parents[i]) waypoints.push(points[i]);
    waypoints.push(start);
    return { visited, waypoints: waypoints.reverse() };
  }

  function success(waypoints, circle, target, visited) {
    const samples = [waypoints[0]];
    let minClearance = clearance(waypoints[0], circle);
    let clearanceBound = minClearance;
    for (let i = 1; i < waypoints.length; i += 1) {
      const segment = inspectMove(waypoints[i - 1], waypoints[i], circle, true);
      samples.push(...segment.samples.slice(1));
      minClearance = Math.min(minClearance, segment.minimum);
      clearanceBound = Math.min(clearanceBound, segment.lowerBound);
    }
    const trace = samples.map(q => forward(q)[2]);
    const length = trace.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - trace[index].x, point.y - trace[index].y), 0);
    const last = trace.at(-1);
    return {
      status: 'success', samples, trace, visited, waypoints,
      metrics: { length, minClearance, clearanceBound, error: Math.hypot(last.x - target.x, last.y - target.y) },
    };
  }

  function plan({ start, target, circle, method = 'astar', grid = makeGrid(circle) }) {
    if (!withinLimits(start) || clearance(start, circle) <= 0) return { status: 'invalid-start', visited: [] };
    const goals = inverse(target);
    if (!goals.length) return { status: 'unreachable', visited: [] };
    const freeGoals = goals.filter(q => clearance(q, circle) > 0)
      .sort((a, b) => jointDistance(start, a) - jointDistance(start, b));
    if (!freeGoals.length) return { status: 'goal-blocked', visited: [], goal: goals[0] };

    const attempts = freeGoals.map(goal => inspectMove(start, goal, circle, true));
    const directIndex = attempts.findIndex(result => result.valid);
    if (directIndex !== -1) {
      // A clear chord is already the shortest joint-space route to the closest
      // goal only when it reaches the first branch. Other branches can be shorter via A*.
      if (method === 'direct' || directIndex === 0) {
        return success([start, freeGoals[directIndex]], circle, target, []);
      }
    }
    if (method === 'direct') {
      const attempt = attempts[0];
      return {
        status: 'blocked', visited: [], blocked: attempt.blocked, reason: attempt.reason,
        trace: attempt.samples.map(q => forward(q)[2]),
      };
    }

    const { waypoints, visited } = shortestGridPath(start, freeGoals, circle, grid);
    if (!waypoints && directIndex !== -1) return success([start, freeGoals[directIndex]], circle, target, visited);
    if (!waypoints) return { status: 'no-path', visited, blocked: attempts[0].blocked };
    const gridDistance = waypoints.slice(1).reduce((sum, q, i) => sum + jointDistance(waypoints[i], q), 0);
    if (directIndex !== -1 && jointDistance(start, freeGoals[directIndex]) <= gridDistance) {
      return success([start, freeGoals[directIndex]], circle, target, visited);
    }
    return success(waypoints, circle, target, visited);
  }

  const API = { links, limits, linkRadius, gridStep, scenarios, forward, inverse, clearance, withinLimits, inspectMove, makeGrid, plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.ReachLab = API;
}(globalThis));
