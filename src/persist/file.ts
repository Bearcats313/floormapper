// .fplan import/export. See docs/floorplan-builder-trd.md §7.4.
//
// JSON, UTF-8, pretty-printed with two-space indent so it diffs usefully in
// git. Contains schemaVersion and the full project — no cached solved
// geometry.

import { migrateProject, type MigrateResult } from '../core/migrate';
import type { Project } from '../core/model';

export function projectToFileText(project: Project): string {
  return JSON.stringify(project, null, 2);
}

export function downloadProjectFile(project: Project): void {
  const text = projectToFileText(project);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFilename(project.name)}.fplan`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function sanitizeFilename(name: string): string {
  return name.trim().replace(/[/\\:*?"<>|]+/g, '_') || 'project';
}

export async function readProjectFile(file: File): Promise<MigrateResult> {
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON' };
  }
  return migrateProject(raw);
}
