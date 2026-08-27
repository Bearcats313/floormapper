// TRD §7.1: "Add a Playwright test that loads the exported file directly."
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportSvg } from '../src/core/export/svg';
import { solve } from '../src/core/solve';
import { createFloor, createOriginStation, newId, type PerpShot } from '../src/core/model';

const FT = 304.8;

function buildGoldenFloor() {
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
  return floor;
}

test('exported SVG opens in a browser with no console errors', async ({ page }) => {
  const floor = buildGoldenFloor();
  const solved = solve(floor);
  const svg = exportSvg(floor, solved);

  const dir = mkdtempSync(join(tmpdir(), 'floormapper-e2e-'));
  const filePath = join(dir, 'golden-fixture.svg');
  writeFileSync(filePath, svg, 'utf-8');

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(pathToFileURL(filePath).toString());

  expect(errors).toEqual([]);

  const roomIds = await page.locator('#rooms path').evaluateAll((els) => els.map((el) => el.id));
  expect(roomIds.length).toBe(2);
  for (const id of roomIds) {
    expect(id).toMatch(/^[a-z0-9_]+$/);
  }
  expect(new Set(roomIds).size).toBe(roomIds.length);
});
