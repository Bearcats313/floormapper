// Wall extent solve. See docs/floorplan-builder-trd.md §5.6.
//
// A perpendicular shot fixes a wall's offset but not how far it runs. Our
// concrete rule (the TRD calls this "the model's known weak point" and asks
// for naive-but-documented behavior, not a general solver):
//
//   1. The outermost wall on each axis/side (min or max offset among all
//      walls sharing that axis) is exterior. Exterior walls always span the
//      full perpendicular-axis bounding box — there is nothing further out
//      to trim against, and this also keeps an interior partition from
//      mistakenly truncating the exterior shell it merely T-intersects.
//   2. Every other (interior) wall extends from its own hit points outward
//      until the nearest crossing wall whose own extent actually reaches
//      the crossing coordinate, on each end independently. If none is
//      found, it extends to the bounding box and that end is provisional.
//   3. An explicit AlongShot-derived override replaces either end outright
//      and clears provisional for that end.
//
// A few relaxation passes let interior walls bound each other in either
// order; this converges quickly for the rectilinear layouts this model
// targets and is cheap at the sizes in play (TRD §5.10).

import type { Id, Mm } from '../model';

export type WallAxis = 'NS' | 'EW';

export interface AxisWallForExtent {
  id: Id;
  axis: WallAxis;
  offset: Mm;
  /** Coordinates along the wall's run axis where a shot proved it exists. */
  hitPoints: Mm[];
}

export interface ExtentOverride {
  start?: Mm;
  end?: Mm;
}

export interface ExtentResult {
  extentStart: Mm;
  extentEnd: Mm;
  provisionalStart: boolean;
  provisionalEnd: boolean;
  isExterior: boolean;
}

function boundsOf(values: number[]): { min: number; max: number } {
  return { min: Math.min(...values), max: Math.max(...values) };
}

export function solveExtents(
  walls: AxisWallForExtent[],
  overrides: Map<Id, ExtentOverride>,
): Map<Id, ExtentResult> {
  const nsWalls = walls.filter((w) => w.axis === 'NS');
  const ewWalls = walls.filter((w) => w.axis === 'EW');

  const allNsHits = nsWalls.flatMap((w) => w.hitPoints);
  const allEwHits = ewWalls.flatMap((w) => w.hitPoints);
  const ewOffsets = ewWalls.map((w) => w.offset);
  const nsOffsets = nsWalls.map((w) => w.offset);

  // Bounding box: NS walls run along Y, bounded by EW wall offsets (or, if
  // there are none yet, by other NS walls' own hit points).
  const yBoundsSource = ewOffsets.length ? ewOffsets : allNsHits;
  const xBoundsSource = nsOffsets.length ? nsOffsets : allEwHits;
  const yBounds = yBoundsSource.length ? boundsOf(yBoundsSource) : { min: 0, max: 0 };
  const xBounds = xBoundsSource.length ? boundsOf(xBoundsSource) : { min: 0, max: 0 };

  const nsMin = nsOffsets.length ? Math.min(...nsOffsets) : undefined;
  const nsMax = nsOffsets.length ? Math.max(...nsOffsets) : undefined;
  const ewMin = ewOffsets.length ? Math.min(...ewOffsets) : undefined;
  const ewMax = ewOffsets.length ? Math.max(...ewOffsets) : undefined;

  const isExteriorNS = (offset: Mm) => offset === nsMin || offset === nsMax;
  const isExteriorEW = (offset: Mm) => offset === ewMin || offset === ewMax;

  const result = new Map<Id, ExtentResult>();

  // Step 1: exterior walls span the full perpendicular bounding box.
  for (const w of nsWalls) {
    if (isExteriorNS(w.offset)) {
      result.set(w.id, {
        extentStart: yBounds.min,
        extentEnd: yBounds.max,
        provisionalStart: !ewOffsets.includes(yBounds.min),
        provisionalEnd: !ewOffsets.includes(yBounds.max),
        isExterior: true,
      });
    }
  }
  for (const w of ewWalls) {
    if (isExteriorEW(w.offset)) {
      result.set(w.id, {
        extentStart: xBounds.min,
        extentEnd: xBounds.max,
        provisionalStart: !nsOffsets.includes(xBounds.min),
        provisionalEnd: !nsOffsets.includes(xBounds.max),
        isExterior: true,
      });
    }
  }

  // Step 2: interior walls, relaxed over a few passes so crossing interior
  // walls on the other axis can settle first.
  const interiorNs = nsWalls.filter((w) => !isExteriorNS(w.offset));
  const interiorEw = ewWalls.filter((w) => !isExteriorEW(w.offset));

  function currentExtentOf(id: Id): ExtentResult | undefined {
    return result.get(id);
  }

  function resolveInterior(w: AxisWallForExtent, crossWalls: AxisWallForExtent[], axisBounds: { min: number; max: number }) {
    const hitMin = Math.min(...w.hitPoints);
    const hitMax = Math.max(...w.hitPoints);

    let extentEnd = axisBounds.max;
    let provisionalEnd = true;
    let bestEndDist = Infinity;
    let extentStart = axisBounds.min;
    let provisionalStart = true;
    let bestStartDist = Infinity;

    for (const cw of crossWalls) {
      const cwExtent = currentExtentOf(cw.id);
      if (!cwExtent) continue;
      const reaches = w.offset >= cwExtent.extentStart && w.offset <= cwExtent.extentEnd;
      if (!reaches) continue;

      if (cw.offset > hitMax && cw.offset - hitMax < bestEndDist) {
        bestEndDist = cw.offset - hitMax;
        extentEnd = cw.offset;
        provisionalEnd = false;
      }
      if (cw.offset < hitMin && hitMin - cw.offset < bestStartDist) {
        bestStartDist = hitMin - cw.offset;
        extentStart = cw.offset;
        provisionalStart = false;
      }
    }

    result.set(w.id, { extentStart, extentEnd, provisionalStart, provisionalEnd, isExterior: false });
  }

  const PASSES = 3;
  for (let pass = 0; pass < PASSES; pass++) {
    for (const w of interiorNs) resolveInterior(w, ewWalls, yBounds);
    for (const w of interiorEw) resolveInterior(w, nsWalls, xBounds);
  }

  // Step 3: explicit AlongShot overrides win outright.
  for (const [id, override] of overrides) {
    const existing = result.get(id);
    if (!existing) continue;
    result.set(id, {
      extentStart: override.start ?? existing.extentStart,
      extentEnd: override.end ?? existing.extentEnd,
      provisionalStart: override.start !== undefined ? false : existing.provisionalStart,
      provisionalEnd: override.end !== undefined ? false : existing.provisionalEnd,
      isExterior: existing.isExterior,
    });
  }

  return result;
}
