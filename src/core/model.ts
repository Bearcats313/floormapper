// Data model types and Zod schemas. Pure — no DOM, no React, no async, no I/O.
// See docs/floorplan-builder-trd.md §4.

import { z } from 'zod';
import { customAlphabet } from 'nanoid';
import type { Direction, Id, LengthMode, Mm, Point } from './types';

export type { Direction, Id, LengthMode, Mm, Point };

const nanoid = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 12);
export function newId(): Id {
  return nanoid();
}

export const DEFAULT_WALL_THICKNESS: Mm = 114.3; // 4.5", 2x4 + drywall both sides
export const ASSOC_TOLERANCE: Mm = 50; // capture-time wall association tolerance, user-adjustable
export const MIN_ROOM_AREA_MM2 = 1_000_000; // 1.0 m^2
export const REDUNDANCY_WARN_MM = 12.7; // 1/2"
export const REDUNDANCY_ERROR_MM = 25.4; // 1"
export const REGION_MATCH_CAP_MM = 1000;

// ---------------------------------------------------------------------------
// Zod primitives
// ---------------------------------------------------------------------------

const zId = z.string().min(1);
const zMm = z.number().finite();
const zDirection = z.enum(['E', 'W', 'N', 'S']);
const zPoint = z.object({ x: zMm, y: zMm });

// ---------------------------------------------------------------------------
// Stations
// ---------------------------------------------------------------------------

export interface StationFixOrigin {
  kind: 'origin';
}
export interface StationFixTwoWalls {
  kind: 'twoWalls';
  obsXId: Id;
  obsYId: Id;
}
export interface StationFixManual {
  kind: 'manual';
  position: Point;
}
export type StationFix = StationFixOrigin | StationFixTwoWalls | StationFixManual;

export const zStationFix = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('origin') }),
  z.object({ kind: z.literal('twoWalls'), obsXId: zId, obsYId: zId }),
  z.object({ kind: z.literal('manual'), position: zPoint }),
]);

export interface Station {
  id: Id;
  label: string;
  fix: StationFix;
  photoDataUrl?: string;
}

export const zStation = z.object({
  id: zId,
  label: z.string(),
  fix: zStationFix,
  photoDataUrl: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

export type Intent = 'exterior' | 'interior' | 'verify';

export interface PerpShot {
  id: Id;
  kind: 'perp';
  stationId: Id;
  direction: Direction;
  distance: Mm;
  sweptMin: boolean;
  targetWallId: Id | null;
  intent: Intent;
  takenAt: string;
  note?: string;
}

export interface AlongShot {
  id: Id;
  kind: 'along';
  stationId: Id;
  direction: Direction;
  distance: Mm;
  wallId: Id;
  end: 'positive' | 'negative';
  takenAt: string;
}

export type SpanTarget =
  | { kind: 'corner'; wallAId: Id; wallBId: Id }
  | { kind: 'station'; stationId: Id };

export interface SpanShot {
  id: Id;
  kind: 'span';
  fromStationId: Id;
  toTarget: SpanTarget;
  distance: Mm;
  takenAt: string;
}

export interface CurveShot {
  id: Id;
  kind: 'curve';
  stationId: Id;
  curveId: Id;
  distance: Mm;
  takenAt: string;
}

export interface FreeWallShot {
  id: Id;
  kind: 'freeWall';
  stationId: Id;
  wallId: Id;
  distance: Mm;
  side: 'left' | 'right';
  takenAt: string;
}

export type Observation = PerpShot | AlongShot | SpanShot | CurveShot | FreeWallShot;

const zIntent = z.enum(['exterior', 'interior', 'verify']);

const zPerpShot = z.object({
  id: zId,
  kind: z.literal('perp'),
  stationId: zId,
  direction: zDirection,
  distance: zMm,
  sweptMin: z.boolean(),
  targetWallId: zId.nullable(),
  intent: zIntent,
  takenAt: z.string(),
  note: z.string().optional(),
});

const zAlongShot = z.object({
  id: zId,
  kind: z.literal('along'),
  stationId: zId,
  direction: zDirection,
  distance: zMm,
  wallId: zId,
  end: z.enum(['positive', 'negative']),
  takenAt: z.string(),
});

const zSpanTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('corner'), wallAId: zId, wallBId: zId }),
  z.object({ kind: z.literal('station'), stationId: zId }),
]);

const zSpanShot = z.object({
  id: zId,
  kind: z.literal('span'),
  fromStationId: zId,
  toTarget: zSpanTarget,
  distance: zMm,
  takenAt: z.string(),
});

const zCurveShot = z.object({
  id: zId,
  kind: z.literal('curve'),
  stationId: zId,
  curveId: zId,
  distance: zMm,
  takenAt: z.string(),
});

const zFreeWallShot = z.object({
  id: zId,
  kind: z.literal('freeWall'),
  stationId: zId,
  wallId: zId,
  distance: zMm,
  side: z.enum(['left', 'right']),
  takenAt: z.string(),
});

export const zObservation = z.discriminatedUnion('kind', [
  zPerpShot,
  zAlongShot,
  zSpanShot,
  zCurveShot,
  zFreeWallShot,
]);

// ---------------------------------------------------------------------------
// Overrides, rooms, openings, curves
// ---------------------------------------------------------------------------

export interface Override {
  id: Id;
  wallId: Id;
  /** Pins the wall offset to a specific observation's estimate rather than the mean. */
  pinnedObsId?: Id;
  thicknessMm?: Mm;
  extentStart?: Mm;
  extentEnd?: Mm;
}

export const zOverride = z.object({
  id: zId,
  wallId: zId,
  pinnedObsId: zId.optional(),
  thicknessMm: zMm.optional(),
  extentStart: zMm.optional(),
  extentEnd: zMm.optional(),
});

export interface RoomMeta {
  regionKey: string;
  name?: string;
  haAreaId?: string;
  /** True once this key's region was not found on the most recent solve. */
  orphaned?: boolean;
  lastCentroid?: Point;
}

export const zRoomMeta = z.object({
  regionKey: z.string(),
  name: z.string().optional(),
  haAreaId: z.string().optional(),
  orphaned: z.boolean().optional(),
  lastCentroid: zPoint.optional(),
});

export type OpeningType = 'door' | 'window';

export interface Opening {
  id: Id;
  wallId: Id;
  type: OpeningType;
  distanceFromStart: Mm;
  width: Mm;
}

export const zOpening = z.object({
  id: zId,
  wallId: zId,
  type: z.enum(['door', 'window']),
  distanceFromStart: zMm,
  width: zMm,
});

export interface CurvedFeature {
  id: Id;
  label: string;
  /** Hand-entered after the circle fit. */
  innerRadius?: Mm;
  angularSpanStartRad?: number;
  angularSpanEndRad?: number;
}

export const zCurvedFeature = z.object({
  id: zId,
  label: z.string(),
  innerRadius: zMm.optional(),
  angularSpanStartRad: z.number().optional(),
  angularSpanEndRad: z.number().optional(),
});

// ---------------------------------------------------------------------------
// Floor / Project
// ---------------------------------------------------------------------------

export interface Floor {
  id: Id;
  name: string;
  level: number;
  alignmentRef?: Point;
  referenceOffset: Mm;
  stations: Station[];
  observations: Observation[];
  overrides: Override[];
  rooms: RoomMeta[];
  openings: Opening[];
  curves: CurvedFeature[];
}

export const zFloor = z.object({
  id: zId,
  name: z.string(),
  level: z.number(),
  alignmentRef: zPoint.optional(),
  referenceOffset: zMm,
  stations: z.array(zStation),
  observations: z.array(zObservation),
  overrides: z.array(zOverride),
  rooms: z.array(zRoomMeta),
  openings: z.array(zOpening),
  curves: z.array(zCurvedFeature),
});

export interface Project {
  schemaVersion: 1;
  id: Id;
  name: string;
  units: LengthMode;
  defaultWallThickness: Mm;
  createdAt: string;
  updatedAt: string;
  floors: Floor[];
}

export const zProject = z.object({
  schemaVersion: z.literal(1),
  id: zId,
  name: z.string(),
  units: z.enum(['imperial', 'metric']),
  defaultWallThickness: zMm,
  createdAt: z.string(),
  updatedAt: z.string(),
  floors: z.array(zFloor),
});

export function createProject(name: string, units: LengthMode = 'imperial'): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: newId(),
    name,
    units,
    defaultWallThickness: DEFAULT_WALL_THICKNESS,
    createdAt: now,
    updatedAt: now,
    floors: [],
  };
}

export function createFloor(name: string, level = 0): Floor {
  return {
    id: newId(),
    name,
    level,
    referenceOffset: 0,
    stations: [],
    observations: [],
    overrides: [],
    rooms: [],
    openings: [],
    curves: [],
  };
}

export function createOriginStation(label = 'S1'): Station {
  return { id: newId(), label, fix: { kind: 'origin' } };
}

// ---------------------------------------------------------------------------
// Solved output — produced by the solver, never persisted as truth.
// ---------------------------------------------------------------------------

export type WallAxis = 'NS' | 'EW' | 'free';
export type Side = 'positive' | 'negative' | 'both';

export interface SolvedWall {
  id: Id;
  axis: WallAxis;
  offset: Mm;
  measuredSide: Side;
  thickness: Mm;
  thicknessMeasured: boolean;
  extentStart: Mm;
  extentEnd: Mm;
  provisional: { start: boolean; end: boolean };
  a?: Point;
  b?: Point;
  body: Point[];
  sourceObsIds: Id[];
  isExterior: boolean;
}

export interface SolvedRoom {
  regionKey: string;
  polygon: Point[];
  areaMm2: number;
  centroid: Point;
  name?: string;
  haAreaId?: string;
}

export interface SolvedCurve {
  id: Id;
  label: string;
  center: Point;
  radius: Mm;
  innerRadius?: Mm;
  angularSpanStartRad?: number;
  angularSpanEndRad?: number;
  residuals: number[];
  ambiguous?: { center: Point; radius: Mm }[];
}

export interface Residual {
  wallId: Id;
  estimates: { obsId: Id; value: Mm }[];
  spreadMm: Mm;
  severity: 'ok' | 'warn' | 'error';
}

export type ProblemKind = 'cycle' | 'unresolvableStation' | 'badFit' | 'ambiguousAssociation';

export interface Problem {
  kind: ProblemKind;
  message: string;
  stationIds?: Id[];
  wallIds?: Id[];
  obsIds?: Id[];
}

export interface SolvedFloor {
  stations: Map<Id, Point>;
  walls: SolvedWall[];
  rooms: SolvedRoom[];
  curves: SolvedCurve[];
  residuals: Residual[];
  problems: Problem[];
  bounds: { min: Point; max: Point };
}
