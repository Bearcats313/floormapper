import { describe, expect, it } from 'vitest';
import { buildDependencyGraph, parseNode, topoSort } from './order';
import { createFloor, newId, type Floor, type PerpShot, type Station } from '../model';

function perp(stationId: string, direction: PerpShot['direction'], targetWallId: string): PerpShot {
  return {
    id: newId(),
    kind: 'perp',
    stationId,
    direction,
    distance: 1000,
    sweptMin: true,
    targetWallId,
    intent: 'exterior',
    takenAt: new Date().toISOString(),
  };
}

/** Builds a chain: s1 (origin) creates walls, s2 fixes off them and creates
 * more walls, s3 fixes off those, and so on for `count` stations total. */
function buildChain(count: number): Floor {
  const floor = createFloor('F');
  const stations: Station[] = [{ id: 's1', label: 'S1', fix: { kind: 'origin' } }];
  let prevWallX = `w1x`;
  let prevWallY = `w1y`;
  floor.observations.push(perp('s1', 'E', prevWallX), perp('s1', 'S', prevWallY));

  for (let i = 2; i <= count; i++) {
    const sid = `s${i}`;
    const obsX = perp(sid, 'W', prevWallX);
    const obsY = perp(sid, 'N', prevWallY);
    floor.observations.push(obsX, obsY);
    stations.push({ id: sid, label: sid, fix: { kind: 'twoWalls', obsXId: obsX.id, obsYId: obsY.id } });

    prevWallX = `w${i}x`;
    prevWallY = `w${i}y`;
    if (i < count) {
      floor.observations.push(perp(sid, 'E', prevWallX), perp(sid, 'S', prevWallY));
    }
  }
  floor.stations.push(...stations);
  return floor;
}

describe('dependency ordering', () => {
  it('produces a valid order for a chain of five stations', () => {
    const floor = buildChain(5);
    const graph = buildDependencyGraph(floor);
    const result = topoSort(graph);
    expect(result.cycle).toBeUndefined();

    const indexOf = new Map(result.order.map((n, i) => [n, i]));
    for (const [node, deps] of graph.deps) {
      for (const dep of deps) {
        expect(indexOf.get(dep)!).toBeLessThan(indexOf.get(node)!);
      }
    }
  });

  it('detects a deliberately constructed cycle', () => {
    const floor = createFloor('F');
    // Station A is fixed off wall W1, which is only ever shot from station
    // B; station B is fixed off wall W2, which is only ever shot from
    // station A. A -> W1 -> B -> W2 -> A is a cycle.
    const obsAX = perp('B', 'E', 'W1');
    const obsAY = perp('B', 'S', 'W1b');
    const obsBX = perp('A', 'W', 'W2');
    const obsBY = perp('A', 'N', 'W2b');

    floor.observations.push(obsAX, obsAY, obsBX, obsBY);
    floor.stations.push(
      { id: 'A', label: 'A', fix: { kind: 'twoWalls', obsXId: obsAX.id, obsYId: obsAY.id } },
      { id: 'B', label: 'B', fix: { kind: 'twoWalls', obsXId: obsBX.id, obsYId: obsBY.id } },
    );

    const graph = buildDependencyGraph(floor);
    const result = topoSort(graph);
    expect(result.cycle).toBeDefined();
    const kinds = result.cycle!.map((n) => parseNode(n).type);
    expect(kinds).toContain('station');
    expect(kinds).toContain('wall');
  });
});
