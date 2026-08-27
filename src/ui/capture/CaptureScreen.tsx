// Phone capture flow. TRD §8: the user has a laser in one hand — every P0
// action must be reachable one-handed with a thumb, so the plan preview
// sits on top and the direction pad + keypad live in the lower half.

import { useMemo, useState } from 'react';
import { associateShot } from '../../core/associate';
import {
  createOriginStation,
  newId,
  type Direction,
  type Floor,
  type Id,
  type Observation,
  type PerpShot,
  type Station,
} from '../../core/model';
import { parseLength } from '../../core/units';
import { useProjectStore } from '../../store/project';
import { useSolvedFloor } from '../../store/selectors';
import { PlanView } from '../plan/PlanView';
import { DirectionPad } from './DirectionPad';
import { NumericKeypad } from './NumericKeypad';
import { useWakeLock } from '../shared/useWakeLock';

const REMINDER_DISMISSED_KEY = 'floormapper.sweepReminderDismissed';

export function CaptureScreen({ floor }: { floor: Floor }) {
  const units = useProjectStore((s) => s.project!.units);
  const addObservation = useProjectStore((s) => s.addObservation);
  const updateObservation = useProjectStore((s) => s.updateObservation);
  const addStationTransfer = useProjectStore((s) => s.addStationTransfer);
  const addStation = useProjectStore((s) => s.addStation);
  const undo = useProjectStore((s) => s.undo);

  const solved = useSolvedFloor(floor.id)!;

  useWakeLock(true);

  const [stationId, setStationId] = useState<Id>(floor.stations[0]?.id ?? '');
  const [direction, setDirection] = useState<Direction | null>(null);
  const [lengthInput, setLengthInput] = useState('');
  const [sweptMin, setSweptMin] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingChoice, setPendingChoice] = useState<null | {
    kind: 'interior';
    distanceMm: number;
    direction: Direction;
  }>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [reminderDismissed, setReminderDismissed] = useState(
    () => sessionStorage.getItem(REMINDER_DISMISSED_KEY) === '1',
  );

  const lastResidualError = useMemo(
    () => solved.residuals.find((r) => r.severity === 'error'),
    [solved.residuals],
  );

  function commitShot(dir: Direction, distanceMm: number, intentOverride?: PerpShot['intent']) {
    const decision = associateShot(floor, solved, stationId, dir, distanceMm);

    if (decision.action === 'promptInteriorOrCorrection' && !intentOverride) {
      setPendingChoice({ kind: 'interior', distanceMm, direction: dir });
      return;
    }

    let targetWallId: Id | null;
    let intent: PerpShot['intent'] = intentOverride ?? 'exterior';

    if (decision.action === 'createNew' || (decision.action === 'promptInteriorOrCorrection' && intentOverride === 'interior')) {
      targetWallId = newId();
      if (intentOverride === 'interior') intent = 'interior';
    } else if (decision.action === 'associate') {
      targetWallId = decision.wallId;
      intent = decision.verify ? 'verify' : 'exterior';
    } else {
      // promptAmbiguous — surface as an error for now rather than guessing.
      setError('Two existing walls both match this reading. Resolve the ambiguity in the desktop editor.');
      return;
    }

    const obs: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId,
      direction: dir,
      distance: distanceMm,
      sweptMin,
      targetWallId,
      intent,
      takenAt: new Date().toISOString(),
    };
    addObservation(floor.id, obs);
    setLengthInput('');
    setDirection(null);
    setPendingChoice(null);
    setError(null);
  }

  function handleSubmit() {
    if (!direction) {
      setError('Pick a direction first.');
      return;
    }
    const parsed = parseLength(lengthInput, units);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(parsed.warning ?? null);
    commitShot(direction, parsed.mm);
  }

  function dismissReminder() {
    sessionStorage.setItem(REMINDER_DISMISSED_KEY, '1');
    setReminderDismissed(true);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#0f172a' }}>
      <div style={{ flex: '1 1 55%', minHeight: 180, position: 'relative' }}>
        <PlanView solved={solved} />
        <button
          type="button"
          onClick={() => undo()}
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            minWidth: 48,
            minHeight: 48,
            borderRadius: 24,
            border: 'none',
            background: '#1e293b',
            color: '#fff',
            fontSize: 14,
          }}
        >
          ↩ Undo
        </button>
      </div>

      {!reminderDismissed && (
        <div style={{ background: '#fef3c7', color: '#78350f', padding: '6px 10px', fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
          <span>Use minimum-tracking sweep mode for every reading.</span>
          <button type="button" onClick={dismissReminder} style={{ minHeight: 32, minWidth: 32, border: 'none', background: 'transparent', fontWeight: 700 }}>
            ✕
          </button>
        </div>
      )}

      {lastResidualError && (
        <div style={{ background: '#fee2e2', color: '#7f1d1d', padding: '8px 10px', fontSize: 13 }}>
          Redundancy error on a wall: readings differ by{' '}
          {(lastResidualError.spreadMm / 25.4).toFixed(2)}" — you're still standing here, consider re-shooting.
        </div>
      )}

      {error && (
        <div style={{ background: '#fee2e2', color: '#7f1d1d', padding: '8px 10px', fontSize: 13 }}>{error}</div>
      )}

      {pendingChoice && (
        <div style={{ background: '#e0e7ff', padding: '8px 10px', fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span>Shorter reading in a direction you've already shot — interior wall, or a correction?</span>
          <button type="button" onClick={() => commitShot(pendingChoice.direction, pendingChoice.distanceMm, 'interior')} style={{ minHeight: 44, padding: '0 10px' }}>
            Interior wall
          </button>
          <button
            type="button"
            onClick={() => {
              const existing = floor.observations.find(
                (o) => o.kind === 'perp' && o.stationId === stationId && o.direction === pendingChoice.direction,
              );
              if (existing) updateObservation(floor.id, existing.id, { distance: pendingChoice.distanceMm });
              setPendingChoice(null);
              setLengthInput('');
              setDirection(null);
            }}
            style={{ minHeight: 44, padding: '0 10px' }}
          >
            Correction
          </button>
        </div>
      )}

      <div style={{ padding: 8 }}>
        <StationBar
          floor={floor}
          stationId={stationId}
          onSelect={setStationId}
          onOpenTransfer={() => setTransferOpen(true)}
        />
      </div>

      {transferOpen ? (
        <TransferStationPanel
          floor={floor}
          onCancel={() => setTransferOpen(false)}
          onCreated={(id) => {
            setStationId(id);
            setTransferOpen(false);
          }}
          addStationTransfer={addStationTransfer}
          addStation={addStation}
        />
      ) : (
        <div style={{ flex: '0 0 auto', background: '#fff', padding: '10px 8px 16px', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
          <DirectionPad value={direction} onChange={setDirection} />

          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={sweptMin} onChange={(e) => setSweptMin(e.target.checked)} style={{ width: 20, height: 20 }} />
            Swept minimum used
          </label>

          <div style={{ fontSize: 22, minHeight: 32, fontFamily: 'monospace' }}>{lengthInput || ' '}</div>

          <NumericKeypad value={lengthInput} onChange={setLengthInput} onSubmit={handleSubmit} />
        </div>
      )}
    </div>
  );
}

function StationBar({
  floor,
  stationId,
  onSelect,
  onOpenTransfer,
}: {
  floor: Floor;
  stationId: Id;
  onSelect: (id: Id) => void;
  onOpenTransfer: () => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#fff' }}>
      <span style={{ fontSize: 13 }}>Station:</span>
      <select
        value={stationId}
        onChange={(e) => onSelect(e.target.value)}
        style={{ minHeight: 44, borderRadius: 8, padding: '0 8px' }}
      >
        {floor.stations.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      <button type="button" onClick={onOpenTransfer} style={{ minHeight: 44, padding: '0 10px', borderRadius: 8 }}>
        + New station
      </button>
    </div>
  );
}

function TransferStationPanel({
  floor,
  onCancel,
  onCreated,
  addStationTransfer,
  addStation,
}: {
  floor: Floor;
  onCancel: () => void;
  onCreated: (id: Id) => void;
  addStationTransfer: (floorId: Id, obsX: Observation, obsY: Observation, station: Station) => void;
  addStation: (floorId: Id, station: Station) => void;
}) {
  const units = useProjectStore((s) => s.project!.units);
  const solved = useSolvedFloor(floor.id)!;
  const nsWalls = solved.walls.filter((w) => w.axis === 'NS');
  const ewWalls = solved.walls.filter((w) => w.axis === 'EW');

  const [dirX, setDirX] = useState<'E' | 'W'>('E');
  const [wallX, setWallX] = useState(nsWalls[0]?.id ?? '');
  const [distX, setDistX] = useState('');
  const [dirY, setDirY] = useState<'N' | 'S'>('N');
  const [wallY, setWallY] = useState(ewWalls[0]?.id ?? '');
  const [distY, setDistY] = useState('');
  const [err, setErr] = useState<string | null>(null);

  if (floor.stations.length === 0) {
    // No origin yet — offer to create one directly.
    return (
      <div style={{ padding: 12, background: '#fff' }}>
        <button
          type="button"
          onClick={() => {
            const s = createOriginStation('S1');
            addStation(floor.id, s);
            onCreated(s.id);
          }}
        >
          Create origin station (S1)
        </button>
      </div>
    );
  }

  function submit() {
    const px = parseLength(distX, units);
    const py = parseLength(distY, units);
    if (!px.ok) return setErr(`X shot: ${px.error}`);
    if (!py.ok) return setErr(`Y shot: ${py.error}`);
    if (!wallX || !wallY) return setErr('Pick a wall for both shots.');

    const stationId = newId();
    const obsX: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId,
      direction: dirX,
      distance: px.mm,
      sweptMin: true,
      targetWallId: wallX,
      intent: 'verify',
      takenAt: new Date().toISOString(),
    };
    const obsY: PerpShot = {
      id: newId(),
      kind: 'perp',
      stationId,
      direction: dirY,
      distance: py.mm,
      sweptMin: true,
      targetWallId: wallY,
      intent: 'verify',
      takenAt: new Date().toISOString(),
    };
    const station: Station = {
      id: stationId,
      label: `S${floor.stations.length + 1}`,
      fix: { kind: 'twoWalls', obsXId: obsX.id, obsYId: obsY.id },
    };
    addStationTransfer(floor.id, obsX, obsY, station);
    onCreated(stationId);
  }

  return (
    <div style={{ padding: 12, background: '#fff', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong>New station: shoot two already-fixed walls</strong>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <select value={dirX} onChange={(e) => setDirX(e.target.value as 'E' | 'W')}>
          <option value="E">E</option>
          <option value="W">W</option>
        </select>
        <select value={wallX} onChange={(e) => setWallX(e.target.value)} style={{ flex: 1 }}>
          {nsWalls.map((w) => (
            <option key={w.id} value={w.id}>
              NS wall @ {w.offset.toFixed(0)}mm
            </option>
          ))}
        </select>
        <input value={distX} onChange={(e) => setDistX(e.target.value)} placeholder="distance" style={{ width: 90, minHeight: 44 }} />
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <select value={dirY} onChange={(e) => setDirY(e.target.value as 'N' | 'S')}>
          <option value="N">N</option>
          <option value="S">S</option>
        </select>
        <select value={wallY} onChange={(e) => setWallY(e.target.value)} style={{ flex: 1 }}>
          {ewWalls.map((w) => (
            <option key={w.id} value={w.id}>
              EW wall @ {w.offset.toFixed(0)}mm
            </option>
          ))}
        </select>
        <input value={distY} onChange={(e) => setDistY(e.target.value)} placeholder="distance" style={{ width: 90, minHeight: 44 }} />
      </div>
      {err && <div style={{ color: '#b91c1c', fontSize: 13 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={submit} style={{ minHeight: 44, flex: 1 }}>
          Fix station
        </button>
        <button type="button" onClick={onCancel} style={{ minHeight: 44 }}>
          Cancel
        </button>
      </div>
    </div>
  );
}
