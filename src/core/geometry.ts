// Points, vectors, lines, intersections, circle fit, free-angle wall solve.
// Pure math. No DOM, no React, no async, no I/O.

import type { Mm, Point } from './types';

export function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a: Point, s: number): Point {
  return { x: a.x * s, y: a.y * s };
}

export function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

/** 2D scalar cross product (z-component of the 3D cross product). */
export function cross(a: Point, b: Point): number {
  return a.x * b.y - a.y * b.x;
}

export function len(a: Point): number {
  return Math.hypot(a.x, a.y);
}

export function mag2(a: Point): number {
  return a.x * a.x + a.y * a.y;
}

export function distance(a: Point, b: Point): Mm {
  return len(sub(a, b));
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function boundingBox(points: Point[]): { min: Point; max: Point } {
  if (points.length === 0) {
    return { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

/** Signed area via the shoelace formula. Positive for counterclockwise polygons. */
export function polygonAreaSigned(points: Point[]): number {
  let sum = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    sum += p.x * q.y - q.x * p.y;
  }
  return sum / 2;
}

export function polygonArea(points: Point[]): number {
  return Math.abs(polygonAreaSigned(points));
}

export function polygonCentroid(points: Point[]): Point {
  const area = polygonAreaSigned(points);
  if (Math.abs(area) < 1e-9) {
    // Degenerate polygon: fall back to the arithmetic mean of vertices.
    const n = points.length || 1;
    const sum = points.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return scale(sum, 1 / n);
  }
  let cx = 0;
  let cy = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    const cr = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * cr;
    cy += (p.y + q.y) * cr;
  }
  const factor = 1 / (6 * area);
  return { x: cx * factor, y: cy * factor };
}

// ---------------------------------------------------------------------------
// Lines in normal form: x*cos(theta) + y*sin(theta) = p
// ---------------------------------------------------------------------------

export interface Line {
  theta: number;
  p: Mm;
}

export function normalizeLine(l: Line): Line {
  let theta = l.theta % (2 * Math.PI);
  if (theta < 0) theta += 2 * Math.PI;
  return { theta, p: l.p };
}

function linesEqual(a: Line, b: Line, thetaTol = 1e-6, pTol = 1e-6): boolean {
  const dTheta = Math.abs(normalizeLine(a).theta - normalizeLine(b).theta);
  const wrapped = Math.min(dTheta, 2 * Math.PI - dTheta);
  return wrapped < thetaTol && Math.abs(a.p - b.p) < pTol;
}

export function dedupeLines(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    if (!out.some((o) => linesEqual(o, l))) out.push(l);
  }
  return out;
}

/** Intersection of two lines given in normal form. Null if parallel. */
export function intersectNormalLines(l1: Line, l2: Line): Point | null {
  const a1 = Math.cos(l1.theta);
  const b1 = Math.sin(l1.theta);
  const a2 = Math.cos(l2.theta);
  const b2 = Math.sin(l2.theta);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-9) return null;
  const x = (l1.p * b2 - l2.p * b1) / det;
  const y = (a1 * l2.p - a2 * l1.p) / det;
  return { x, y };
}

// ---------------------------------------------------------------------------
// Circle fit from three swept-minimum readings. See TRD §5.8.
//
// Each reading gives |C - Pi| = di + r (station outside the circle).
// ---------------------------------------------------------------------------

export interface SweepReading {
  point: Point;
  distance: Mm;
}

export interface CircleFitSolution {
  center: Point;
  radius: Mm;
}

export interface CircleFitResult {
  collinear: boolean;
  solutions: CircleFitSolution[];
}

const COLLINEARITY_TOLERANCE = 1e-6;

function solveQuadratic(a: number, b: number, c: number): number[] {
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) < 1e-12) return [];
    return [-c / b];
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  if (disc === 0) return [-b / (2 * a)];
  const sq = Math.sqrt(disc);
  return [(-b + sq) / (2 * a), (-b - sq) / (2 * a)];
}

export function fitCircleThreeSweeps(
  readings: [SweepReading, SweepReading, SweepReading],
): CircleFitResult {
  const [r1, r2, r3] = readings;
  const P1 = r1.point;
  const P2 = r2.point;
  const P3 = r3.point;
  const d1 = r1.distance;
  const d2 = r2.distance;
  const d3 = r3.distance;

  const v12 = sub(P2, P1);
  const v13 = sub(P3, P1);
  const crossMag = Math.abs(cross(v12, v13));
  const scaleFactor = Math.max(len(v12) * len(v13), 1e-9);
  if (crossMag / scaleFactor < COLLINEARITY_TOLERANCE) {
    return { collinear: true, solutions: [] };
  }

  // 2*(Pj-Pi)*C = (di^2-dj^2) - (|Pi|^2-|Pj|^2) + 2r(di-dj)
  const A12 = d1 * d1 - d2 * d2 - (mag2(P1) - mag2(P2));
  const B12 = 2 * (d1 - d2);
  const A13 = d1 * d1 - d3 * d3 - (mag2(P1) - mag2(P3));
  const B13 = 2 * (d1 - d3);

  // a*Cx + b*Cy = c + k*r
  const a1 = v12.x;
  const b1 = v12.y;
  const c1 = A12 / 2;
  const k1 = B12 / 2;
  const a2 = v13.x;
  const b2 = v13.y;
  const c2 = A13 / 2;
  const k2 = B13 / 2;

  const det = a1 * b2 - a2 * b1;

  const cx0 = (c1 * b2 - c2 * b1) / det;
  const cx1 = (k1 * b2 - k2 * b1) / det;
  const cy0 = (a1 * c2 - a2 * c1) / det;
  const cy1 = (a1 * k2 - a2 * k1) / det;

  const ux = cx0 - P1.x;
  const uy = cy0 - P1.y;

  const Aq = cx1 * cx1 + cy1 * cy1 - 1;
  const Bq = 2 * (ux * cx1 + uy * cy1 - d1);
  const Cq = ux * ux + uy * uy - d1 * d1;

  const roots = solveQuadratic(Aq, Bq, Cq);

  const solutions: CircleFitSolution[] = [];
  for (const r of roots) {
    if (r <= 0) continue;
    const center = { x: cx0 + cx1 * r, y: cy0 + cy1 * r };
    const outside = [P1, P2, P3].every((P) => distance(center, P) > r + 1e-6);
    if (!outside) continue;
    solutions.push({ center, radius: r });
  }

  return { collinear: false, solutions };
}

// ---------------------------------------------------------------------------
// Free-angle wall solve from two perpendicular distances. See TRD §5.9.
//
// P1*n - p = signedD1, P2*n - p = signedD2, where n = (cos theta, sin theta)
// and signedDi already carries the +/- sign from which side of the wall the
// station is on.
// ---------------------------------------------------------------------------

export function solveFreeWallFromTwoStations(
  p1: Point,
  signedD1: Mm,
  p2: Point,
  signedD2: Mm,
): Line[] {
  const V = sub(p1, p2);
  const magV = len(V);
  if (magV < 1e-6) return [];

  const phi = Math.atan2(V.y, V.x);
  const k = signedD1 - signedD2;
  const ratio = clamp(k / magV, -1, 1);
  if (Math.abs(k / magV) > 1 + 1e-6) return [];

  const acosVal = Math.acos(ratio);
  const thetas = acosVal < 1e-9 ? [phi] : [phi + acosVal, phi - acosVal];

  const lines: Line[] = thetas.map((theta) => {
    const n = { x: Math.cos(theta), y: Math.sin(theta) };
    const p = dot(p1, n) - signedD1;
    return normalizeLine({ theta, p });
  });

  return dedupeLines(lines);
}
