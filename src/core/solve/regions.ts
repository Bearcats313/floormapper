// Room detection. See docs/floorplan-builder-trd.md §5.7.
//
// Simplification worth flagging: the floor outline is currently built as
// the axis-aligned bounding rectangle of the exterior walls' outer faces.
// That is exact for the rectangular shells this app targets (and the
// golden fixture) but will not trace a non-convex or L-shaped exterior
// perimeter correctly — tracing the actual wall-loop graph is future work,
// in the same spirit as the TRD's other "known risk" callouts.

import polygonClipping, { type Polygon as ClipPolygon, type Ring as ClipRing } from 'polygon-clipping';
import type { Id, Point, RoomMeta } from '../model';
import { MIN_ROOM_AREA_MM2, REGION_MATCH_CAP_MM, newId } from '../model';
import { boundingBox, distance, polygonArea, polygonCentroid } from '../geometry';

function toRing(points: Point[]): ClipRing {
  return points.map((p) => [p.x, p.y] as [number, number]);
}

function fromRing(ring: ClipRing): Point[] {
  return ring.map(([x, y]) => ({ x, y }));
}

export function floorOutline(exteriorWallBodies: Point[][]): Point[] {
  const all = exteriorWallBodies.flat();
  if (all.length === 0) return [];
  const { min, max } = boundingBox(all);
  return [
    { x: min.x, y: min.y },
    { x: max.x, y: min.y },
    { x: max.x, y: max.y },
    { x: min.x, y: max.y },
  ];
}

export interface RegionCandidate {
  polygon: Point[];
  areaMm2: number;
  centroid: Point;
}

/** Subtracts the union of every wall body from the floor outline. */
export function detectRegions(outline: Point[], wallBodies: Point[][]): RegionCandidate[] {
  if (outline.length === 0) return [];

  const outlinePoly: ClipPolygon = [toRing(outline)];
  const wallPolys: ClipPolygon[] = wallBodies
    .filter((b) => b.length >= 3)
    .map((b) => [toRing(b)]);

  const faces = wallPolys.length
    ? polygonClipping.difference(outlinePoly, ...wallPolys)
    : [outlinePoly];

  const candidates: RegionCandidate[] = [];
  for (const poly of faces) {
    const outer = fromRing(poly[0]);
    const areaMm2 = polygonArea(outer);
    if (areaMm2 < MIN_ROOM_AREA_MM2) continue;
    candidates.push({ polygon: outer, areaMm2, centroid: polygonCentroid(outer) });
  }
  return candidates;
}

export interface MatchedRegion extends RegionCandidate {
  regionKey: string;
  name?: string;
  haAreaId?: string;
}

/**
 * Matches newly detected regions to previously known ones by nearest
 * centroid, so a user-assigned name or HA area ID survives a re-solve. See
 * TRD §5.7 "Region key stability."
 */
export function matchRegions(
  candidates: RegionCandidate[],
  previous: RoomMeta[],
): MatchedRegion[] {
  const previousWithCentroid = previous.filter((r) => r.lastCentroid);

  type Pair = { candidateIdx: number; roomIdx: number; dist: number };
  const pairs: Pair[] = [];
  candidates.forEach((c, ci) => {
    previousWithCentroid.forEach((r, ri) => {
      const d = distance(c.centroid, r.lastCentroid!);
      if (d <= REGION_MATCH_CAP_MM) pairs.push({ candidateIdx: ci, roomIdx: ri, dist: d });
    });
  });
  pairs.sort((a, b) => a.dist - b.dist);

  const matchedCandidate = new Map<number, RoomMeta>();
  const usedRooms = new Set<number>();
  for (const pair of pairs) {
    if (matchedCandidate.has(pair.candidateIdx)) continue;
    const room = previousWithCentroid[pair.roomIdx];
    if (usedRooms.has(previous.indexOf(room))) continue;
    matchedCandidate.set(pair.candidateIdx, room);
    usedRooms.add(previous.indexOf(room));
  }

  return candidates.map((c, ci) => {
    const match = matchedCandidate.get(ci);
    if (match) {
      return { ...c, regionKey: match.regionKey, name: match.name, haAreaId: match.haAreaId };
    }
    return { ...c, regionKey: newId() };
  });
}

/**
 * Produces the RoomMeta list to persist after a solve: matched rooms keep
 * their key with an updated centroid, previously-known rooms not present
 * this time are retained as orphans (never silently dropped), and new
 * regions get a fresh entry.
 */
export function reconcileRoomMeta(previous: RoomMeta[], matched: MatchedRegion[]): RoomMeta[] {
  const seenKeys = new Set(matched.map((m) => m.regionKey));
  const next: RoomMeta[] = matched.map((m) => ({
    regionKey: m.regionKey,
    name: m.name,
    haAreaId: m.haAreaId,
    orphaned: false,
    lastCentroid: m.centroid,
  }));
  for (const old of previous) {
    if (!seenKeys.has(old.regionKey)) {
      next.push({ ...old, orphaned: true });
    }
  }
  return next;
}

export function stableRegionKeyIds(rooms: RoomMeta[]): Id[] {
  return rooms.map((r) => r.regionKey);
}
