import { describe, expect, it } from 'vitest';
import { exportFloorJson } from './json';
import { solve } from '../solve';
import { createFloor, createOriginStation, createProject, newId, type PerpShot } from '../model';

const FT = 304.8;

describe('exportFloorJson', () => {
  it('reports every length as both mm and a formatted string in project units', () => {
    const project = createProject('Test House', 'imperial');
    const floor = createFloor('Main');
    project.floors.push(floor);
    const s1 = createOriginStation('S1');
    floor.stations.push(s1);

    const obs: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId: s1.id,
      direction: 'E',
      distance: 10 * FT,
      sweptMin: true,
      targetWallId: newId(),
      intent: 'exterior',
      takenAt: new Date().toISOString(),
    };
    floor.observations.push(obs);

    const solved = solve(floor, project.defaultWallThickness);
    const json = exportFloorJson(project, floor, solved);

    expect(json.walls).toHaveLength(1);
    const wall = json.walls[0];
    expect(wall.measuredFaceOffset.mm).toBeCloseTo(10 * FT, 6);
    expect(wall.measuredFaceOffset.formatted).toMatch(/'/); // imperial format
    expect(typeof wall.thickness.mm).toBe('number');
    expect(typeof wall.thickness.formatted).toBe('string');
  });
});
