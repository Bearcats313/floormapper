import { describe, expect, it } from 'vitest';
import { solveStationPosition } from './stations';
import { createFloor, createOriginStation, newId, type Floor, type PerpShot, type Station } from '../model';

function wallLookup(map: Record<string, { axis: 'NS' | 'EW'; offset: number }>) {
  return { get: (id: string) => map[id] };
}

function perp(overrides: Partial<PerpShot> & Pick<PerpShot, 'direction' | 'targetWallId'>): PerpShot {
  return {
    id: newId(),
    kind: 'perp',
    stationId: 'stationX',
    distance: 1000,
    sweptMin: true,
    intent: 'exterior',
    takenAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('solveStationPosition — twoWalls fix, four direction combinations', () => {
  const wallX = 'wallNS';
  const wallY = 'wallEW';
  const lookup = wallLookup({ [wallX]: { axis: 'NS', offset: 5000 }, [wallY]: { axis: 'EW', offset: 3000 } });

  it.each([
    ['E', 'N', 5000 - 1000, 3000 - 1000],
    ['E', 'S', 5000 - 1000, 3000 + 1000],
    ['W', 'N', 5000 + 1000, 3000 - 1000],
    ['W', 'S', 5000 + 1000, 3000 + 1000],
  ] as const)('direction pair (%s, %s)', (dirX, dirY, expectedX, expectedY) => {
    const obsX = perp({ direction: dirX, targetWallId: wallX, distance: 1000 });
    const obsY = perp({ direction: dirY, targetWallId: wallY, distance: 1000 });
    const floor: Floor = { ...createFloor('F'), observations: [obsX, obsY] };
    const station: Station = {
      id: 's2',
      label: 'S2',
      fix: { kind: 'twoWalls', obsXId: obsX.id, obsYId: obsY.id },
    };

    const result = solveStationPosition(station, floor, lookup);
    expect(result.problem).toBeUndefined();
    expect(result.position!.x).toBeCloseTo(expectedX, 6);
    expect(result.position!.y).toBeCloseTo(expectedY, 6);
  });

  it('rejects two same-axis shots', () => {
    const obsX = perp({ direction: 'E', targetWallId: wallX, distance: 1000 });
    const obsX2 = perp({ direction: 'W', targetWallId: wallX, distance: 500 });
    const floor: Floor = { ...createFloor('F'), observations: [obsX, obsX2] };
    const station: Station = {
      id: 's2',
      label: 'S2',
      fix: { kind: 'twoWalls', obsXId: obsX.id, obsYId: obsX2.id },
    };
    const result = solveStationPosition(station, floor, lookup);
    expect(result.problem).toBeDefined();
    expect(result.position).toBeUndefined();
  });
});

describe('solveStationPosition — origin and manual', () => {
  it('origin is (0,0)', () => {
    const station = createOriginStation();
    const floor = createFloor('F');
    const result = solveStationPosition(station, floor, wallLookup({}));
    expect(result.position).toEqual({ x: 0, y: 0 });
  });

  it('manual uses the given position directly', () => {
    const station: Station = { id: 's', label: 'S', fix: { kind: 'manual', position: { x: 42, y: -7 } } };
    const floor = createFloor('F');
    const result = solveStationPosition(station, floor, wallLookup({}));
    expect(result.position).toEqual({ x: 42, y: -7 });
  });
});
