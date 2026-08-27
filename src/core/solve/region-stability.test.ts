import { describe, expect, it } from 'vitest';
import { solve } from './index';
import { reconcileRoomMeta } from './regions';
import { createFloor, createOriginStation, newId, type Floor, type PerpShot } from '../model';

const FT = 304.8;

function buildTwoRoomFloor(): { floor: Floor; wallIds: Record<string, string> } {
  const floor = createFloor('Main Floor');
  const s1 = createOriginStation('S1');
  floor.stations.push(s1);
  const wallIds = { east: newId(), west: newId(), south: newId(), north: newId(), partition: newId() };

  const mkPerp = (direction: PerpShot['direction'], feet: number, targetWallId: string): PerpShot => ({
    id: newId(),
    kind: 'perp',
    stationId: s1.id,
    direction,
    distance: feet * FT,
    sweptMin: true,
    targetWallId,
    intent: 'exterior',
    takenAt: new Date(2026, 0, 1, 0, 0, feet).toISOString(),
  });

  floor.observations.push(
    mkPerp('W', 5, wallIds.west),
    mkPerp('E', 35, wallIds.east),
    mkPerp('S', 10, wallIds.south),
    mkPerp('N', 20, wallIds.north),
    mkPerp('E', 13, wallIds.partition),
  );
  return { floor, wallIds };
}

describe('region key stability', () => {
  it('keeps a room name on the same region after renaming and re-solving with an unrelated edit', () => {
    const { floor } = buildTwoRoomFloor();

    const firstSolve = solve(floor);
    expect(firstSolve.rooms).toHaveLength(2);

    // Persist RoomMeta as the store would after the first solve.
    floor.rooms = firstSolve.rooms.map((r) => ({
      regionKey: r.regionKey,
      name: undefined,
      haAreaId: undefined,
      orphaned: false,
      lastCentroid: r.centroid,
    }));

    // User renames the west room (lower x centroid).
    const westRoom = [...firstSolve.rooms].sort((a, b) => a.centroid.x - b.centroid.x)[0];
    const meta = floor.rooms.find((r) => r.regionKey === westRoom.regionKey)!;
    meta.name = 'Living Room';

    // Unrelated edit: nudge the north shot's distance slightly (still valid).
    const northObs = floor.observations.find((o) => o.kind === 'perp' && o.direction === 'N')!;
    (northObs as PerpShot).distance += 10;

    const secondSolve = solve(floor);
    expect(secondSolve.rooms).toHaveLength(2);

    const renamedRoom = secondSolve.rooms.find((r) => r.regionKey === westRoom.regionKey);
    expect(renamedRoom).toBeDefined();
    expect(renamedRoom!.name).toBe('Living Room');
  });

  it('marks a room orphaned in RoomMeta rather than silently dropping it when it disappears', () => {
    const { floor } = buildTwoRoomFloor();
    const firstSolve = solve(floor);
    floor.rooms = firstSolve.rooms.map((r) => ({
      regionKey: r.regionKey,
      name: 'Some Room',
      orphaned: false,
      lastCentroid: r.centroid,
    }));

    // Remove the partition entirely by editing it out (drop its observation),
    // merging the two rooms into one — one of the two old region keys can no
    // longer be matched.
    floor.observations = floor.observations.filter(
      (o) => !(o.kind === 'perp' && o.direction === 'E' && o.distance < 20 * FT),
    );

    const secondSolve = solve(floor);
    expect(secondSolve.rooms).toHaveLength(1);

    const reconciled = reconcileRoomMeta(floor.rooms, secondSolve.rooms);
    const orphans = reconciled.filter((r) => r.orphaned);
    // The merge means neither old centroid matches the new merged room, so
    // both old keys are retained as orphans — never silently dropped.
    expect(orphans.length).toBe(2);
    expect(orphans.every((o) => o.name === 'Some Room')).toBe(true);
  });
});
