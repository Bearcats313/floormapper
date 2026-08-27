# Floorplan Builder

An installable PWA for capturing an accurate floorplan with a $150
distance-only laser, one perpendicular reading at a time — and exporting a
Home Assistant-ready SVG with zero hand editing.

Full specs: [`docs/floorplan-builder-prd.md`](docs/floorplan-builder-prd.md)
(product requirements) and
[`docs/floorplan-builder-trd.md`](docs/floorplan-builder-trd.md) (technical
requirements — read this one first if you're touching `src/core`).

## The model, in one paragraph

A **station** is a spot you stand; station 1 defines the origin. A **shot**
is a perpendicular laser reading tagged with one of four compass
directions. Observations are the source of truth — wall positions, room
polygons, and areas are all *derived* from the observation log by a pure
function (`solve()`) on every change. Edit any prior shot and everything
downstream re-solves automatically.

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm run build       # production build + service worker
npm test            # vitest — unit tests for core/, store/, persist/
npm run e2e          # playwright — SVG export opens cleanly in a browser
npm run lint
```

No backend, no accounts, no network calls at runtime. Works fully offline
after first load.

## Layout

```
src/
  core/        pure, unit-tested geometry/solver — no DOM, no React, no I/O
    units.ts        imperial/metric length parsing (§3.1 of the TRD)
    model.ts         types + Zod schemas for the project file
    geometry.ts       points, lines, circle fit, free-angle wall solve
    associate.ts      capture-time shot-to-wall association (§5.4)
    solve/            solve(floor) -> SolvedFloor (§5)
    export/           SVG + JSON export (§7)
    migrate.ts         schemaVersion upgrades
  store/        Zustand + immer observation log, undo/redo
  persist/      IndexedDB autosave, .fplan import/export
  ui/
    capture/     phone flow — direction pad, keypad, redundancy interrupts
    plan/         shared SVG plan view (capture preview + editor)
    editor/       desktop cleanup — shot list, room naming, export
    shared/       wake lock, PNG rasterization
```

## Status against the TRD milestones

- **M1** (capture + golden fixture, SVG export, IndexedDB) — done.
- **M2** (redundancy interrupts, along-shots for extent, free-angle walls,
  openings, measured thickness) — core solver support is in; the capture
  UI surfaces redundancy errors and the interior-wall prompt, but
  along-shot capture and free-wall capture don't have dedicated phone-flow
  screens yet.
- **M3** (desktop editor, multi-floor, PNG/JSON/.fplan) — floor switching,
  shot list, room naming/HA IDs, and the full export set are in. Endpoint
  dragging for provisional walls and a floor-stacking underlay are not yet
  built.
- **M4** (curved stair, BLE) — the three-station circle fit is implemented
  and tested in `core/solve/curves.ts`; there's no capture UI for it yet,
  and Web Bluetooth input is unimplemented (per the TRD, that needs a
  discovery session against real hardware before writing code against it).

## Testing

`core/` has unit test coverage for every item in TRD §10, including the
golden fixture (a 40'×30' rectangle with one partition, solved exactly)
and a Playwright test that opens the exported SVG directly in a browser.
