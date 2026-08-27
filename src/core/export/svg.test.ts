import { DOMParser } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { exportSvg, sanitizeElementId, uniqueSanitizedIds } from './svg';
import { solve } from '../solve';
import { createFloor, createOriginStation, newId, type Floor, type PerpShot } from '../model';

const FT = 304.8;

function buildTwoRoomFloor(): Floor {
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

  const firstSolve = solve(floor);
  const [roomA, roomB] = [...firstSolve.rooms].sort((a, b) => a.centroid.x - b.centroid.x);
  floor.rooms = [
    { regionKey: roomA.regionKey, name: 'kitchen', lastCentroid: roomA.centroid },
    { regionKey: roomB.regionKey, name: 'foyer', lastCentroid: roomB.centroid },
  ];

  return floor;
}

describe('exportSvg', () => {
  it('produces well-formed XML with no parser errors', () => {
    const floor = buildTwoRoomFloor();
    const solved = solve(floor);
    const svg = exportSvg(floor, solved);

    let errorText = '';
    const parser = new DOMParser({
      onError: (_level: string, msg: string) => {
        errorText += msg;
      },
    });
    const doc = parser.parseFromString(svg, 'application/xml');
    expect(errorText).toBe('');
    expect(doc.documentElement?.tagName).toBe('svg');
  });

  it('gives every room a path id matching ^[a-z0-9_]+$, unique, from the room name', () => {
    const floor = buildTwoRoomFloor();
    const solved = solve(floor);
    const svg = exportSvg(floor, solved);

    expect(svg).toContain('<path id="kitchen"');
    expect(svg).toContain('<path id="foyer"');

    const ids = [...svg.matchAll(/<path id="([^"]+)"/g)].map((m) => m[1]);
    const roomIds = ids.filter((id) => !id.startsWith('wall_') && !id.startsWith('opening_'));
    for (const id of roomIds) {
      expect(id).toMatch(/^[a-z0-9_]+$/);
    }
    expect(new Set(roomIds).size).toBe(roomIds.length);
  });

  it('has the four top-level groups in order: rooms, walls, openings, dimensions', () => {
    const floor = buildTwoRoomFloor();
    const solved = solve(floor);
    const svg = exportSvg(floor, solved);

    const order = [...svg.matchAll(/<g id="(\w+)">/g)].map((m) => m[1]);
    expect(order).toEqual(['rooms', 'walls', 'openings', 'dimensions']);
  });

  it('uses a millimeter viewBox with 500mm padding and no root transform', () => {
    const floor = buildTwoRoomFloor();
    const solved = solve(floor);
    const svg = exportSvg(floor, solved);

    expect(svg).not.toContain('transform=');
    const viewBoxMatch = svg.match(/viewBox="([^"]+)"/);
    expect(viewBoxMatch).toBeTruthy();
    const [x, y, w, h] = viewBoxMatch![1].split(' ').map(Number);
    expect(x).toBeCloseTo(solved.bounds.min.x - 500, 0);
    expect(w).toBeCloseTo(solved.bounds.max.x - solved.bounds.min.x + 1000, 0);
    expect(y).toBeCloseTo(-solved.bounds.max.y - 500, 0);
    expect(h).toBeCloseTo(solved.bounds.max.y - solved.bounds.min.y + 1000, 0);
  });

  it('leaves the dimensions group empty by default', () => {
    const floor = buildTwoRoomFloor();
    const solved = solve(floor);
    const svg = exportSvg(floor, solved);
    const dimBlock = svg.match(/<g id="dimensions">([\s\S]*?)<\/g>/)![1].trim();
    expect(dimBlock).toBe('');
  });
});

describe('sanitizeElementId / uniqueSanitizedIds', () => {
  it('lowercases, collapses spaces/hyphens to underscore, strips other chars', () => {
    expect(sanitizeElementId('Living Room')).toBe('living_room');
    expect(sanitizeElementId('Kids-Room #2')).toBe('kids_room_2');
  });

  it('prefixes with room_ when the result starts with a digit', () => {
    expect(sanitizeElementId('2nd Floor Hall')).toBe('room_2nd_floor_hall');
  });

  it('resolves collisions with a numeric suffix', () => {
    const ids = uniqueSanitizedIds(['Bedroom', 'Bedroom', 'Bedroom']);
    expect(ids).toEqual(['bedroom', 'bedroom_2', 'bedroom_3']);
  });
});
