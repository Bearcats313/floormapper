import { useEffect, useState } from 'react';
import type { Project } from './core/model';
import { getLastOpenedProjectId, loadProject as loadFromDb, scheduleSave } from './persist/db';
import { readProjectFile } from './persist/file';
import { reconcileAndPersistRoomMeta, useSolvedFloor } from './store/selectors';
import { useProjectStore } from './store/project';
import { CaptureScreen } from './ui/capture/CaptureScreen';
import { EditorScreen } from './ui/editor/EditorScreen';

type View = 'capture' | 'editor';

export default function App() {
  const project = useProjectStore((s) => s.project);
  const activeFloorId = useProjectStore((s) => s.activeFloorId);
  const newProject = useProjectStore((s) => s.newProject);
  const loadProject = useProjectStore((s) => s.loadProject);
  const setActiveFloor = useProjectStore((s) => s.setActiveFloor);
  const addFloor = useProjectStore((s) => s.addFloor);

  const [view, setView] = useState<View>(() => (window.innerWidth < 760 ? 'capture' : 'editor'));
  const [booted, setBooted] = useState(false);

  // Boot: load the last-opened project from IndexedDB, if any.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const lastId = await getLastOpenedProjectId();
      if (lastId) {
        const p = await loadFromDb(lastId);
        if (p && !cancelled) loadProject(p);
      }
      if (!cancelled) setBooted(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave: every project change is persisted to IndexedDB within the
  // TRD's 500ms budget (§9).
  useEffect(() => {
    if (project) scheduleSave(project);
  }, [project]);

  const floor = project?.floors.find((f) => f.id === activeFloorId) ?? null;
  const solved = useSolvedFloor(floor?.id ?? null);

  // Reconcile RoomMeta (region key stability) after every solve.
  useEffect(() => {
    if (floor && solved) reconcileAndPersistRoomMeta(floor.id, floor, solved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor, solved?.rooms]);

  if (!booted) {
    return <div style={{ padding: 24 }}>Loading…</div>;
  }

  if (!project) {
    return <StartScreen onCreate={(name, units) => newProject(name, units)} onImported={loadProject} />;
  }

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '6px 10px',
          background: '#0f172a',
          color: '#fff',
          fontSize: 13,
        }}
      >
        <strong>{project.name}</strong>
        <select
          value={activeFloorId ?? ''}
          onChange={(e) => setActiveFloor(e.target.value)}
          style={{ minHeight: 32 }}
        >
          {project.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => addFloor(`Floor ${project.floors.length + 1}`)}>
          + Floor
        </button>
        <div style={{ flex: 1 }} />
        <button type="button" onClick={() => setView('capture')} aria-pressed={view === 'capture'}>
          Capture
        </button>
        <button type="button" onClick={() => setView('editor')} aria-pressed={view === 'editor'}>
          Editor
        </button>
      </header>

      <div style={{ flex: 1, minHeight: 0 }}>
        {floor ? (
          view === 'capture' ? (
            <CaptureScreen floor={floor} />
          ) : (
            <EditorScreen project={project} floor={floor} />
          )
        ) : (
          <div style={{ padding: 24 }}>No floor yet.</div>
        )}
      </div>
    </div>
  );
}

function StartScreen({
  onCreate,
  onImported,
}: {
  onCreate: (name: string, units: 'imperial' | 'metric') => void;
  onImported: (project: Project) => void;
}) {
  const [name, setName] = useState('My House');
  const [units, setUnits] = useState<'imperial' | 'metric'>('imperial');
  const [error, setError] = useState<string | null>(null);

  return (
    <div style={{ maxWidth: 420, margin: '10vh auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h1 style={{ fontSize: 20 }}>Floorplan Builder</h1>
      <label>
        Project name
        <input style={{ display: 'block', width: '100%' }} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Units
        <select style={{ display: 'block', width: '100%' }} value={units} onChange={(e) => setUnits(e.target.value as 'imperial' | 'metric')}>
          <option value="imperial">Imperial</option>
          <option value="metric">Metric</option>
        </select>
      </label>
      <button type="button" onClick={() => onCreate(name, units)}>
        Start new project
      </button>

      <hr />

      <label>
        Or import a .fplan file
        <input
          type="file"
          accept=".fplan,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const result = await readProjectFile(file);
            if (result.ok) onImported(result.project);
            else setError(result.error);
          }}
        />
      </label>
      {error && <div style={{ color: '#b91c1c' }}>{error}</div>}
    </div>
  );
}
