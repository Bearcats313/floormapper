// Curved feature solve. See docs/floorplan-builder-trd.md §5.8.

import { fitCircleThreeSweeps, type SweepReading } from '../geometry';
import type { CurvedFeature, CurveShot, Point, Problem, SolvedCurve } from '../model';

export function solveCurve(
  curve: CurvedFeature,
  shots: CurveShot[],
  stationPositions: Map<string, Point>,
): { solved?: SolvedCurve; problem?: Problem } {
  const usable = shots
    .filter((s) => stationPositions.has(s.stationId))
    .slice()
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt))
    .slice(0, 3);

  if (usable.length < 3) {
    return {};
  }

  const readings = usable.map<SweepReading>((s) => ({
    point: stationPositions.get(s.stationId)!,
    distance: s.distance,
  })) as [SweepReading, SweepReading, SweepReading];

  const fit = fitCircleThreeSweeps(readings);

  if (fit.collinear) {
    return {
      problem: {
        kind: 'badFit',
        message: `Curve "${curve.label}": the three stations are collinear and cannot fix a circle`,
        obsIds: usable.map((s) => s.id),
      },
    };
  }

  if (fit.solutions.length === 0) {
    return {
      problem: {
        kind: 'badFit',
        message: `Curve "${curve.label}": no consistent circle fits these three readings`,
        obsIds: usable.map((s) => s.id),
      },
    };
  }

  const [primary, ...rest] = fit.solutions;
  const residuals = usable.map(
    (s) =>
      Math.abs(
        Math.hypot(
          stationPositions.get(s.stationId)!.x - primary.center.x,
          stationPositions.get(s.stationId)!.y - primary.center.y,
        ) -
          (s.distance + primary.radius),
      ),
  );

  const solved: SolvedCurve = {
    id: curve.id,
    label: curve.label,
    center: primary.center,
    radius: primary.radius,
    innerRadius: curve.innerRadius,
    angularSpanStartRad: curve.angularSpanStartRad,
    angularSpanEndRad: curve.angularSpanEndRad,
    residuals,
    ambiguous: rest.length ? rest : undefined,
  };

  if (rest.length > 0) {
    return {
      solved,
      problem: {
        kind: 'badFit',
        message: `Curve "${curve.label}": two geometrically valid circles fit these readings — a fourth reading would disambiguate`,
        obsIds: usable.map((s) => s.id),
      },
    };
  }

  return { solved };
}
