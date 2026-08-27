// Station position solve. See docs/floorplan-builder-trd.md §5.2.

import type { Floor, Observation, PerpShot, Point, Problem, Station } from '../model';

export interface WallOffsetLookup {
  get(wallId: string): { axis: 'NS' | 'EW' | 'free'; offset: number } | undefined;
}

export function correctedDistance(distance: number, referenceOffset: number): number {
  return distance + referenceOffset;
}

export interface StationSolveResult {
  position?: Point;
  problem?: Problem;
}

function findObs(floor: Floor, id: string): Observation | undefined {
  return floor.observations.find((o) => o.id === id);
}

export function solveStationPosition(
  station: Station,
  floor: Floor,
  wallOffsets: WallOffsetLookup,
): StationSolveResult {
  const fix = station.fix;

  if (fix.kind === 'origin') {
    return { position: { x: 0, y: 0 } };
  }

  if (fix.kind === 'manual') {
    return { position: fix.position };
  }

  // twoWalls
  const obsX = findObs(floor, fix.obsXId);
  const obsY = findObs(floor, fix.obsYId);

  if (!obsX || obsX.kind !== 'perp') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": obsXId does not reference a valid perpendicular shot`,
        stationIds: [station.id],
      },
    };
  }
  if (!obsY || obsY.kind !== 'perp') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": obsYId does not reference a valid perpendicular shot`,
        stationIds: [station.id],
      },
    };
  }

  if (obsX.direction !== 'E' && obsX.direction !== 'W') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": obsXId must face E or W (got ${obsX.direction})`,
        stationIds: [station.id],
        obsIds: [obsX.id],
      },
    };
  }
  if (obsY.direction !== 'N' && obsY.direction !== 'S') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": obsYId must face N or S (got ${obsY.direction})`,
        stationIds: [station.id],
        obsIds: [obsY.id],
      },
    };
  }

  if (!obsX.targetWallId || !obsY.targetWallId) {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": both shots must target a resolved wall`,
        stationIds: [station.id],
      },
    };
  }

  const wallX = wallOffsets.get(obsX.targetWallId);
  const wallY = wallOffsets.get(obsY.targetWallId);

  if (!wallX || wallX.axis !== 'NS') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": X-fixing wall is missing an axis is missing or is not a north-south wall`,
        stationIds: [station.id],
        wallIds: obsX.targetWallId ? [obsX.targetWallId] : [],
      },
    };
  }
  if (!wallY || wallY.axis !== 'EW') {
    return {
      problem: {
        kind: 'unresolvableStation',
        message: `Station "${station.label}": Y-fixing wall is missing or is not an east-west wall — the app rejects two same-axis shots`,
        stationIds: [station.id],
        wallIds: obsY.targetWallId ? [obsY.targetWallId] : [],
      },
    };
  }

  const dX = correctedDistance((obsX as PerpShot).distance, floor.referenceOffset);
  const dY = correctedDistance((obsY as PerpShot).distance, floor.referenceOffset);

  const x = obsX.direction === 'E' ? wallX.offset - dX : wallX.offset + dX;
  const y = obsY.direction === 'N' ? wallY.offset - dY : wallY.offset + dY;

  return { position: { x, y } };
}
