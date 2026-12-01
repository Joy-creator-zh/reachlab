'use strict';

const model = window.ReachLab;
const get = id => document.getElementById(id);
const workspace = get('workspace');
const jointCanvas = get('joint-space');
const play = get('play');
const scrub = get('scrub');
const targetForm = get('target-form');
const targetInputs = [get('target-x'), get('target-y')];
const scenarioButtons = [...document.querySelectorAll('[data-scenario]')];
const methodButtons = [...document.querySelectorAll('[data-method]')];
const palette = {
  grid: '#273237', axis: '#5e7176', ink: '#a8b7b6', bright: '#eef2ed',
  route: '#d1f88b', blue: '#8ebddd', obstacle: '#f29c84', background: '#161c1f',
};
const mono = 'Consolas, "SFMono-Regular", monospace';
const tau = Math.PI * 2;

let scenario;
let target;
let method = 'astar';
let grid;
let result;
let baseline;
let plot;
let progress = 0;
let frame = 0;
let playing = false;

function drawing(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (!width || !height) return null;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function circle(ctx, x, y, radius, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function line(ctx, points, color, width, dash = []) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function plotLabel(ctx, value, x, y, color) {
  ctx.font = '9px ' + mono;
  ctx.textAlign = 'left';
  const width = ctx.measureText(value).width;
  ctx.fillStyle = palette.background;
  ctx.fillRect(x - 3, y - 9, width + 6, 12);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function positionAt(t) {
  if (result?.status !== 'success') return scenario.start;
  const cursor = t * (result.samples.length - 1);
  const index = Math.floor(cursor);
  const from = result.samples[index];
  const to = result.samples[Math.min(index + 1, result.samples.length - 1)];
  return from.map((value, i) => value + (to[i] - value) * (cursor - index));
}

function drawArm(ctx, transform, q, ghost = false, color = palette.blue) {
  const coordinates = model.forward(q).map(transform);
  const [base, elbow, tip] = coordinates;
  if (ghost) {
    line(ctx, coordinates, color + '78', 1.8, [4, 4]);
    circle(ctx, elbow.x, elbow.y, 4, palette.background, color + '78');
    circle(ctx, tip.x, tip.y, 4, palette.background, color + '78');
    return;
  }
  const armWidth = Math.max(5, model.linkRadius * 2 * plot.scale);
  line(ctx, coordinates, '#0f171c', armWidth + 5);
  line(ctx, coordinates, '#314d5d', armWidth);
  line(ctx, coordinates, color, 2.15);
  circle(ctx, base.x, base.y, 12, '#263641', color, 1.6);
  circle(ctx, base.x, base.y, 5, color);
  circle(ctx, elbow.x, elbow.y, 7.5, '#21333d', color, 1.6);
  circle(ctx, elbow.x, elbow.y, 2.5, color);
  circle(ctx, tip.x, tip.y, 5.5, color, '#0f171c', 1.6);
}

function drawWorkspace() {
  const view = drawing(workspace);
  if (!view) return;
  const { ctx, width, height } = view;
  const x0 = width * 0.5;
  const y0 = height * 0.51;
  const scale = Math.min((width - 33) / 4.52, (height - 40) / 4.52);
  const transform = ({ x, y }) => ({ x: x0 + x * scale, y: y0 - y * scale });
  plot = { x0, y0, scale };

  const step = scale / 4;
  const gridLeft = x0 - Math.ceil(x0 / step) * step;
  const gridTop = y0 - Math.ceil(y0 / step) * step;
  for (let x = gridLeft; x < width; x += step) line(ctx, [{ x, y: 0 }, { x, y: height }], palette.grid, 0.65);
  for (let y = gridTop; y < height; y += step) line(ctx, [{ x: 0, y }, { x: width, y }], palette.grid, 0.65);
  line(ctx, [{ x: 0, y: y0 }, { x: width, y: y0 }], palette.axis, 0.8);
  line(ctx, [{ x: x0, y: 0 }, { x: x0, y: height }], palette.axis, 0.8);

  ctx.font = '10px ' + mono;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'center';
  for (const value of [-2, -1, 1, 2]) {
    const x = x0 + value * scale;
    const y = y0 - value * scale;
    ctx.fillText(String(value), x, y0 + 14);
    ctx.fillText(String(value), x0 - 11, y + 3);
  }
  ctx.fillText('X', width - 13, y0 - 7);
  ctx.fillText('Y', x0 + 10, 17);

  ctx.setLineDash([4, 6]);
  circle(ctx, x0, y0, model.links[0] * scale + model.links[1] * scale, null, '#4b626b');
  circle(ctx, x0, y0, Math.abs(model.links[0] - model.links[1]) * scale, null, '#394b50');
  ctx.setLineDash([]);

  const obstacle = transform(scenario.obstacle);
  const radius = scenario.obstacle.radius * scale;
  circle(ctx, obstacle.x, obstacle.y, radius, '#492f2b', palette.obstacle, 1.2);
  ctx.save();
  ctx.clip();
  for (let i = -radius * 2; i < radius * 2; i += 4) {
    line(ctx, [{ x: obstacle.x + i, y: obstacle.y + radius }, { x: obstacle.x + i + radius * 2, y: obstacle.y - radius }], '#8d574d', 0.7);
  }
  ctx.restore();

  if (method === 'astar' && baseline.trace?.length) {
    line(ctx, baseline.trace.map(transform), '#c47765b5', 1.4, [3, 5]);
  }

  if (result.trace?.length) {
    const success = result.status === 'success';
    const route = result.trace.map(transform);
    const color = success ? palette.route : palette.obstacle;
    line(ctx, route, success ? '#293b27' : '#4e3029', 5);
    line(ctx, route, color, 1.8, success ? [] : [4, 4]);
    if (success) {
      for (let i = 0; i < route.length; i += Math.max(1, Math.floor(route.length / 12))) {
        circle(ctx, route[i].x, route[i].y, 2, palette.background, color);
      }
      drawArm(ctx, transform, result.waypoints.at(-1), true, palette.route);
    }
  }

  if (result.blocked || result.goal) drawArm(ctx, transform, result.blocked || result.goal, true, palette.obstacle);
  const start = transform(model.forward(scenario.start)[2]);
  circle(ctx, start.x, start.y, 5.5, palette.background, palette.blue);
  drawArm(ctx, transform, positionAt(progress));

  const rawTarget = transform(target);
  const targetPoint = { x: Math.max(13, Math.min(width - 13, rawTarget.x)), y: Math.max(14, Math.min(height - 13, rawTarget.y)) };
  const offCanvas = targetPoint.x !== rawTarget.x || targetPoint.y !== rawTarget.y;
  const targetColor = result.status === 'success' ? palette.route : palette.obstacle;
  circle(ctx, targetPoint.x, targetPoint.y, 7.2, palette.background, targetColor, 1.4);
  circle(ctx, targetPoint.x, targetPoint.y, 2.4, targetColor);
  const label = offCanvas ? 'TARGET (OFF PLOT)' : 'TARGET';
  plotLabel(ctx, label, Math.min(width - (offCanvas ? 112 : 45), targetPoint.x + 12), Math.max(15, targetPoint.y - 10), targetColor);
  plotLabel(ctx, 'START', Math.min(width - 40, start.x + 10), Math.min(height - 8, start.y + 14), palette.blue);
  plotLabel(ctx, 'OBSTACLE', Math.min(width - 61, obstacle.x + radius + 6), obstacle.y - 5, palette.obstacle);
  plotLabel(ctx, '2.0 m REACH', Math.max(7, x0 - 1.52 * scale - 53), y0 - 1.28 * scale, palette.ink);
}

function drawJointSpace() {
  const view = drawing(jointCanvas);
  if (!view) return;
  const { ctx, width, height } = view;
  const { limits, gridStep } = model;
  const left = 32;
  const right = width - 19;
  const top = 16;
  const bottom = height - 26;
  const angleX = (right - left) / (limits[0][1] - limits[0][0]);
  const angleY = (bottom - top) / (limits[1][1] - limits[1][0]);
  const toPoint = q => ({ x: left + (q[0] - limits[0][0]) * angleX, y: top + (limits[1][1] - q[1]) * angleY });

  ctx.strokeStyle = '#4b5e64';
  ctx.lineWidth = 0.7;
  ctx.strokeRect(left, top, right - left, bottom - top);
  const origin = toPoint([0, 0]);
  line(ctx, [{ x: left, y: origin.y }, { x: right, y: origin.y }], palette.grid, 0.8);
  line(ctx, [{ x: origin.x, y: top }, { x: origin.x, y: bottom }], palette.grid, 0.8);

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();

  const cellX = gridStep * angleX;
  const cellY = gridStep * angleY;
  ctx.beginPath();
  for (const [index, q] of grid.points.entries()) {
    if (grid.free[index]) continue;
    const { x, y } = toPoint(q);
    ctx.rect(x - cellX / 2, y - cellY / 2, cellX + 0.1, cellY + 0.1);
  }
  ctx.fillStyle = '#704b43';
  ctx.fill();

  ctx.beginPath();
  for (const q of result.visited) {
    const { x, y } = toPoint(q);
    ctx.rect(x - cellX / 2, y - cellY / 2, cellX, cellY);
  }
  ctx.fillStyle = '#3c5b6d';
  ctx.fill();

  if (result.status === 'success') {
    line(ctx, result.waypoints.map(toPoint), palette.route, 1.5);
    const end = toPoint(result.waypoints.at(-1));
    circle(ctx, end.x, end.y, 3.25, palette.background, palette.route, 1.25);
  } else if (result.blocked) {
    line(ctx, [toPoint(scenario.start), toPoint(result.blocked)], palette.obstacle, 1.3, [3, 3]);
  }

  const pose = positionAt(progress);
  const current = toPoint(pose);
  circle(ctx, current.x, current.y, 3.7, palette.blue, palette.background, 1.2);
  ctx.restore();

  ctx.fillStyle = palette.ink;
  ctx.font = '9px ' + mono;
  ctx.textAlign = 'center';
  ctx.fillText('−165°', left, height - 11);
  ctx.fillText('0°', origin.x, height - 11);
  ctx.fillText('165°', right, height - 11);
  ctx.textAlign = 'right';
  ctx.fillText('150°', left - 3, top + 3);
  ctx.fillText('0°', left - 3, origin.y + 3);
  ctx.fillText('−150°', left - 3, bottom + 3);
}

function drawAll() {
  drawWorkspace();
  drawJointSpace();
}

function showPlan() {
  const successful = result.status === 'success';
  const successDetail = result.visited.length
    ? 'A* found a valid route through joint space.'
    : 'The arm can move directly to a valid pose.';
  const descriptions = {
    success: ['Path found', successDetail],
    blocked: [
      result.reason === 'clearance' ? 'Direct path rejected' : 'Direct path collides',
      result.reason === 'clearance' ? 'The planner could not establish positive clearance. Try A* search.' : 'A link intersects the obstacle. Try A* search for a detour.',
    ],
    unreachable: ['Target out of reach', 'No joint pose reaches these coordinates within the arm’s limits.'],
    'goal-blocked': ['Target pose in collision', 'Every allowed arm pose at the target intersects the obstacle.'],
    'no-path': ['No path on this grid', 'The search could not connect a collision-free route at this resolution.'],
    'invalid-start': ['Invalid start pose', 'The start pose is outside the joint limits or in collision.'],
  };
  const [title, detail] = descriptions[result.status];
  get('result').dataset.state = successful ? 'success' : 'error';
  get('result-title').textContent = title;
  get('result-detail').textContent = detail;
  get('result-icon').textContent = successful ? '✓' : '!';
  get('rejected-legend').hidden = !baseline.trace?.length;
  get('length').textContent = successful ? result.metrics.length.toFixed(3) + ' m' : '—';
  get('clearance').textContent = successful ? (result.metrics.clearanceBound * 1000).toFixed(2) + ' mm' : '—';
  get('error').textContent = successful
    ? (result.metrics.error * 1000 < 0.001 ? '< 0.001' : (result.metrics.error * 1000).toFixed(3)) + ' mm'
    : '—';
  get('nodes').textContent = String(result.visited.length);
  play.disabled = !successful;
  scrub.disabled = !successful;
  workspace.setAttribute('aria-label', 'Cartesian workspace. Target ' + target.x.toFixed(3) + ', ' +
    target.y.toFixed(3) + ' meters. ' + title + '.');
  jointCanvas.setAttribute('aria-label', 'Joint-angle map with collision states and ' + result.visited.length +
    ' expanded search nodes. ' + title + '.');
}

function setProgress(value) {
  progress = value;
  scrub.value = Math.round(progress * 1000);
  const percent = Math.round(progress * 100);
  get('progress').textContent = percent + '%';
  scrub.setAttribute('aria-valuetext', percent + ' percent');
  drawAll();
}

function stopPlayback() {
  cancelAnimationFrame(frame);
  frame = 0;
  playing = false;
  get('play-icon').textContent = '▶';
  get('play-label').textContent = 'Replay path';
}

function updatePlan() {
  stopPlayback();
  const options = { start: scenario.start, target, circle: scenario.obstacle, grid };
  baseline = model.plan({ ...options, method: 'direct' });
  result = method === 'direct' ? baseline : model.plan({ ...options, method });
  showPlan();
  setProgress(0);
}

function clearCoordinateError() {
  get('coordinate-error').hidden = true;
  for (const input of targetInputs) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

function setTarget(point, displayValues) {
  clearCoordinateError();
  target = point;
  if (displayValues) {
    targetInputs[0].value = Number(point.x.toFixed(6));
    targetInputs[1].value = Number(point.y.toFixed(6));
  }
  updatePlan();
}

function changeScenario(id) {
  scenario = model.scenarios.find(item => item.id === id);
  grid = model.makeGrid(scenario.obstacle);
  scenarioButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.scenario === id)));
  setTarget(scenario.target ?? model.forward(scenario.destination)[2], true);
}

scenarioButtons.forEach(button => button.addEventListener('click', () => changeScenario(button.dataset.scenario)));
methodButtons.forEach(button => button.addEventListener('click', () => {
  method = button.dataset.method;
  methodButtons.forEach(candidate => candidate.setAttribute('aria-pressed', String(candidate === button)));
  updatePlan();
}));

workspace.addEventListener('click', event => {
  if (!plot) return;
  const rect = workspace.getBoundingClientRect();
  const rounded = value => Number(value.toFixed(4));
  setTarget({
    x: rounded((event.clientX - rect.left - plot.x0) / plot.scale),
    y: rounded((plot.y0 - event.clientY + rect.top) / plot.scale),
  }, true);
});

targetForm.addEventListener('submit', event => {
  event.preventDefault();
  clearCoordinateError();
  const invalid = targetInputs.find(input => !input.validity.valid || !Number.isFinite(input.valueAsNumber));
  if (invalid) {
    const error = get('coordinate-error');
    error.textContent = 'Enter X and Y from −100 to 100 meters.';
    error.hidden = false;
    invalid.setAttribute('aria-invalid', 'true');
    invalid.setAttribute('aria-describedby', 'coordinate-error');
    invalid.focus();
    return;
  }
  setTarget({ x: targetInputs[0].valueAsNumber, y: targetInputs[1].valueAsNumber }, false);
});

targetInputs.forEach(input => input.addEventListener('input', clearCoordinateError));
scrub.addEventListener('input', () => {
  stopPlayback();
  setProgress(Number(scrub.value) / 1000);
});
play.addEventListener('click', () => {
  if (playing) {
    stopPlayback();
    return;
  }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) {
    setProgress(progress === 1 ? 0 : 1);
    return;
  }
  if (progress >= 1) setProgress(0);
  playing = true;
  get('play-icon').textContent = 'Ⅱ';
  get('play-label').textContent = 'Pause path';
  const duration = Math.min(4700, Math.max(1200, 16 * result.samples.length));
  const startProgress = progress;
  let startTime;
  function tick(now) {
    startTime ??= now;
    setProgress(Math.min(1, startProgress + (now - startTime) / duration));
    if (progress >= 1) stopPlayback();
    else frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
});

changeScenario('detour');
const observer = new ResizeObserver(drawAll);
observer.observe(workspace);
observer.observe(jointCanvas);
