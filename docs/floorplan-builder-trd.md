# Floorplan Builder — Technical Requirements Document

**Version:** 1.0
**Date:** August 26, 2026
**Companion doc:** `floorplan-builder-prd.md` v2
**Audience:** the implementing developer (Brian, working with Claude Code)
**Target platform:** installable PWA, one codebase for phone capture and desktop cleanup

---

## 1. Scope and Governing Principle

The single architectural decision that everything else follows from: **observations are the source of truth, geometry is derived.** The app stores an ordered log of laser readings and station placements. Wall positions, room polygons, and areas are computed from that log by a pure function on every change.

This gives three things for free. Editing any prior reading re-solves everything downstream with no special-case code. The project file stays small and human-readable. Replacing the sequential solver with least-squares adjustment later is a swap of one module, not a rewrite.

The rule that enforces it: `core/` contains no DOM references, no React, no async, and no I/O. It takes a project object and returns a solved geometry object. Everything in `core/` is unit-testable in Node.

## 2. Stack

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript, strict mode | Geometry code with implicit `any` will produce silent wrong answers |
| Build | Vite | PWA plugin, fast, no config fight |
| UI | React 18 | Familiar, and the plan view is naturally declarative |
| State | Zustand with immer middleware | The store holds the observation log; derived geometry is a selector |
| Schema validation | Zod | Project files come off disk and from other devices, validate at the boundary |
| Plan rendering | SVG in React, not canvas | Plans have tens of elements, not thousands. Free hit-testing, and export is the same code path as display |
| Polygon boolean ops | `polygon-clipping` | Room detection subtracts wall bodies from the floor outline |
| Persistence | IndexedDB via `idb` | Works on Chrome Android, where the File System Access API does not |
| Handoff | Explicit export/import of a `.fplan` file | Blob download plus `<input type="file">`. Works on every target |
| Offline | Workbox via `vite-plugin-pwa` | Capture happens in a basement with no signal |
| Unit tests | Vitest | Same toolchain as Vite |
| E2E | Playwright | Capture flow regressions are the expensive kind |

Browser targets: Chrome Android 120+ and Chrome or Edge desktop 120+. Safari on iOS is best-effort and loses Web Bluetooth entirely; do not spend time on it.

No backend. No accounts. No network calls at runtime.

## 3. Units and Coordinates

**Canonical internal unit is the millimeter, stored as a JavaScript double.** Do not store integers, and do not store feet. A house is roughly 2×10⁴ mm and a double carries about 15 significant digits, so precision is never the constraint. Every length in the data model, every function signature in `core/`, and every number in the project file is millimeters.

Imperial is a display and input concern only, handled entirely by `core/units`.

**Coordinate system:** right-handed Cartesian, +X east, +Y north, origin at station 1. Angles in radians, counterclockwise from +X. SVG export negates Y at generation time rather than applying a transform, so exported files stay readable.

### 3.1 Length Parser

`parseLength(input: string, mode: 'imperial' | 'metric'): number | ParseError`

Must accept every row in this table. These are the unit tests; write them first.

| Input | Millimeters | Note |
|---|---|---|
| `41' 2"` | 12547.6 | Canonical imperial |
| `41'2"` | 12547.6 | No space |
| `41'2` | 12547.6 | Trailing inch mark optional |
| `41 2` | 12547.6 | Space-separated, imperial mode only |
| `41-2` | 12547.6 | Hyphen form used on tapes |
| `41' 2 1/2"` | 12560.3 | Mixed fraction |
| `41' 2-1/2"` | 12560.3 | Hyphenated fraction |
| `41.17'` | 12548.6 | Decimal feet |
| `494"` | 12547.6 | Inches only |
| `494in` | 12547.6 | Unit suffix |
| `12547.6mm` | 12547.6 | Explicit metric in imperial mode |
| `12.5476m` | 12547.6 | Meters |
| `41` | 12496.8 (imperial mode, feet) / 41 (metric mode, mm) | Bare number follows mode |
| `41'' 2` | error | Ambiguous |
| `-5'` | error | Negative lengths rejected |
| `0` | error | Zero-length readings rejected |
| `41' 14"` | 13005.4 with warning | Inches over 11 is legal arithmetic but usually a typo |

`formatLength(mm, mode, precision)` renders back. Imperial default precision is the nearest 1/8 inch for display and 1/16 for the JSON export.

## 4. Data Model

```ts
type Mm = number;
type Id = string;              // nanoid, 12 chars
type Direction = 'E' | 'W' | 'N' | 'S';
interface Point { x: Mm; y: Mm; }

interface Project {
  schemaVersion: 1;
  id: Id;
  name: string;
  units: 'imperial' | 'metric';
  defaultWallThickness: Mm;    // default 114.3 (4.5", 2x4 + drywall both sides)
  createdAt: string;           // ISO 8601
  updatedAt: string;
  floors: Floor[];
}

interface Floor {
  id: Id;
  name: string;
  level: number;               // 0 = ground, -1 = basement
  alignmentRef?: Point;        // shared point used to stack floors
  referenceOffset: Mm;         // device reference-point correction, default 0
  stations: Station[];
  observations: Observation[]; // ORDERED. Source of truth.
  overrides: Override[];       // user corrections applied after solve
  rooms: RoomMeta[];           // names and HA area IDs, matched to solved regions
  openings: Opening[];
  curves: CurvedFeature[];
}
```

### 4.1 Stations

```ts
interface Station {
  id: Id;
  label: string;               // "S1", or user text
  fix: StationFix;
  photoDataUrl?: string;       // P1
}

type StationFix =
  | { kind: 'origin' }                                    // defines (0,0)
  | { kind: 'twoWalls'; obsXId: Id; obsYId: Id }          // normal case
  | { kind: 'manual'; position: Point };                  // escape hatch
```

A station's position is never stored. It is derived. `obsXId` must reference a perpendicular shot facing E or W, `obsYId` one facing N or S. Violating that is a validation error, not a runtime surprise.

### 4.2 Observations

```ts
type Observation = PerpShot | AlongShot | SpanShot | CurveShot | FreeWallShot;

interface PerpShot {
  id: Id;
  kind: 'perp';
  stationId: Id;
  direction: Direction;
  distance: Mm;                // as read off the device
  sweptMin: boolean;           // was minimum-tracking mode used
  targetWallId: Id | null;     // resolved at capture, null means "create new"
  intent: 'exterior' | 'interior' | 'verify';
  takenAt: string;
  note?: string;
}

interface AlongShot {          // measures how far a wall runs
  id: Id;
  kind: 'along';
  stationId: Id;
  direction: Direction;
  distance: Mm;
  wallId: Id;                  // the wall whose extent this bounds
  end: 'positive' | 'negative';
  takenAt: string;
}

interface SpanShot {           // diagonal or verification measurement
  id: Id;
  kind: 'span';
  fromStationId: Id;
  toTarget: { kind: 'corner'; wallAId: Id; wallBId: Id } | { kind: 'station'; stationId: Id };
  distance: Mm;
  takenAt: string;
}

interface CurveShot {          // swept-minimum reading at a curved feature
  id: Id;
  kind: 'curve';
  stationId: Id;
  curveId: Id;
  distance: Mm;                // station to nearest point on the curve
  takenAt: string;
}

interface FreeWallShot {       // perpendicular distance to a non-orthogonal wall
  id: Id;
  kind: 'freeWall';
  stationId: Id;
  wallId: Id;
  distance: Mm;
  side: 'left' | 'right';      // which side of the wall the station is on
  takenAt: string;
}
```

### 4.3 Solved Output

Produced by the solver, never persisted as truth, cached for rendering.

```ts
interface SolvedFloor {
  stations: Map<Id, Point>;
  walls: SolvedWall[];
  rooms: SolvedRoom[];
  curves: SolvedCurve[];
  residuals: Residual[];
  problems: Problem[];         // cycles, unresolvable stations, bad fits
  bounds: { min: Point; max: Point };
}

interface SolvedWall {
  id: Id;
  axis: 'NS' | 'EW' | 'free';
  offset: Mm;                  // x for NS, y for EW — measured interior face
  measuredSide: 'positive' | 'negative' | 'both';
  thickness: Mm;
  thicknessMeasured: boolean;
  extentStart: Mm;             // along the perpendicular axis
  extentEnd: Mm;
  provisional: { start: boolean; end: boolean };
  a?: Point; b?: Point;        // free walls only
  body: Point[];               // the wall rectangle, for boolean ops
  sourceObsIds: Id[];
  isExterior: boolean;
}

interface SolvedRoom {
  regionKey: string;           // stable across re-solves, see 5.7
  polygon: Point[];
  areaMm2: number;
  centroid: Point;
  name?: string;               // from RoomMeta
  haAreaId?: string;
}

interface Residual {
  wallId: Id;
  estimates: { obsId: Id; value: Mm }[];
  spreadMm: Mm;
  severity: 'ok' | 'warn' | 'error';   // <12.7mm ok, <25.4 warn, else error
}
```

## 5. The Solver

`solve(floor: Floor): SolvedFloor` — pure, synchronous, deterministic, no I/O.

### 5.1 Dependency Ordering

Stations depend on wall offsets; wall offsets depend on station positions. Build a directed graph with a node per station and per wall.

- Station with `fix.kind === 'origin'` has no dependencies.
- Station with `twoWalls` depends on the two walls its referenced shots target.
- A wall depends on the stations of every shot that targets it.

Topologically sort. If a cycle exists, emit a `Problem` naming the participating stations and walls and stop; do not attempt partial geometry. In practice cycles cannot occur through normal capture, because you can only fix a station off walls that already exist, but a user editing a shot's target can create one.

### 5.2 Station Position

For a `twoWalls` fix with observations `obsX` at NS wall of offset `Xw` and `obsY` at EW wall of offset `Yw`:

```
station.x = obsX.direction === 'E' ? Xw - d : Xw + d
station.y = obsY.direction === 'N' ? Yw - d : Yw + d
```

where `d = obs.distance + floor.referenceOffset`.

### 5.3 Wall Offset

For a perpendicular shot from station `(sx, sy)`:

```
E: offset = sx + d, axis NS, measuredSide 'negative'  (station is on the -x side)
W: offset = sx - d, axis NS, measuredSide 'positive'
N: offset = sy + d, axis EW, measuredSide 'negative'
S: offset = sy - d, axis EW, measuredSide 'positive'
```

`measuredSide` records which face was hit, which is what makes thickness derivable rather than assumed.

### 5.4 Shot-to-Wall Association

Association happens at capture time and is then frozen into `targetWallId`, so re-solving is deterministic. The capture-time rule:

1. Compute the candidate offset.
2. Find existing walls on the same axis whose offset is within `ASSOC_TOLERANCE` (default 50mm, user-adjustable).
3. Zero matches: create a new wall, set `targetWallId` to it.
4. One match: associate silently, and record the shot as `intent: 'verify'` if the user has already shot this wall from another station.
5. Two or more matches: prompt. Never guess.

Also prompt when a shot in a direction that already has a reading from this station comes back shorter than the existing one. That is the interior-wall case, and it is the single most common capture action after the first four shots. Default the prompt to "interior wall."

### 5.5 Redundancy

When a wall carries more than one offset estimate from independent stations, compute the spread. Below 12.7mm (½ inch) is fine. Between 12.7 and 25.4mm warn. Above 25.4mm flag as an error and surface it in the capture UI immediately, not at export time.

Value used for geometry is the arithmetic mean unless the user pins one estimate. Store every estimate; never discard a reading.

### 5.6 Wall Extent

A perpendicular shot proves the wall exists at the hit point. For an E shot from `(sx, sy)` at a NS wall of offset `X`, the hit point is `(X, sy)`.

Extend from the hit point in both directions along the wall's axis until reaching the first perpendicular wall that crosses this wall's line. If no crossing wall is found in a direction, extend to the floor's bounding box on that side and set `provisional` true for that end.

`AlongShot` observations override this: they set the extent directly and clear the provisional flag.

Provisional ends render as a dashed stub in the plan view and appear in a "needs review" list on the desktop editor. This is the model's known weak point and the UI should treat it as a first-class state, not an edge case.

### 5.7 Room Detection

1. Build the floor outline polygon from the exterior walls' outer faces.
2. Build a wall body rectangle for every wall: the offset face, offset by thickness away from `measuredSide`, spanning the wall's extent.
3. Subtract the union of wall bodies from the floor outline using `polygon-clipping`.
4. Each resulting face with area above `MIN_ROOM_AREA` (default 1.0 m²) is a room. Smaller faces are discarded as slivers from imperfect wall junctions.
5. Openings do **not** cut wall bodies for this purpose. A doorway must not merge two rooms.

**Region key stability.** Room names and HA area IDs are user-assigned and must survive a re-solve. On each solve, match new regions to previous ones by centroid distance, nearest first, with a cap of 1000mm. Unmatched new regions get a fresh key. Unmatched old keys are retained in `RoomMeta` as orphans so a name is never silently lost when a user is mid-edit.

### 5.8 Curved Feature Solve

The foyer staircase is a circle solved from three swept-minimum readings. Each reading gives the distance from a station outside the circle to the nearest point on it:

```
|C - Pi| = di + r
```

Three unknowns: `Cx`, `Cy`, `r`. Squaring:

```
|C|² - 2 C·Pi + |Pi|² = di² + 2 di r + r²
```

Subtracting the equation for `P2` from the one for `P1` cancels `|C|²` and `r²`:

```
2 C·(P2 - P1) + (|P1|² - |P2|²) - (d1² - d2²) = 2 r (d1 - d2)
```

Doing the same for the pair `(P1, P3)` gives a second linear equation. Two linear equations in three unknowns express `Cx` and `Cy` as affine functions of `r`. Substitute into any one of the original quadratics to get a quadratic in `r`. Solve.

Handling of the roots:
- No real root, or both roots negative: emit a fit failure with the residuals. Do not draw anything.
- One positive root: accept.
- Two positive roots: both are geometrically valid. Prompt for a fourth reading and pick the root with the lower residual. If the user declines, present both and let them choose.

Preconditions to validate before solving: the three stations must be non-collinear (cross product magnitude above a tolerance), and every station must end up outside the solved circle.

The inner radius and angular span of the stair are typed by hand on the desktop and rendered as an annular sector. Do not attempt to measure them with the laser.

### 5.9 Free-Angle Wall Solve

A non-orthogonal wall is a line `x cos θ + y sin θ = p`. Two perpendicular distances from two known stations on the same side give:

```
P1·n - p = ±d1
P2·n - p = ±d2      where n = (cos θ, sin θ), sign from FreeWallShot.side
```

Subtracting eliminates `p`:

```
(P1 - P2)·n = ±d1 ∓ d2
```

Write `V = P1 - P2`. Then `|V| cos(θ - φ) = k` where `φ = atan2(Vy, Vx)` and `k` is the right-hand side. This yields two solutions for `θ` symmetric about `φ`. Both are geometrically valid lines. Disambiguate by asking which side of the wall the rest of the house lies on, or by a third reading. Never pick silently.

### 5.10 Performance Budget

`solve()` runs on every observation edit and every keystroke in a length field. Budget is **50ms for 200 observations** on a mid-range Android phone. At this scale that is comfortable with naive algorithms. Do not add memoization until a benchmark shows it is needed; do add the benchmark.

## 6. Module Layout

```
src/
  core/                    # pure, no DOM, no React, no async
    units.ts               # parseLength, formatLength
    geometry.ts            # points, lines, intersections, circle fit, line-from-two-distances
    model.ts               # types + Zod schemas
    solve/
      index.ts             # solve(floor): SolvedFloor
      order.ts             # dependency graph and topo sort
      stations.ts
      walls.ts
      extent.ts
      regions.ts
      curves.ts
    export/
      svg.ts
      png.ts               # takes an SVG string, needs a canvas — see note
      json.ts
    migrate.ts             # schemaVersion upgrades
  store/
    project.ts             # Zustand store, observation log
    selectors.ts           # solved geometry as a derived selector
  persist/
    db.ts                  # IndexedDB
    file.ts                # .fplan import/export
  ui/
    capture/               # phone flow
    plan/                  # shared SVG plan view
    editor/                # desktop cleanup
    shared/
  device/
    ble.ts                 # Phase 4
```

`export/png.ts` is the one place a `core`-adjacent module touches the DOM, since rasterizing needs a canvas. Keep it out of `core/` for that reason; it belongs beside the other exporters but takes the SVG string as input so the SVG generator stays pure.

## 7. Export Specifications

### 7.1 SVG

Requirements, all testable:

- `viewBox` in millimeters, one SVG user unit equals one millimeter, with 500mm padding on each side.
- Y negated at generation. No `transform` attribute on the root group.
- Four top-level groups in this order: `<g id="rooms">`, `<g id="walls">`, `<g id="openings">`, `<g id="dimensions">`.
- Every room is a single `<path>` whose `id` is its Home Assistant area ID, sanitized to `[a-z0-9_]+`. Sanitization: lowercase, spaces and hyphens to underscore, strip everything else, prefix with `room_` if the result starts with a digit. Collisions get a numeric suffix.
- Every room path carries an explicit `fill` (default `#ffffff`) and `fill-opacity`, because `custom:floorplan-card` hover and state binding require a fillable element.
- Room paths also carry `data-area-sqft` and `data-area-m2` attributes.
- Walls render as filled paths of the wall body, not stroked lines, so thickness is real geometry.
- The `dimensions` group is present but empty unless dimension export is enabled, so consumers can hide it by ID.
- No `<style>` block and no CSS classes that matter. Home Assistant users restyle by ID.
- Output must validate as XML and open in a browser with no console errors. Add a Playwright test that loads the exported file directly.

### 7.2 PNG

Render the SVG to a canvas at a selectable DPI (default 150, options 72/150/300). White background by default, transparent optional. Filename `{project}-{floor}-{dpi}dpi.png`.

### 7.3 JSON

A flattened, consumer-facing document distinct from the project file. Every length appears twice: as millimeters and as a formatted string in the project's display units. Include stations, walls with both faces and centerline, rooms with polygon and area, openings, curves, and the full residual list. Consumers should be able to answer "how wide is the kitchen" without running the solver.

### 7.4 Project File

`.fplan`, JSON, UTF-8, pretty-printed with two-space indent so it diffs usefully in git. Contains `schemaVersion`, the full project, and no cached solved geometry. Cached geometry belongs in IndexedDB, not in the portable file.

`migrate.ts` handles version upgrades. Refuse to open a file with a `schemaVersion` above the app's own and say so clearly.

## 8. Capture UI Requirements

The constraint that shapes this screen: **the user has a laser in one hand.** Every P0 capture action must be reachable one-handed with a thumb.

- Minimum touch target 48×48 CSS pixels for anything in the capture flow.
- The direction selector is a four-way control fixed in the lower half of the screen. Do not use a compass; magnetic heading indoors near wiring and steel studs is unreliable to several degrees and will produce confidently wrong geometry.
- The numeric entry pad is app-provided, not the OS keyboard, and includes `'`, `"`, `/`, and a fraction shortcut row.
- Acquire a `navigator.wakeLock` on entering capture and release on exit.
- The plan preview occupies the top of the screen and auto-fits after every shot.
- After a shot, the next-action affordance is a single primary button. The most common sequence is four shots in four directions from one station, then a station move.
- Every shot entry shows a persistent reminder to use minimum-tracking mode until the user dismisses it for the session.
- Redundancy errors above 25.4mm interrupt immediately with the two conflicting values and the option to re-shoot, because the user is still standing in the right place to fix it.
- Undo is always visible.

## 9. Non-Functional Requirements

| Requirement | Target |
|---|---|
| Solve latency | under 50ms for 200 observations, mid-range Android |
| First contentful paint, warm cache | under 1s |
| Offline | Full function with no network after first load |
| Project file size | under 200KB for a 3-floor house excluding photos |
| Data loss | Every observation persisted to IndexedDB within 500ms of entry |
| Accessibility | Capture flow operable with one hand; contrast ratio 4.5:1 minimum |

## 10. Testing Requirements

**Unit tests are mandatory for everything in `core/`.** This is geometry code where a sign error produces a plausible-looking wrong answer, which is the worst kind of bug.

Required test suites:

1. **Length parser** — every row of the table in §3.1, plus property tests asserting `parseLength(formatLength(x)) ≈ x` within 1/32 inch.
2. **Station positioning** — all four direction combinations, plus rejection of two same-axis shots.
3. **Wall offset** — all four directions, correct `measuredSide` for each.
4. **Dependency ordering** — a valid chain of five stations, and a deliberately constructed cycle that must be detected.
5. **Circle fit** — synthesize a circle, compute exact distances from three stations, assert recovery of center and radius to within 0.1mm. Then test collinear stations, the two-positive-root case, and the no-solution case.
6. **Free-wall solve** — same approach, plus explicit assertion that the ambiguous case returns both solutions rather than picking one.
7. **Region detection** — the golden fixture below.
8. **Region key stability** — solve, rename a room, edit an unrelated shot, re-solve, assert the name is still on the same room.
9. **SVG export** — assert well-formed XML, assert every room ID matches `^[a-z0-9_]+$`, assert IDs are unique.

### Golden Fixture

Build this as a test fixture and assert exact output. It is also the fastest manual smoke test.

A 40'0" × 30'0" rectangle with one north-south partition 18'0" from the west wall.

- Station 1 at origin. Shots: W 5'0", E 35'0", S 10'0", N 20'0".
- Second E shot from station 1: 13'0", flagged interior.
- Expected: exterior walls at x = -1524.0 and x = 10668.0, y = -3048.0 and y = 6096.0; partition at x = 3962.4.
- Expected rooms: two, of areas 18'×30' and 21'6"×30' given a 4.5" partition thickness. Assert the areas sum to the interior area minus the partition body.

## 11. Milestones

Each milestone ends with a working, installable build. No milestone is "done" until its tests pass.

**M1 — Capture and export the golden fixture.** Units parser, model, station and wall solve, dependency ordering, region detection, SVG export, IndexedDB persistence, the phone capture screen. Done when you can stand in the foyer, capture the main floor, and open the SVG in a browser.

**M2 — Accuracy layer.** Redundancy checks and the interrupt UI, `AlongShot` for wall extent, provisional-end handling, free-angle walls, openings, measured wall thickness.

**M3 — Desktop editor and multi-floor.** Shot list beside plan, click-to-edit, endpoint dragging for provisional walls, room merge and split, HA area ID assignment, floor stacking with a ghosted underlay, PNG and JSON export, `.fplan` import/export.

**M4 — Curved stair and BLE.** Three-station circle fit, annular sector rendering, Web Bluetooth laser input.

Note on M4 BLE: the Leica DISTO exposes a GATT service for distance readings, and the Bosch GLM 50 C exposes its own. **Verify the service and characteristic UUIDs against the actual device with a BLE scanner before writing any code against them.** Published UUIDs for these devices vary by firmware revision and secondhand sources are unreliable. Budget a discovery session, not a lookup.

## 12. Known Risks

**Wall extent is the weak point of the whole model.** A perpendicular shot fixes position but not extent. Auto-trimming handles most partitions because they terminate at other walls, but half-walls, peninsulas, and pass-throughs will need manual correction. If M2's `AlongShot` flow proves awkward in practice, the fallback is tap-to-set-endpoints on the phone during capture, which costs UI complexity but no additional readings.

**Aim error dominates the error budget.** At 40 feet, 3° off perpendicular reads 0.66 inches long and 5° reads 1.8 inches long, against an instrument accuracy of about 1/16 inch. Minimum-tracking mode eliminates this, which is why the reminder is a requirement rather than a nicety, and why redundancy checking exists.

**Two-root ambiguity appears in both the circle fit and the free-wall solve.** In both cases the correct behavior is to present both solutions. Any implementation that picks silently will eventually produce a mirrored floorplan that looks fine until someone measures it.

**Room detection depends on clean wall junctions.** Real measurements produce walls that miss each other by fractions of an inch, which leaves sliver faces after the boolean subtraction. The `MIN_ROOM_AREA` threshold handles this, but if slivers persist, snap wall endpoints to intersections within a tolerance before running the boolean step.
