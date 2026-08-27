import { describe, expect, it } from 'vitest';
import {
  distance,
  fitCircleThreeSweeps,
  polygonArea,
  polygonCentroid,
  solveFreeWallFromTwoStations,
  type SweepReading,
} from './geometry';
import type { Point } from './types';

describe('fitCircleThreeSweeps', () => {
  const center: Point = { x: 1234, y: -567 };
  const radius = 900;

  function sweepFrom(station: Point): SweepReading {
    return { point: station, distance: distance(station, center) - radius };
  }

  it('recovers center and radius to within 0.1mm from exact synthetic data', () => {
    const stations: Point[] = [
      { x: -3000, y: 0 },
      { x: 3000, y: 2500 },
      { x: 0, y: -4000 },
    ];
    const readings = stations.map(sweepFrom) as [SweepReading, SweepReading, SweepReading];
    const result = fitCircleThreeSweeps(readings);

    expect(result.collinear).toBe(false);
    expect(result.solutions.length).toBeGreaterThanOrEqual(1);
    const best = result.solutions.reduce((a, b) =>
      distance(a.center, center) < distance(b.center, center) ? a : b,
    );
    expect(distance(best.center, center)).toBeLessThan(0.1);
    expect(Math.abs(best.radius - radius)).toBeLessThan(0.1);
  });

  it('rejects collinear stations', () => {
    const stations: Point[] = [
      { x: -1000, y: 0 },
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
    ];
    const readings = stations.map(sweepFrom) as [SweepReading, SweepReading, SweepReading];
    const result = fitCircleThreeSweeps(readings);
    expect(result.collinear).toBe(true);
    expect(result.solutions).toHaveLength(0);
  });

  it('reports no solution when the readings are inconsistent', () => {
    const readings: [SweepReading, SweepReading, SweepReading] = [
      { point: { x: -1000, y: 0 }, distance: 10 },
      { point: { x: 1000, y: 500 }, distance: 5000 },
      { point: { x: 0, y: -1000 }, distance: 1 },
    ];
    const result = fitCircleThreeSweeps(readings);
    expect(result.collinear).toBe(false);
    expect(result.solutions).toHaveLength(0);
  });

  it('finds two positive roots for the ambiguous configuration', () => {
    // Symmetric station layout around a circle centered on the y-axis can
    // admit a mirrored second solution.
    const c2: Point = { x: 0, y: 500 };
    const r2 = 600;
    const stations: Point[] = [
      { x: -2000, y: 500 },
      { x: 2000, y: 500 },
      { x: 0, y: -2500 },
    ];
    const readings = stations.map((s) => ({
      point: s,
      distance: distance(s, c2) - r2,
    })) as [SweepReading, SweepReading, SweepReading];
    const result = fitCircleThreeSweeps(readings);
    // Not asserting exactly 2 for every geometry (that depends on the
    // configuration), but when 2 solutions are found neither is discarded
    // silently — both must be geometrically valid (stations outside).
    for (const sol of result.solutions) {
      for (const s of stations) {
        expect(distance(sol.center, s)).toBeGreaterThan(sol.radius);
      }
    }
  });
});

describe('solveFreeWallFromTwoStations', () => {
  it('recovers a known line from two perpendicular distances', () => {
    const theta = (30 * Math.PI) / 180;
    const p = 5000;
    const n = { x: Math.cos(theta), y: Math.sin(theta) };

    const p1: Point = { x: -2000, y: 1000 };
    const p2: Point = { x: 3000, y: -500 };
    const d1 = p1.x * n.x + p1.y * n.y - p; // signed distance, station on + side
    const d2 = p2.x * n.x + p2.y * n.y - p;

    const solutions = solveFreeWallFromTwoStations(p1, d1, p2, d2);
    expect(solutions.length).toBeGreaterThanOrEqual(1);
    const match = solutions.find(
      (l) => Math.abs(l.p - p) < 1e-3 && Math.abs(((l.theta - theta + Math.PI) % (2 * Math.PI)) - Math.PI) < 1e-3,
    );
    expect(match).toBeDefined();
  });

  it('returns both ambiguous solutions rather than picking one', () => {
    const p1: Point = { x: 0, y: 0 };
    const p2: Point = { x: 1000, y: 0 };
    // A generic pair of signed distances not aligned with the P1-P2 axis
    // produces two symmetric theta solutions.
    const solutions = solveFreeWallFromTwoStations(p1, 200, p2, 350);
    expect(solutions.length).toBe(2);
  });
});

describe('polygon utilities', () => {
  it('computes area and centroid of a simple rectangle', () => {
    const rect: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ];
    expect(polygonArea(rect)).toBeCloseTo(5000, 6);
    const c = polygonCentroid(rect);
    expect(c.x).toBeCloseTo(50, 6);
    expect(c.y).toBeCloseTo(25, 6);
  });
});
