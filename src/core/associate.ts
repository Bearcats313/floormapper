// Capture-time shot-to-wall association. See docs/floorplan-builder-trd.md §5.4.
//
// Association happens once, at capture time, and is then frozen into
// targetWallId so re-solving stays deterministic. Pure and testable: given
// the current solved geometry and a proposed shot, decide whether it
// extends an existing wall, creates a new one, or needs the user to choose.

import type { Direction, Floor, Id, Mm, SolvedFloor } from './model';
import { ASSOC_TOLERANCE } from './model';
import { perpShotOffset } from './solve/walls';

export type AssociationDecision =
  | { action: 'createNew' }
  | { action: 'associate'; wallId: Id; verify: boolean }
  | { action: 'promptAmbiguous'; candidates: Id[] }
  | { action: 'promptInteriorOrCorrection'; existingObsId: Id; defaultChoice: 'interior' };

export function associateShot(
  floor: Floor,
  solved: SolvedFloor,
  stationId: Id,
  direction: Direction,
  distanceMm: Mm,
): AssociationDecision {
  // Rule: a shorter reading in a direction already shot from this station
  // is presumptively an interior wall, not a correction — but we still ask,
  // defaulting to "interior wall" (TRD §5.4).
  const existingSameDirection = floor.observations.find(
    (o) => o.kind === 'perp' && o.stationId === stationId && o.direction === direction,
  );
  if (
    existingSameDirection &&
    existingSameDirection.kind === 'perp' &&
    distanceMm < existingSameDirection.distance - ASSOC_TOLERANCE
  ) {
    return { action: 'promptInteriorOrCorrection', existingObsId: existingSameDirection.id, defaultChoice: 'interior' };
  }

  const stationPos = solved.stations.get(stationId);
  if (!stationPos) return { action: 'createNew' };

  const d = distanceMm + floor.referenceOffset;
  const { axis, offset: candidateOffset } = perpShotOffset(direction, stationPos, d);

  const matches = solved.walls.filter(
    (w) => w.axis === axis && Math.abs(w.offset - candidateOffset) <= ASSOC_TOLERANCE,
  );

  if (matches.length === 0) return { action: 'createNew' };
  if (matches.length > 1) return { action: 'promptAmbiguous', candidates: matches.map((w) => w.id) };

  const wall = matches[0];
  const shotFromOtherStation = floor.observations.some(
    (o) => o.kind === 'perp' && o.targetWallId === wall.id && o.stationId !== stationId,
  );
  return { action: 'associate', wallId: wall.id, verify: shotFromOtherStation };
}
