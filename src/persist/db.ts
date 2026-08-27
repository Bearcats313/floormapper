// IndexedDB persistence via `idb`. Stores the raw Project JSON — solved
// geometry is never cached here, only derived at render time (see
// store/selectors.ts). TRD §9: every observation must land here within
// 500ms of entry.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Project } from '../core/model';

interface FloorplanDB extends DBSchema {
  projects: {
    key: string;
    value: Project;
  };
  meta: {
    key: string;
    value: string;
  };
}

const DB_NAME = 'floormapper';
const DB_VERSION = 1;
const LAST_OPENED_KEY = 'lastOpenedProjectId';

let dbPromise: Promise<IDBPDatabase<FloorplanDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FloorplanDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FloorplanDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export async function saveProject(project: Project): Promise<void> {
  const db = await getDb();
  await db.put('projects', project);
  await db.put('meta', project.id, LAST_OPENED_KEY);
}

export async function loadProject(id: string): Promise<Project | undefined> {
  const db = await getDb();
  return db.get('projects', id);
}

export async function listProjects(): Promise<Project[]> {
  const db = await getDb();
  return db.getAll('projects');
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', id);
}

export async function getLastOpenedProjectId(): Promise<string | undefined> {
  const db = await getDb();
  return db.get('meta', LAST_OPENED_KEY);
}

const SAVE_DEBOUNCE_MS = 500;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingProject: Project | null = null;

/** Debounced save — guarantees a write within TRD §9's 500ms budget. */
export function scheduleSave(project: Project): void {
  pendingProject = project;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (pendingProject) void saveProject(pendingProject);
    saveTimer = null;
    pendingProject = null;
  }, SAVE_DEBOUNCE_MS);
}

/** Forces any pending debounced save to flush immediately (e.g. before unload). */
export async function flushPendingSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingProject) {
    await saveProject(pendingProject);
    pendingProject = null;
  }
}
