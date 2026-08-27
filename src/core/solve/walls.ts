// Wall offset (§5.3) and redundancy (§5.5) solve, plus wall body geometry.

import type { Direction, Id, Mm, Point, Residual } from '../model';
import { REDUNDANCY_ERROR_MM, REDUNDANCY_WARN_MM } from '../model';

export type WallAxis = 'NS' | 'EW';
export type Side = 'positive' | 'negative';

export interface OffsetEstimate {
  obsId: Id;
  value: Mm;
  side: Side;
}

/**
 * Offset and measured face for a single perpendicular shot. See TRD §5.3.
 * `measuredSide` records which face was hit, not which face is "exterior" —
 * for a house's exterior shell, shooting outward from inside always lands
 * on the interior face, so this is also the face that thickness extends
 * away from.
 */
export function perpShotOffset(
  direction: Direction,
  stationPos: Point,
  correctedDistanceMm: Mm,
): { axis: WallAxis; offset: Mm; side: Side } {
  const d = correctedDistanceMm;
  switch (direction) {
    case 'E':
      return { axis: 'NS', offset: stationPos.x + d, side: 'negative' };
    case 'W':
      return { axis: 'NS', offset: stationPos.x - d, side: 'positive' };
    case 'N':
      return { axis: 'EW', offset: stationPos.y + d, side: 'negative' };
    case 'S':
      return { axis: 'EW', offset: stationPos.y - d, side: 'positive' };
  }
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function residualSeverity(spreadMm: Mm): Residual['severity'] {
  if (spreadMm < REDUNDANCY_WARN_MM) return 'ok';
  if (spreadMm < REDUNDANCY_ERROR_MM) return 'warn';
  return 'error';
}

function spreadOf(values: number[]): Mm {
  return values.length > 1 ? Math.max(...values) - Math.min(...values) : 0;
}

export interface AxisWallSolveOutput {
  axis: WallAxis;
  offset: Mm;
  measuredSide: 'positive' | 'negative' | 'both';
  thickness: Mm;
  thicknessMeasured: boolean;
  residual: Residual;
}

/**
 * Resolves a single axis-aligned wall's offset and thickness from every
 * perpendicular estimate that targets it. Redundant same-side estimates are
 * averaged unless `pinnedObsId` names one to use instead. When both faces
 * have been shot, thickness is measured directly rather than assumed.
 */
export function solveAxisWallOffset(
  wallId: Id,
  axis: WallAxis,
  estimates: OffsetEstimate[],
  defaultThickness: Mm,
  opts: { pinnedObsId?: Id; thicknessOverride?: Mm } = {},
): AxisWallSolveOutput {
  const positives = estimates.filter((e) => e.side === 'positive');
  const negatives = estimates.filter((e) => e.side === 'negative');
  const posValues = positives.map((e) => e.value);
  const negValues = negatives.map((e) => e.value);

  const spread = Math.max(spreadOf(posValues), spreadOf(negValues));
  const residual: Residual = {
    wallId,
    estimates: estimates.map(({ obsId, value }) => ({ obsId, value })),
    spreadMm: spread,
    severity: residualSeverity(spread),
  };

  let offset: Mm;
  let measuredSide: 'positive' | 'negative' | 'both';
  let thickness = opts.thicknessOverride ?? defaultThickness;
  let thicknessMeasured = opts.thicknessOverride !== undefined;

  const pinned = opts.pinnedObsId
    ? estimates.find((e) => e.obsId === opts.pinnedObsId)
    : undefined;

  if (pinned) {
    offset = pinned.value;
    measuredSide = pinned.side;
  } else if (negatives.length && positives.length) {
    offset = mean(negValues); // canonical: negative-side face
    measuredSide = 'both';
  } else if (negatives.length) {
    offset = mean(negValues);
    measuredSide = 'negative';
  } else {
    offset = mean(posValues);
    measuredSide = 'positive';
  }

  if (negatives.length && positives.length && opts.thicknessOverride === undefined) {
    thickness = Math.abs(mean(posValues) - mean(negValues));
    thicknessMeasured = true;
    if (pinned) measuredSide = 'both';
  }

  return { axis, offset, measuredSide, thickness, thicknessMeasured, residual };
}

/** The wall's other (non-measured) face offset, given which face was measured. */
export function otherFaceOffset(offset: Mm, measuredSide: 'positive' | 'negative' | 'both', thickness: Mm): Mm {
  return measuredSide === 'positive' ? offset - thickness : offset + thickness;
}

/** Builds the wall's rectangular body polygon for boolean ops and rendering. */
export function axisWallBody(
  axis: WallAxis,
  offset: Mm,
  measuredSide: 'positive' | 'negative' | 'both',
  thickness: Mm,
  extentStart: Mm,
  extentEnd: Mm,
): Point[] {
  const other = otherFaceOffset(offset, measuredSide, thickness);
  const lo = Math.min(offset, other);
  const hi = Math.max(offset, other);

  if (axis === 'NS') {
    return [
      { x: lo, y: extentStart },
      { x: hi, y: extentStart },
      { x: hi, y: extentEnd },
      { x: lo, y: extentEnd },
    ];
  }
  return [
    { x: extentStart, y: lo },
    { x: extentEnd, y: lo },
    { x: extentEnd, y: hi },
    { x: extentStart, y: hi },
  ];
}
