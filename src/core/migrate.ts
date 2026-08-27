// schemaVersion migration. See docs/floorplan-builder-trd.md §7.4.
//
// Refuses to open a file from a future app version rather than guessing at
// its shape.

import { zProject, type Project } from './model';

const CURRENT_SCHEMA_VERSION = 1;

export interface MigrateSuccess {
  ok: true;
  project: Project;
}

export interface MigrateError {
  ok: false;
  error: string;
}

export type MigrateResult = MigrateSuccess | MigrateError;

export function migrateProject(raw: unknown): MigrateResult {
  if (typeof raw !== 'object' || raw === null || !('schemaVersion' in raw)) {
    return { ok: false, error: 'Not a recognizable floorplan project file' };
  }

  const schemaVersion = (raw as { schemaVersion: unknown }).schemaVersion;

  if (typeof schemaVersion !== 'number') {
    return { ok: false, error: 'Missing or invalid schemaVersion' };
  }

  if (schemaVersion > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `This file was created by a newer version of the app (schemaVersion ${schemaVersion}, this app supports up to ${CURRENT_SCHEMA_VERSION}). Update the app to open it.`,
    };
  }

  // No migrations exist yet — schemaVersion 1 is both the oldest and
  // current version. Future upgrades (e.g. 1 -> 2) get a step function
  // appended here, each taking the previous version's shape to the next.
  const upgraded = raw;

  const parsed = zProject.safeParse(upgraded);
  if (!parsed.success) {
    return { ok: false, error: `Project file failed validation: ${parsed.error.message}` };
  }

  return { ok: true, project: parsed.data };
}
