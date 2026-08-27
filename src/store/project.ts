// The Zustand store. Holds the ordered observation log (the source of
// truth per the TRD's governing principle); solved geometry is always
// derived, never stored here — see store/selectors.ts.

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import {
  createFloor as makeFloor,
  createOriginStation,
  createProject as makeProject,
  newId,
  type CurvedFeature,
  type Floor,
  type Id,
  type LengthMode,
  type Observation,
  type Opening,
  type Override,
  type Project,
  type RoomMeta,
  type Station,
} from '../core/model';

const MAX_HISTORY = 200;

interface ProjectState {
  project: Project | null;
  activeFloorId: Id | null;
  past: Project[];
  future: Project[];

  newProject: (name: string, units?: LengthMode) => void;
  loadProject: (project: Project) => void;
  setActiveFloor: (floorId: Id) => void;

  addFloor: (name: string, level?: number) => Id;
  addStation: (floorId: Id, station: Station) => void;
  addStationTransfer: (floorId: Id, obsX: Observation, obsY: Observation, station: Station) => void;
  addObservation: (floorId: Id, obs: Observation) => void;
  updateObservation: (floorId: Id, obsId: Id, patch: Partial<Observation>) => void;
  deleteObservation: (floorId: Id, obsId: Id) => void;

  addOverride: (floorId: Id, override: Override) => void;
  updateRoomMeta: (floorId: Id, regionKey: Id, patch: Partial<RoomMeta>) => void;
  replaceRoomMeta: (floorId: Id, rooms: RoomMeta[]) => void;
  addOpening: (floorId: Id, opening: Opening) => void;
  addCurve: (floorId: Id, curve: CurvedFeature) => void;
  setReferenceOffset: (floorId: Id, mm: number) => void;
  setDefaultWallThickness: (mm: number) => void;

  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

function findFloor(project: Project, floorId: Id): Floor | undefined {
  return project.floors.find((f) => f.id === floorId);
}

export const useProjectStore = create<ProjectState>()(
  immer((set, get) => ({
    project: null,
    activeFloorId: null,
    past: [],
    future: [],

    newProject: (name, units = 'imperial') => {
      const project = makeProject(name, units);
      const floor = makeFloor('Main Floor');
      floor.stations.push(createOriginStation());
      project.floors.push(floor);
      set((s) => {
        s.project = project;
        s.activeFloorId = floor.id;
        s.past = [];
        s.future = [];
      });
    },

    loadProject: (project) => {
      set((s) => {
        s.project = project;
        s.activeFloorId = project.floors[0]?.id ?? null;
        s.past = [];
        s.future = [];
      });
    },

    setActiveFloor: (floorId) => {
      set((s) => {
        s.activeFloorId = floorId;
      });
    },

    addFloor: (name, level = 0) => {
      const floor = makeFloor(name, level);
      floor.stations.push(createOriginStation());
      withHistory(set, get, (project) => {
        project.floors.push(floor);
      });
      set((s) => {
        s.activeFloorId = floor.id;
      });
      return floor.id;
    },

    addStationTransfer: (floorId, obsX, obsY, station) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (!floor) return;
        floor.observations.push(obsX, obsY);
        floor.stations.push(station);
      });
    },

    addStation: (floorId, station) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        floor?.stations.push(station);
      });
    },

    addObservation: (floorId, obs) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        floor?.observations.push(obs);
      });
    },

    updateObservation: (floorId, obsId, patch) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (!floor) return;
        const idx = floor.observations.findIndex((o) => o.id === obsId);
        if (idx === -1) return;
        Object.assign(floor.observations[idx], patch);
      });
    },

    deleteObservation: (floorId, obsId) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (!floor) return;
        floor.observations = floor.observations.filter((o) => o.id !== obsId);
      });
    },

    addOverride: (floorId, override) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (!floor) return;
        floor.overrides = floor.overrides.filter((o) => o.wallId !== override.wallId);
        floor.overrides.push(override);
      });
    },

    updateRoomMeta: (floorId, regionKey, patch) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (!floor) return;
        const room = floor.rooms.find((r) => r.regionKey === regionKey);
        if (room) Object.assign(room, patch);
      });
    },

    replaceRoomMeta: (floorId, rooms) => {
      // No history entry: this runs after every solve to persist matched
      // region keys/orphans, not as a user-initiated edit.
      set((s) => {
        if (!s.project) return;
        const floor = findFloor(s.project, floorId);
        if (floor) floor.rooms = rooms;
      });
    },

    addOpening: (floorId, opening) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        floor?.openings.push(opening);
      });
    },

    addCurve: (floorId, curve) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        floor?.curves.push(curve);
      });
    },

    setReferenceOffset: (floorId, mm) => {
      withHistory(set, get, (project) => {
        const floor = findFloor(project, floorId);
        if (floor) floor.referenceOffset = mm;
      });
    },

    setDefaultWallThickness: (mm) => {
      withHistory(set, get, (project) => {
        project.defaultWallThickness = mm;
      });
    },

    undo: () => {
      set((s) => {
        if (s.past.length === 0 || !s.project) return;
        const previous = s.past.pop()!;
        s.future.unshift(s.project);
        s.project = previous;
      });
    },

    redo: () => {
      set((s) => {
        if (s.future.length === 0) return;
        const next = s.future.shift()!;
        if (s.project) s.past.push(s.project);
        s.project = next;
      });
    },

    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,
  })),
);

/** Snapshots the current project onto the undo stack, then applies `mutate`. */
function withHistory(
  set: (fn: (s: ProjectState) => void) => void,
  get: () => ProjectState,
  mutate: (project: Project) => void,
) {
  const current = get().project;
  if (!current) return;
  const snapshot = structuredClone(current);
  set((s) => {
    if (!s.project) return;
    s.past.push(snapshot);
    if (s.past.length > MAX_HISTORY) s.past.shift();
    s.future = [];
    mutate(s.project);
    s.project.updatedAt = new Date().toISOString();
  });
}

export function newObservationId(): Id {
  return newId();
}
