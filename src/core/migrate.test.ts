import { describe, expect, it } from 'vitest';
import { migrateProject } from './migrate';
import { createProject } from './model';

describe('migrateProject', () => {
  it('accepts a valid current-version project', () => {
    const project = createProject('House');
    const result = migrateProject(JSON.parse(JSON.stringify(project)));
    expect(result.ok).toBe(true);
  });

  it('refuses a file from a newer schema version', () => {
    const project = { ...createProject('House'), schemaVersion: 99 };
    const result = migrateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/newer version/i);
  });

  it('rejects garbage input', () => {
    expect(migrateProject(null).ok).toBe(false);
    expect(migrateProject({}).ok).toBe(false);
    expect(migrateProject('not a project').ok).toBe(false);
  });
});
