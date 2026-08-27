// Flattened, consumer-facing JSON export. See docs/floorplan-builder-trd.md §7.3.
//
// Distinct from the .fplan project file: every length appears twice (mm and
// a formatted string in the project's display units), and a consumer
// should be able to answer "how wide is the kitchen" without running the
// solver themselves.

import { formatLength } from '../units';
import type { Floor, LengthMode, Mm, Project, SolvedFloor } from '../model';

function lenPair(mm: Mm, units: LengthMode) {
  return { mm, formatted: formatLength(mm, units) };
}

const SQ_MM_PER_SQFT = 304.8 * 304.8;
const SQ_MM_PER_SQM = 1_000_000;

export function exportFloorJson(project: Project, floor: Floor, solved: SolvedFloor) {
  const units = project.units;

  const stations = floor.stations.map((s) => {
    const pos = solved.stations.get(s.id);
    return {
      id: s.id,
      label: s.label,
      position: pos
        ? { x: lenPair(pos.x, units), y: lenPair(pos.y, units) }
        : null,
      fix: s.fix,
    };
  });

  const walls = solved.walls.map((w) => {
    const other = w.measuredSide === 'positive' ? w.offset - w.thickness : w.offset + w.thickness;
    const centerline = (w.offset + other) / 2;
    return {
      id: w.id,
      axis: w.axis,
      measuredFaceOffset: lenPair(w.offset, units),
      otherFaceOffset: lenPair(other, units),
      centerlineOffset: lenPair(centerline, units),
      thickness: lenPair(w.thickness, units),
      thicknessMeasured: w.thicknessMeasured,
      extentStart: lenPair(w.extentStart, units),
      extentEnd: lenPair(w.extentEnd, units),
      provisional: w.provisional,
      isExterior: w.isExterior,
      sourceObsIds: w.sourceObsIds,
    };
  });

  const rooms = solved.rooms.map((r) => ({
    regionKey: r.regionKey,
    name: r.name ?? null,
    haAreaId: r.haAreaId ?? null,
    areaMm2: r.areaMm2,
    areaSqft: r.areaMm2 / SQ_MM_PER_SQFT,
    areaM2: r.areaMm2 / SQ_MM_PER_SQM,
    centroid: { x: lenPair(r.centroid.x, units), y: lenPair(r.centroid.y, units) },
    polygon: r.polygon.map((p) => ({ x: lenPair(p.x, units), y: lenPair(p.y, units) })),
  }));

  const openings = floor.openings.map((o) => ({
    id: o.id,
    wallId: o.wallId,
    type: o.type,
    distanceFromStart: lenPair(o.distanceFromStart, units),
    width: lenPair(o.width, units),
  }));

  const curves = solved.curves.map((c) => ({
    id: c.id,
    label: c.label,
    center: { x: lenPair(c.center.x, units), y: lenPair(c.center.y, units) },
    radius: lenPair(c.radius, units),
    innerRadius: c.innerRadius !== undefined ? lenPair(c.innerRadius, units) : null,
    angularSpanStartRad: c.angularSpanStartRad ?? null,
    angularSpanEndRad: c.angularSpanEndRad ?? null,
    residualsMm: c.residuals,
    ambiguous: c.ambiguous?.map((a) => ({
      center: { x: lenPair(a.center.x, units), y: lenPair(a.center.y, units) },
      radius: lenPair(a.radius, units),
    })) ?? null,
  }));

  const residuals = solved.residuals.map((r) => ({
    wallId: r.wallId,
    estimates: r.estimates.map((e) => ({ obsId: e.obsId, value: lenPair(e.value, units) })),
    spread: lenPair(r.spreadMm, units),
    severity: r.severity,
  }));

  const problems = solved.problems.map((p) => ({ ...p }));

  return {
    projectId: project.id,
    projectName: project.name,
    units,
    floorId: floor.id,
    floorName: floor.name,
    level: floor.level,
    stations,
    walls,
    rooms,
    openings,
    curves,
    residuals,
    problems,
    exportedAt: new Date().toISOString(),
  };
}
