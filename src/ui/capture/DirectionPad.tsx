// Fixed four-way direction control. No compass — indoor magnetic heading
// near wiring/steel is unreliable (TRD §8) — so direction is always a
// manual, unambiguous tap.

import type { Direction } from '../../core/model';

const BTN_SIZE = 64; // CSS px, well above the 48x48 minimum touch target

export interface DirectionPadProps {
  value: Direction | null;
  onChange: (d: Direction) => void;
}

const LABELS: Record<Direction, string> = { N: 'N', E: 'E', S: 'S', W: 'W' };

export function DirectionPad({ value, onChange }: DirectionPadProps) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(3, ${BTN_SIZE}px)`,
        gridTemplateRows: `repeat(3, ${BTN_SIZE}px)`,
        gap: 6,
        justifyContent: 'center',
      }}
      role="group"
      aria-label="Shot direction"
    >
      <div />
      <DirButton dir="N" active={value === 'N'} onClick={onChange} />
      <div />
      <DirButton dir="W" active={value === 'W'} onClick={onChange} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 12 }}>
        stand
      </div>
      <DirButton dir="E" active={value === 'E'} onClick={onChange} />
      <div />
      <DirButton dir="S" active={value === 'S'} onClick={onChange} />
      <div />
    </div>
  );
}

function DirButton({ dir, active, onClick }: { dir: Direction; active: boolean; onClick: (d: Direction) => void }) {
  return (
    <button
      type="button"
      onClick={() => onClick(dir)}
      aria-pressed={active}
      style={{
        width: BTN_SIZE,
        height: BTN_SIZE,
        borderRadius: 12,
        border: active ? '3px solid #1d4ed8' : '2px solid #cbd5e1',
        background: active ? '#3b82f6' : '#f1f5f9',
        color: active ? '#fff' : '#0f172a',
        fontSize: 22,
        fontWeight: 700,
        touchAction: 'manipulation',
      }}
    >
      {LABELS[dir]}
    </button>
  );
}
