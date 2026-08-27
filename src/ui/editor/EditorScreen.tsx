// Desktop cleanup: shot list beside the plan, click-to-edit, room naming
// and HA area ID assignment, and the export set. See TRD §6 (M3 scope) —
// endpoint dragging for provisional walls and floor stacking are left as
// follow-up work.

import { useState } from 'react';
import { exportSvg } from '../../core/export/svg';
import { exportFloorJson } from '../../core/export/json';
import type { Floor, Id, Observation, Project } from '../../core/model';
import { downloadProjectFile } from '../../persist/file';
import { useProjectStore } from '../../store/project';
import { useSolvedFloor } from '../../store/selectors';
import { PlanView } from '../plan/PlanView';
import { downloadBlob, svgToPngBlob } from '../shared/exportPng';

export function EditorScreen({ project, floor }: { project: Project; floor: Floor }) {
  const solved = useSolvedFloor(floor.id)!;
  const updateObservation = useProjectStore((s) => s.updateObservation);
  const deleteObservation = useProjectStore((s) => s.deleteObservation);
  const updateRoomMeta = useProjectStore((s) => s.updateRoomMeta);
  const addOverride = useProjectStore((s) => s.addOverride);

  const [selectedWallId, setSelectedWallId] = useState<Id | null>(null);
  const [selectedRoomKey, setSelectedRoomKey] = useState<Id | null>(null);

  const selectedRoom = solved.rooms.find((r) => r.regionKey === selectedRoomKey) ?? null;
  const selectedWall = solved.walls.find((w) => w.id === selectedWallId) ?? null;

  async function handleExportSvg() {
    const svg = exportSvg(floor, solved);
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${project.name}-${floor.name}.svg`);
  }

  async function handleExportPng() {
    const svg = exportSvg(floor, solved);
    const widthMm = solved.bounds.max.x - solved.bounds.min.x + 1000;
    const heightMm = solved.bounds.max.y - solved.bounds.min.y + 1000;
    const blob = await svgToPngBlob(svg, widthMm, heightMm, 150);
    downloadBlob(blob, `${project.name}-${floor.name}-150dpi.png`);
  }

  function handleExportJson() {
    const json = exportFloorJson(project, floor, solved);
    downloadBlob(
      new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }),
      `${project.name}-${floor.name}.json`,
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '360px 1fr 280px', height: '100%' }}>
      <div style={{ overflowY: 'auto', borderRight: '1px solid #e2e8f0', padding: 8 }}>
        <h3 style={{ fontSize: 14, margin: '4px 0' }}>Shots ({floor.observations.length})</h3>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: '#64748b' }}>
              <th>Station</th>
              <th>Kind</th>
              <th>Dir</th>
              <th>Distance (mm)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {floor.observations.map((obs) => (
              <ObservationRow
                key={obs.id}
                obs={obs}
                floor={floor}
                onChangeDistance={(mm) => updateObservation(floor.id, obs.id, { distance: mm } as Partial<Observation>)}
                onDelete={() => deleteObservation(floor.id, obs.id)}
              />
            ))}
          </tbody>
        </table>

        {solved.problems.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <h3 style={{ fontSize: 14, color: '#b91c1c' }}>Needs review</h3>
            <ul style={{ fontSize: 12, paddingLeft: 16 }}>
              {solved.problems.map((p, i) => (
                <li key={i}>{p.message}</li>
              ))}
            </ul>
          </div>
        )}

        {solved.walls.some((w) => w.provisional.start || w.provisional.end) && (
          <div style={{ marginTop: 12 }}>
            <h3 style={{ fontSize: 14, color: '#b45309' }}>Provisional ends</h3>
            <ul style={{ fontSize: 12, paddingLeft: 16 }}>
              {solved.walls
                .filter((w) => w.provisional.start || w.provisional.end)
                .map((w) => (
                  <li key={w.id}>
                    Wall {w.id.slice(0, 6)} ({w.axis}) —{' '}
                    {w.provisional.start && w.provisional.end ? 'both ends' : w.provisional.start ? 'start' : 'end'}{' '}
                    unresolved
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <PlanView
          solved={solved}
          selectedWallId={selectedWallId}
          onWallClick={(id) => {
            setSelectedWallId(id);
            setSelectedRoomKey(null);
          }}
          onRoomClick={(key) => {
            setSelectedRoomKey(key);
            setSelectedWallId(null);
          }}
        />
      </div>

      <div style={{ borderLeft: '1px solid #e2e8f0', padding: 8, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h3 style={{ fontSize: 14 }}>Export</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button type="button" onClick={handleExportSvg}>
              Export SVG
            </button>
            <button type="button" onClick={handleExportPng}>
              Export PNG (150dpi)
            </button>
            <button type="button" onClick={handleExportJson}>
              Export JSON
            </button>
            <button type="button" onClick={() => downloadProjectFile(project)}>
              Export .fplan
            </button>
          </div>
        </div>

        {selectedRoom && (
          <div>
            <h3 style={{ fontSize: 14 }}>Room</h3>
            <label style={{ fontSize: 12 }}>
              Name
              <input
                style={{ display: 'block', width: '100%' }}
                value={selectedRoom.name ?? ''}
                onChange={(e) => updateRoomMeta(floor.id, selectedRoom.regionKey, { name: e.target.value })}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              HA area ID
              <input
                style={{ display: 'block', width: '100%' }}
                value={selectedRoom.haAreaId ?? ''}
                onChange={(e) => updateRoomMeta(floor.id, selectedRoom.regionKey, { haAreaId: e.target.value })}
              />
            </label>
            <div style={{ fontSize: 12, color: '#475569' }}>
              {(selectedRoom.areaMm2 / (304.8 * 304.8)).toFixed(1)} sqft
            </div>
          </div>
        )}

        {selectedWall && (
          <div>
            <h3 style={{ fontSize: 14 }}>Wall</h3>
            <div style={{ fontSize: 12 }}>
              Axis {selectedWall.axis}, offset {selectedWall.offset.toFixed(1)}mm
            </div>
            <div style={{ fontSize: 12 }}>
              Thickness: {selectedWall.thickness.toFixed(1)}mm {selectedWall.thicknessMeasured ? '(measured)' : '(default)'}
            </div>
            <label style={{ fontSize: 12 }}>
              Override thickness (mm)
              <input
                type="number"
                style={{ display: 'block', width: '100%' }}
                defaultValue={selectedWall.thickness}
                onBlur={(e) => {
                  const mm = Number(e.target.value);
                  if (Number.isFinite(mm) && mm > 0) {
                    addOverride(floor.id, { id: `${selectedWall.id}-override`, wallId: selectedWall.id, thicknessMm: mm });
                  }
                }}
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

function ObservationRow({
  obs,
  floor,
  onChangeDistance,
  onDelete,
}: {
  obs: Observation;
  floor: Floor;
  onChangeDistance: (mm: number) => void;
  onDelete: () => void;
}) {
  const station = floor.stations.find((s) => s.id === ('stationId' in obs ? obs.stationId : undefined));
  const distance = 'distance' in obs ? obs.distance : undefined;
  const direction = 'direction' in obs ? obs.direction : '—';

  return (
    <tr style={{ borderTop: '1px solid #f1f5f9' }}>
      <td>{station?.label ?? '—'}</td>
      <td>{obs.kind}</td>
      <td>{direction}</td>
      <td>
        {distance !== undefined ? (
          <input
            type="number"
            defaultValue={distance}
            style={{ width: 80 }}
            onBlur={(e) => {
              const mm = Number(e.target.value);
              if (Number.isFinite(mm)) onChangeDistance(mm);
            }}
          />
        ) : (
          '—'
        )}
      </td>
      <td>
        <button type="button" onClick={onDelete} aria-label="Delete observation">
          ✕
        </button>
      </td>
    </tr>
  );
}
