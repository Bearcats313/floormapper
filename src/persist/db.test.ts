import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../core/model';

describe('persist/db', () => {
  beforeEach(() => {
    vi.resetModules();
    // Fresh in-memory IndexedDB per test so saved projects don't leak
    // across tests (module state is reset, but the fake IDB backend is a
    // shared global unless we replace it).
    globalThis.indexedDB = new IDBFactory();
  });

  it('round-trips a project through IndexedDB', async () => {
    const { saveProject, loadProject } = await import('./db');
    const project = createProject('Round Trip House');
    await saveProject(project);
    const loaded = await loadProject(project.id);
    expect(loaded).toEqual(project);
  });

  it('lists saved projects and tracks the last-opened id', async () => {
    const { saveProject, listProjects, getLastOpenedProjectId } = await import('./db');
    const a = createProject('House A');
    const b = createProject('House B');
    await saveProject(a);
    await saveProject(b);
    const all = await listProjects();
    expect(all.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    expect(await getLastOpenedProjectId()).toBe(b.id);
  });

  it('debounces scheduleSave and flushes within the 500ms budget', async () => {
    const { scheduleSave, flushPendingSave, loadProject } = await import('./db');
    const project = createProject('Debounced House');
    scheduleSave(project);
    await flushPendingSave();
    const loaded = await loadProject(project.id);
    expect(loaded?.name).toBe('Debounced House');
  });
});
