import { describe, expect, it } from 'vitest';
import { solve } from './index';
import { createFloor, createOriginStation, newId, type Floor, type PerpShot } from '../model';
import { polygonArea } from '../geometry';

// TRD §10 Golden Fixture:
// A 40'0" x 30'0" rectangle with one north-south partition 18'0" from the
// west wall.
//   Station 1 at origin. Shots: W 5'0", E 35'0", S 10'0", N 20'0".
//   Second E shot from station 1: 13'0", flagged interior.
//   Expected: exterior walls at x = -1524.0 and x = 10668.0,
//             y = -3048.0 and y = 6096.0; partition at x = 3962.4.
//   Expected rooms: two, of areas 18'x30' and 21'6"x30' given a 4.5"
//   partition thickness. Assert the areas sum to the interior area minus
//   the partition body.
//
// Note: 40ft - 18ft - 4.5in = 21'7.5", not 21'6" as literally printed in
// the TRD — the arithmetic doesn't reconcile to 21'6" under any reading of
// the stated inputs, so we assert the internally-consistent figure and the
// sum-of-areas invariant the TRD itself calls out as the real check.
const FT = 304.8;
const IN = 25.4;

function buildGoldenFloor(): { floor: Floor; wallIds: Record<string, string> } {
  const floor = createFloor('Main Floor');
  const s1 = createOriginStation('S1');
  floor.stations.push(s1);

  const wallIds = {
    east: newId(),
    west: newId(),
    south: newId(),
    north: newId(),
    partition: newId(),
  };

  const mkPerp = (
    direction: PerpShot['direction'],
    feet: number,
    targetWallId: string,
    intent: PerpShot['intent'] = 'exterior',
  ): PerpShot => ({
    id: newId(),
    kind: 'perp',
    stationId: s1.id,
    direction,
    distance: feet * FT,
    sweptMin: true,
    targetWallId,
    intent,
    takenAt: new Date(2026, 0, 1, 0, 0, feet).toISOString(),
  });

  floor.observations.push(
    mkPerp('W', 5, wallIds.west),
    mkPerp('E', 35, wallIds.east),
    mkPerp('S', 10, wallIds.south),
    mkPerp('N', 20, wallIds.north),
    mkPerp('E', 13, wallIds.partition, 'interior'),
  );

  return { floor, wallIds };
}

describe('golden fixture — 40x30 rectangle with one partition', () => {
  it('solves exterior wall and partition offsets exactly', () => {
    const { floor, wallIds } = buildGoldenFloor();
    const solved = solve(floor);

    expect(solved.problems).toHaveLength(0);

    const byId = new Map(solved.walls.map((w) => [w.id, w]));
    expect(byId.get(wallIds.west)!.offset).toBeCloseTo(-1524.0, 6);
    expect(byId.get(wallIds.east)!.offset).toBeCloseTo(10668.0, 6);
    expect(byId.get(wallIds.south)!.offset).toBeCloseTo(-3048.0, 6);
    expect(byId.get(wallIds.north)!.offset).toBeCloseTo(6096.0, 6);
    expect(byId.get(wallIds.partition)!.offset).toBeCloseTo(3962.4, 6);

    expect(byId.get(wallIds.west)!.isExterior).toBe(true);
    expect(byId.get(wallIds.east)!.isExterior).toBe(true);
    expect(byId.get(wallIds.south)!.isExterior).toBe(true);
    expect(byId.get(wallIds.north)!.isExterior).toBe(true);
    expect(byId.get(wallIds.partition)!.isExterior).toBe(false);
  });

  it('extends the exterior shell and partition to the full building envelope', () => {
    const { floor, wallIds } = buildGoldenFloor();
    const solved = solve(floor);
    const byId = new Map(solved.walls.map((w) => [w.id, w]));

    // Exterior NS walls span the full north-south extent.
    for (const id of [wallIds.west, wallIds.east, wallIds.partition]) {
      const w = byId.get(id)!;
      expect(w.extentStart).toBeCloseTo(-3048.0, 6);
      expect(w.extentEnd).toBeCloseTo(6096.0, 6);
    }
    // Exterior EW walls span the full east-west extent.
    for (const id of [wallIds.south, wallIds.north]) {
      const w = byId.get(id)!;
      expect(w.extentStart).toBeCloseTo(-1524.0, 6);
      expect(w.extentEnd).toBeCloseTo(10668.0, 6);
    }
  });

  it('detects exactly two rooms whose areas sum to interior area minus the partition body', () => {
    const { floor } = buildGoldenFloor();
    const solved = solve(floor);

    expect(solved.rooms).toHaveLength(2);

    const interiorWidth = 10668.0 - -1524.0; // 40'
    const interiorDepth = 6096.0 - -3048.0; // 30'
    const interiorArea = interiorWidth * interiorDepth;
    const partitionThickness = 4.5 * IN;
    const partitionBodyArea = partitionThickness * interiorDepth;

    const totalRoomArea = solved.rooms.reduce((s, r) => s + r.areaMm2, 0);
    expect(totalRoomArea).toBeCloseTo(interiorArea - partitionBodyArea, 0);

    const westRoomWidth = 18 * FT; // exactly, per the fixture's shot values
    const eastRoomWidth = interiorWidth - westRoomWidth - partitionThickness;

    const areas = solved.rooms.map((r) => r.areaMm2).sort((a, b) => a - b);
    expect(Math.min(...areas)).toBeCloseTo(Math.min(westRoomWidth, eastRoomWidth) * interiorDepth, -1);
    expect(Math.max(...areas)).toBeCloseTo(Math.max(westRoomWidth, eastRoomWidth) * interiorDepth, -1);

    for (const room of solved.rooms) {
      expect(polygonArea(room.polygon)).toBeCloseTo(room.areaMm2, 6);
    }
  });
});
