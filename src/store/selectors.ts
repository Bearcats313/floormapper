// Solved geometry as a derived selector — never stored, always recomputed
// from the observation log. Memoized by floor object identity so an
// unrelated store update doesn't force a re-solve.

import { useMemo } from 'react';
import { solve } from '../core/solve';
import type { Floor, Id, Project, SolvedFloor } from '../core/model';
import { reconcileRoomMeta } from '../core/solve/regions';
import { useProjectStore } from './project';

const cache = new WeakMap<Floor, SolvedFloor>();

export function selectSolvedFloor(project: Project, floor: Floor): SolvedFloor {
  const cached = cache.get(floor);
  if (cached) return cached;
  const solved = solve(floor, project.defaultWallThickness);
  cache.set(floor, solved);
  return solved;
}

export function useSolvedFloor(floorId: Id | null): SolvedFloor | null {
  const project = useProjectStore((s) => s.project);
  const floor = project?.floors.find((f) => f.id === floorId) ?? null;

  return useMemo(() => {
    if (!project || !floor) return null;
    return selectSolvedFloor(project, floor);
  }, [project, floor]);
}

export function useActiveFloor(): Floor | null {
  const project = useProjectStore((s) => s.project);
  const activeFloorId = useProjectStore((s) => s.activeFloorId);
  return project?.floors.find((f) => f.id === activeFloorId) ?? null;
}

function roomMetaKey(rooms: { regionKey: string; name?: string; haAreaId?: string; orphaned?: boolean }[]): string {
  return rooms
    .map((r) => `${r.regionKey}|${r.name ?? ''}|${r.haAreaId ?? ''}|${r.orphaned ?? false}`)
    .sort()
    .join(';');
}

/**
 * Reconciles RoomMeta after a solve (matched regions keep their key,
 * disappeared ones become orphans, per TRD §5.7) and persists it back onto
 * the floor. Call this after acting on a fresh solve, not during render.
 *
 * Skips the store write when the reconciled result is unchanged — solving
 * again produces a new Floor object reference (immer), which would
 * otherwise re-trigger this on every render in a loop.
 */
export function reconcileAndPersistRoomMeta(floorId: Id, floor: Floor, solved: SolvedFloor) {
  const next = reconcileRoomMeta(floor.rooms, solved.rooms);
  if (roomMetaKey(next) === roomMetaKey(floor.rooms)) return;
  useProjectStore.getState().replaceRoomMeta(floorId, next);
}
