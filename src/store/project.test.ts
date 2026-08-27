import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from './project';
import { newId, type PerpShot } from '../core/model';

describe('useProjectStore', () => {
  beforeEach(() => {
    useProjectStore.setState({ project: null, activeFloorId: null, past: [], future: [] });
  });

  it('creates a project with one floor and an origin station', () => {
    useProjectStore.getState().newProject('Test House');
    const { project, activeFloorId } = useProjectStore.getState();
    expect(project?.floors).toHaveLength(1);
    expect(project?.floors[0].stations[0].fix.kind).toBe('origin');
    expect(activeFloorId).toBe(project?.floors[0].id);
  });

  it('records observations and supports undo/redo', () => {
    useProjectStore.getState().newProject('Test House');
    const floorId = useProjectStore.getState().activeFloorId!;
    const stationId = useProjectStore.getState().project!.floors[0].stations[0].id;

    const obs: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId,
      direction: 'E',
      distance: 1000,
      sweptMin: true,
      targetWallId: newId(),
      intent: 'exterior',
      takenAt: new Date().toISOString(),
    };
    useProjectStore.getState().addObservation(floorId, obs);
    expect(useProjectStore.getState().project!.floors[0].observations).toHaveLength(1);

    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project!.floors[0].observations).toHaveLength(0);

    useProjectStore.getState().redo();
    expect(useProjectStore.getState().project!.floors[0].observations).toHaveLength(1);
  });

  it('persists every observation edit immediately (no async gap)', () => {
    useProjectStore.getState().newProject('Test House');
    const floorId = useProjectStore.getState().activeFloorId!;
    const stationId = useProjectStore.getState().project!.floors[0].stations[0].id;
    const obs: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId,
      direction: 'E',
      distance: 1000,
      sweptMin: true,
      targetWallId: newId(),
      intent: 'exterior',
      takenAt: new Date().toISOString(),
    };
    useProjectStore.getState().addObservation(floorId, obs);
    useProjectStore.getState().updateObservation(floorId, obs.id, { distance: 2000 });
    const updated = useProjectStore.getState().project!.floors[0].observations[0] as PerpShot;
    expect(updated.distance).toBe(2000);
  });
});
