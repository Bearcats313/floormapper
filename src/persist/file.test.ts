import { describe, expect, it } from 'vitest';
import { projectToFileText } from './file';
import { migrateProject } from '../core/migrate';
import { createProject } from '../core/model';

describe('.fplan project file', () => {
  it('serializes with two-space indent and round-trips through migrateProject', () => {
    const project = createProject('My House');
    const text = projectToFileText(project);
    expect(text).toContain('\n  "schemaVersion"');

    const result = migrateProject(JSON.parse(text));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.project.id).toBe(project.id);
  });
});
