// solve(floor): SolvedFloor — pure, synchronous, deterministic, no I/O.
// See docs/floorplan-builder-trd.md §5.

import type {
  AlongShot,
  CurveShot,
  Floor,
  FreeWallShot,
  Id,
  Mm,
  PerpShot,
  Point,
  Problem,
  Residual,
  SolvedCurve,
  SolvedFloor,
  SolvedWall,
} from '../model';
import { DEFAULT_WALL_THICKNESS } from '../model';
import { boundingBox, solveFreeWallFromTwoStations } from '../geometry';
import { solveCurve } from './curves';
import {
  type AxisWallForExtent,
  type ExtentOverride,
  solveExtents,
} from './extent';
import { buildDependencyGraph, parseNode, topoSort } from './order';
import { detectRegions, floorOutline, matchRegions } from './regions';
import { correctedDistance, solveStationPosition, type WallOffsetLookup } from './stations';
import {
  axisWallBody,
  type OffsetEstimate,
  perpShotOffset,
  solveAxisWallOffset,
  type WallAxis,
} from './walls';

// NOTE: the TRD's headline signature is `solve(floor: Floor): SolvedFloor`
// — defaultWallThickness doesn't exist because the default is
// declared per-Project (§4), not per-Floor. We thread it through as an
// optional second argument rather than denormalizing it onto every Floor;
// solve() stays pure and synchronous either way.
export function solve(floor: Floor, defaultWallThickness: Mm = DEFAULT_WALL_THICKNESS): SolvedFloor {
  const graph = buildDependencyGraph(floor);
  const topo = topoSort(graph);

  if (topo.cycle) {
    const stationIds = topo.cycle
      .filter((n) => parseNode(n).type === 'station')
      .map((n) => parseNode(n).id);
    const wallIds = topo.cycle
      .filter((n) => parseNode(n).type === 'wall')
      .map((n) => parseNode(n).id);
    return {
      stations: new Map(),
      walls: [],
      rooms: [],
      curves: [],
      residuals: [],
      problems: [
        {
          kind: 'cycle',
          message:
            'Dependency cycle detected between stations and walls; geometry not solved.',
          stationIds,
          wallIds,
        },
      ],
      bounds: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } },
    };
  }

  const problems: Problem[] = [];
  const stationPositions = new Map<Id, Point>();
  const wallOffsets = new Map<Id, { axis: WallAxis | 'free'; offset: number }>();
  const wallOffsetLookup: WallOffsetLookup = { get: (id) => wallOffsets.get(id) };
  const axisWallResults = new Map<Id, ReturnType<typeof solveAxisWallOffset>>();
  const freeWallLines = new Map<Id, ReturnType<typeof solveFreeWallFromTwoStations>>();
  const overridesByWall = new Map(floor.overrides.map((o) => [o.wallId, o]));

  for (const node of topo.order) {
    const parsed = parseNode(node);

    if (parsed.type === 'station') {
      const station = floor.stations.find((s) => s.id === parsed.id);
      if (!station) continue;
      const result = solveStationPosition(station, floor, wallOffsetLookup);
      if (result.position) stationPositions.set(station.id, result.position);
      else if (result.problem) problems.push(result.problem);
      continue;
    }

    const wallId = parsed.id;
    const perpObs = floor.observations.filter(
      (o): o is PerpShot => o.kind === 'perp' && o.targetWallId === wallId,
    );
    const freeObs = floor.observations.filter(
      (o): o is FreeWallShot => o.kind === 'freeWall' && o.wallId === wallId,
    );

    if (perpObs.length > 0) {
      const estimates: OffsetEstimate[] = [];
      let axis: WallAxis | undefined;
      for (const obs of perpObs) {
        const pos = stationPositions.get(obs.stationId);
        if (!pos) continue;
        const d = correctedDistance(obs.distance, floor.referenceOffset);
        const r = perpShotOffset(obs.direction, pos, d);
        axis = r.axis;
        estimates.push({ obsId: obs.id, value: r.offset, side: r.side });
      }
      if (axis && estimates.length) {
        const override = overridesByWall.get(wallId);
        const solved = solveAxisWallOffset(wallId, axis, estimates, defaultWallThickness, {
          pinnedObsId: override?.pinnedObsId,
          thicknessOverride: override?.thicknessMm,
        });
        axisWallResults.set(wallId, solved);
        wallOffsets.set(wallId, { axis: solved.axis, offset: solved.offset });
      }
    } else if (freeObs.length >= 2) {
      const [a, b] = freeObs;
      const posA = stationPositions.get(a.stationId);
      const posB = stationPositions.get(b.stationId);
      if (posA && posB) {
        const signA = a.side === 'left' ? 1 : -1;
        const signB = b.side === 'left' ? 1 : -1;
        const dA = correctedDistance(a.distance, floor.referenceOffset) * signA;
        const dB = correctedDistance(b.distance, floor.referenceOffset) * signB;
        const lines = solveFreeWallFromTwoStations(posA, dA, posB, dB);
        if (lines.length === 0) {
          problems.push({
            kind: 'badFit',
            message: 'Free wall: readings from two stations are inconsistent — no line fits both.',
            wallIds: [wallId],
            obsIds: [a.id, b.id],
          });
        } else {
          freeWallLines.set(wallId, lines);
          wallOffsets.set(wallId, { axis: 'free', offset: lines[0].p });
          if (lines.length > 1) {
            problems.push({
              kind: 'ambiguousAssociation',
              message:
                'Free wall: two symmetric lines fit these readings. Which side of the wall is the rest of the house on?',
              wallIds: [wallId],
              obsIds: [a.id, b.id],
            });
          }
        }
      }
    }
  }

  // ---- Extent solve (axis walls only; free walls handled separately below) ----
  const axisWallsForExtent: AxisWallForExtent[] = [];
  for (const [wallId, solved] of axisWallResults) {
    const hitPoints: number[] = [];
    for (const obs of floor.observations) {
      if (obs.kind === 'perp' && obs.targetWallId === wallId) {
        const pos = stationPositions.get(obs.stationId);
        if (pos) hitPoints.push(solved.axis === 'NS' ? pos.y : pos.x);
      }
    }
    if (hitPoints.length) {
      axisWallsForExtent.push({ id: wallId, axis: solved.axis, offset: solved.offset, hitPoints });
    }
  }

  const extentOverrides = new Map<Id, ExtentOverride>();
  for (const obs of floor.observations) {
    if (obs.kind !== 'along') continue;
    const along = obs as AlongShot;
    const wallInfo = axisWallResults.get(along.wallId);
    const pos = stationPositions.get(along.stationId);
    if (!wallInfo || !pos) continue;
    const d = correctedDistance(along.distance, floor.referenceOffset);
    const coord =
      wallInfo.axis === 'NS'
        ? along.direction === 'N'
          ? pos.y + d
          : pos.y - d
        : along.direction === 'E'
          ? pos.x + d
          : pos.x - d;
    const existing = extentOverrides.get(along.wallId) ?? {};
    if (along.end === 'positive') existing.end = coord;
    else existing.start = coord;
    extentOverrides.set(along.wallId, existing);
  }

  const extents = solveExtents(axisWallsForExtent, extentOverrides);

  // ---- Assemble SolvedWall list ----
  const walls: SolvedWall[] = [];
  const residuals: Residual[] = [];

  for (const [wallId, solved] of axisWallResults) {
    const ext = extents.get(wallId);
    const extentStart = ext?.extentStart ?? 0;
    const extentEnd = ext?.extentEnd ?? 0;
    const body = axisWallBody(
      solved.axis,
      solved.offset,
      solved.measuredSide,
      solved.thickness,
      extentStart,
      extentEnd,
    );
    walls.push({
      id: wallId,
      axis: solved.axis,
      offset: solved.offset,
      measuredSide: solved.measuredSide,
      thickness: solved.thickness,
      thicknessMeasured: solved.thicknessMeasured,
      extentStart,
      extentEnd,
      provisional: { start: ext?.provisionalStart ?? true, end: ext?.provisionalEnd ?? true },
      body,
      sourceObsIds: solved.residual.estimates.map((e) => e.obsId),
      isExterior: ext?.isExterior ?? false,
    });
    residuals.push(solved.residual);
  }

  for (const [wallId, lines] of freeWallLines) {
    const line = lines[0];
    const knownPoints = [...stationPositions.values()];
    const bbox = knownPoints.length ? boundingBox(knownPoints) : { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
    const diag = Math.hypot(bbox.max.x - bbox.min.x, bbox.max.y - bbox.min.y) || 1000;
    const dir = { x: -Math.sin(line.theta), y: Math.cos(line.theta) };
    const base = { x: Math.cos(line.theta) * line.p, y: Math.sin(line.theta) * line.p };
    const a = { x: base.x - dir.x * diag, y: base.y - dir.y * diag };
    const b = { x: base.x + dir.x * diag, y: base.y + dir.y * diag };
    walls.push({
      id: wallId,
      axis: 'free',
      offset: line.p,
      measuredSide: 'both',
      thickness: defaultWallThickness,
      thicknessMeasured: false,
      extentStart: 0,
      extentEnd: diag * 2,
      provisional: { start: true, end: true },
      a,
      b,
      // Free-wall bodies render as a thin band for now; full polygon
      // clipping against crossing walls is desktop-editor (M3) work.
      body: [a, b],
      sourceObsIds: [],
      isExterior: false,
    });
  }

  // ---- Room detection ----
  const exteriorBodies = walls.filter((w) => w.isExterior).map((w) => w.body);
  const outline = floorOutline(exteriorBodies);
  const allAxisBodies = walls.filter((w) => w.axis !== 'free').map((w) => w.body);
  const candidates = detectRegions(outline, allAxisBodies);
  const matched = matchRegions(candidates, floor.rooms);
  const rooms = matched.map((m) => ({
    regionKey: m.regionKey,
    polygon: m.polygon,
    areaMm2: m.areaMm2,
    centroid: m.centroid,
    name: m.name,
    haAreaId: m.haAreaId,
  }));

  // ---- Curves ----
  const curves: SolvedCurve[] = [];
  for (const curve of floor.curves) {
    const shots = floor.observations.filter(
      (o): o is CurveShot => o.kind === 'curve' && o.curveId === curve.id,
    );
    const { solved, problem } = solveCurve(curve, shots, stationPositions);
    if (solved) curves.push(solved);
    if (problem) problems.push(problem);
  }

  const allPoints = [...stationPositions.values(), ...walls.flatMap((w) => w.body)];
  const bounds = allPoints.length
    ? boundingBox(allPoints)
    : { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };

  return { stations: stationPositions, walls, rooms, curves, residuals, problems, bounds };
}
