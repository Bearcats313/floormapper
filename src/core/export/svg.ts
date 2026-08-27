// SVG export. See docs/floorplan-builder-trd.md §7.1.
//
// viewBox is in millimeters (1 SVG user unit = 1mm) with 500mm padding.
// Y is negated at generation time — not via a transform — so the file
// stays readable when opened directly. No <style> block, no CSS classes:
// Home Assistant users restyle by element id.

import type { Floor, Mm, Opening, Point, SolvedFloor, SolvedWall } from '../model';

const PADDING_MM = 500;
const SQ_MM_PER_SQFT = 304.8 * 304.8;
const SQ_MM_PER_SQM = 1_000_000;

function round(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function toSvgPoint(p: Point): [number, number] {
  return [round(p.x), round(-p.y)];
}

function pathFromPolygon(points: Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points.map(toSvgPoint);
  const move = `M ${first[0]},${first[1]}`;
  const lines = rest.map(([x, y]) => `L ${x},${y}`).join(' ');
  return `${move} ${lines} Z`;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeElementId(raw: string): string {
  let s = raw.toLowerCase();
  s = s.replace(/[\s-]+/g, '_');
  s = s.replace(/[^a-z0-9_]/g, '');
  if (s.length === 0) s = 'room';
  if (/^[0-9]/.test(s)) s = `room_${s}`;
  return s;
}

/** Applies the TRD's sanitization rule and resolves collisions with a numeric suffix. */
export function uniqueSanitizedIds(rawIds: string[]): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  for (const raw of rawIds) {
    let candidate = sanitizeElementId(raw);
    if (used.has(candidate)) {
      let n = 2;
      while (used.has(`${candidate}_${n}`)) n++;
      candidate = `${candidate}_${n}`;
    }
    used.add(candidate);
    out.push(candidate);
  }
  return out;
}

/** Thickens a two-point "free wall" segment into a rectangle for rendering. */
function thickenSegment(a: Point, b: Point, thickness: Mm): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (thickness / 2);
  const ny = (dx / len) * (thickness / 2);
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

function wallRenderPolygon(wall: SolvedWall): Point[] {
  if (wall.body.length >= 3) return wall.body;
  if (wall.a && wall.b) return thickenSegment(wall.a, wall.b, wall.thickness);
  return [];
}

function openingMarker(opening: Opening, wall: SolvedWall): Point[] | null {
  if (wall.body.length < 3) return null;
  const half = opening.width / 2;
  const center = opening.distanceFromStart;
  if (wall.axis === 'NS') {
    const y0 = center - half;
    const y1 = center + half;
    const xs = wall.body.map((p) => p.x);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  if (wall.axis === 'EW') {
    const x0 = center - half;
    const x1 = center + half;
    const ys = wall.body.map((p) => p.y);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  return null;
}

export interface SvgExportOptions {
  includeDimensions?: boolean;
  roomFill?: string;
  roomFillOpacity?: number;
}

export function exportSvg(
  floor: Floor,
  solved: SolvedFloor,
  opts: SvgExportOptions = {},
): string {
  const fill = opts.roomFill ?? '#ffffff';
  const fillOpacity = opts.roomFillOpacity ?? 1;

  const bounds = solved.bounds;
  const svgXMin = bounds.min.x - PADDING_MM;
  const svgYMin = -bounds.max.y - PADDING_MM;
  const width = bounds.max.x - bounds.min.x + PADDING_MM * 2;
  const height = bounds.max.y - bounds.min.y + PADDING_MM * 2;

  const rawIds = solved.rooms.map((r, i) => r.haAreaId || r.name || `room_${i + 1}`);
  const ids = uniqueSanitizedIds(rawIds);

  const roomPaths = solved.rooms
    .map((room, i) => {
      const sqft = round(room.areaMm2 / SQ_MM_PER_SQFT, 2);
      const sqm = round(room.areaMm2 / SQ_MM_PER_SQM, 2);
      const d = pathFromPolygon(room.polygon);
      const label = room.name ? ` data-name="${xmlEscape(room.name)}"` : '';
      return `    <path id="${ids[i]}" d="${d}" fill="${fill}" fill-opacity="${fillOpacity}" data-area-sqft="${sqft}" data-area-m2="${sqm}"${label} />`;
    })
    .join('\n');

  const wallPaths = solved.walls
    .map((wall) => {
      const poly = wallRenderPolygon(wall);
      if (poly.length < 3) return '';
      const d = pathFromPolygon(poly);
      return `    <path id="wall_${wall.id}" d="${d}" fill="#333333" fill-opacity="1" />`;
    })
    .filter(Boolean)
    .join('\n');

  const wallById = new Map(solved.walls.map((w) => [w.id, w]));
  const openingPaths = floor.openings
    .map((opening) => {
      const wall = wallById.get(opening.wallId);
      if (!wall) return '';
      const poly = openingMarker(opening, wall);
      if (!poly) return '';
      const d = pathFromPolygon(poly);
      return `    <path id="opening_${opening.id}" d="${d}" fill="#ffffff" fill-opacity="1" data-opening-type="${opening.type}" />`;
    })
    .filter(Boolean)
    .join('\n');

  const dimensionPaths = opts.includeDimensions ? buildDimensions(solved) : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(svgXMin)} ${round(svgYMin)} ${round(width)} ${round(height)}">
  <g id="rooms">
${roomPaths}
  </g>
  <g id="walls">
${wallPaths}
  </g>
  <g id="openings">
${openingPaths}
  </g>
  <g id="dimensions">
${dimensionPaths}
  </g>
</svg>
`;
}

function buildDimensions(solved: SolvedFloor): string {
  const exterior = solved.walls.filter((w) => w.isExterior);
  const ns = exterior.filter((w) => w.axis === 'NS').map((w) => w.offset);
  const ew = exterior.filter((w) => w.axis === 'EW').map((w) => w.offset);
  if (ns.length < 2 || ew.length < 2) return '';

  const xMin = Math.min(...ns);
  const xMax = Math.max(...ns);
  const yMin = Math.min(...ew);
  const yMax = Math.max(...ew);

  const widthMm = round(xMax - xMin, 0);
  const depthMm = round(yMax - yMin, 0);
  const dimY = -(yMin - PADDING_MM / 2);
  const dimX = xMin - PADDING_MM / 2;

  return [
    `    <line x1="${round(xMin)}" y1="${round(dimY)}" x2="${round(xMax)}" y2="${round(dimY)}" stroke="#666666" stroke-width="10" />`,
    `    <text x="${round((xMin + xMax) / 2)}" y="${round(dimY - 20)}" font-size="150" text-anchor="middle">${widthMm}mm</text>`,
    `    <line x1="${round(dimX)}" y1="${round(-yMin)}" x2="${round(dimX)}" y2="${round(-yMax)}" stroke="#666666" stroke-width="10" />`,
    `    <text x="${round(dimX - 20)}" y="${round(-(yMin + yMax) / 2)}" font-size="150" text-anchor="middle">${depthMm}mm</text>`,
  ].join('\n');
}
