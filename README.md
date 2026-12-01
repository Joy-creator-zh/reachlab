# ReachLab

ReachLab is an interactive motion-planning simulator for a two-joint robot arm. It compares direct joint interpolation and A* on the same start pose and Cartesian target. The workspace shows what the arm does, while the joint-space map shows where the planner can and cannot move.

![ReachLab showing a planned detour around a circular obstacle](docs/reachlab-preview.png)

[Open the live demo](https://joy-creator-zh.github.io/reachlab/)

## Try the demo

Open `index.html` directly in a modern browser. There is no build step, server, account, or runtime dependency. The same directory can be served from GitHub Pages.

1. Start with **Obstacle detour**. Select **Direct** to see the first blocked motion and the corresponding arm pose.
2. Switch to **A* search** to see the detour, the expanded grid nodes, and the clearance lower bound. Replay or scrub the path to inspect a configuration.
3. Try **Clear path** and **Out of reach**. Click anywhere in the workspace or use **Target X**, **Target Y**, and **Set target** to test another point. Every action is available through the form and standard keyboard controls.

## Planning model

- **Kinematics.** The planar arm has 1.15 m and 0.85 m links. Analytic inverse kinematics finds both elbow branches, then checks the limits of ±165° and ±150°. The forward model maps each joint pair back to its base, elbow, and tip.
- **Collision geometry.** Each link is a 45 mm-radius capsule. The closest point on each segment determines its signed clearance from the circular obstacle.
- **Search.** A* uses a 5° joint-space grid, eight-neighbor edges, Euclidean joint-angle costs, and the minimum Euclidean distance to an available IK goal as its heuristic. Checked connectors preserve the exact start and endpoint. A clear straight move to the nearest branch short-circuits the search.
- **Clearance.** Linear joint moves are checked at samples no more than 0.75° apart per joint. For a move from one sample to the next, the maximum displacement of any link point to its nearest sample is bounded by half the sum of each link length times its absolute angular change in world space, in radians. Subtracting this bound from the smallest sampled clearance provides a conservative lower bound. Edges without positive bound are excluded.
- **Metrics.** Endpoint error is Cartesian forward-kinematics error. Tip path length sums the sampled workspace polyline. The displayed clearance is the continuous lower bound across the path.

The obstacle-detour preset expands 323 nodes and yields a 3.456 m tip path with a 3.04 mm continuous clearance lower bound. The search minimizes cost over its sampled joint grid and checked connectors. A coarse grid or conservative edge check can reject a physically feasible path. Playback is a normalized visualization of path geometry. The simulation models rigid geometry, rather than dynamics or real robot control.

## Verify the planner

Run the built-in Node.js tests with Node.js 20 or later. No npm install is needed.

```sh
node --test tests/planner.test.cjs
```

The suite covers forward and inverse kinematics, joint limits, direct collision, deterministic A* replay, dense verification of the clearance bound, and distinct unreachable, blocked, invalid-start, and stationary cases.

If Playwright and Chromium are already available, run `node tests/browser-smoke.cjs` to check desktop and mobile interactions. `REACHLAB_PLAYWRIGHT_PATH` and `REACHLAB_CHROME` can point to an existing package and browser executable. Set `REACHLAB_SCREENSHOT=docs/reachlab-preview.png` to regenerate the preview.

- `planner.js` contains the geometry, inverse kinematics, path checks, and search.
- `app.js` renders both plots and connects the inputs, metrics, and replay.
- `index.html` and `style.css` define the static interface.
