// Shared SVG plan view. Used by both the capture flow (auto-fits after
// every shot) and the desktop editor. Coordinates are negated on Y the same
// way as the SVG exporter, so what you see matches what you export.

import { useMemo } from 'react';
import type { Point, SolvedFloor, SolvedWall } from '../../core/model';

const PADDING_MM = 500;

function toSvg(p: Point): [number, number] {
  return [p.x, -p.y];
}

function pathD(points: Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points.map(toSvg);
  return `M ${first[0]},${first[1]} ${rest.map(([x, y]) => `L ${x},${y}`).join(' ')} Z`;
}

export interface PlanViewProps {
  solved: SolvedFloor;
  selectedWallId?: string | null;
  onWallClick?: (wallId: string) => void;
  onRoomClick?: (regionKey: string) => void;
  showStations?: boolean;
  showRoomLabels?: boolean;
  className?: string;
}

export function PlanView({
  solved,
  selectedWallId,
  onWallClick,
  onRoomClick,
  showStations = true,
  showRoomLabels = true,
  className,
}: PlanViewProps) {
  const viewBox = useMemo(() => {
    const { min, max } = solved.bounds;
    const w = max.x - min.x + PADDING_MM * 2;
    const h = max.y - min.y + PADDING_MM * 2;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return '-1000 -1000 2000 2000';
    }
    const x = min.x - PADDING_MM;
    const y = -max.y - PADDING_MM;
    return `${x} ${y} ${w} ${h}`;
  }, [solved.bounds]);

  const strokeScale = useMemo(() => {
    const { min, max } = solved.bounds;
    const diag = Math.hypot(max.x - min.x, max.y - min.y);
    return Math.max(diag / 400, 8);
  }, [solved.bounds]);

  return (
    <svg
      viewBox={viewBox}
      className={className}
      style={{ width: '100%', height: '100%', touchAction: 'manipulation', background: '#f8fafc' }}
      preserveAspectRatio="xMidYMid meet"
    >
      <g id="rooms">
        {solved.rooms.map((room) => (
          <path
            key={room.regionKey}
            d={pathD(room.polygon)}
            fill="#dbeafe"
            fillOpacity={0.7}
            stroke="none"
            onClick={() => onRoomClick?.(room.regionKey)}
          />
        ))}
      </g>
      <g id="walls">
        {solved.walls.map((wall) => (
          <WallShape
            key={wall.id}
            wall={wall}
            selected={wall.id === selectedWallId}
            strokeWidth={strokeScale}
            onClick={() => onWallClick?.(wall.id)}
          />
        ))}
      </g>
      {showRoomLabels && (
        <g id="room-labels">
          {solved.rooms.map((room) => {
            const [x, y] = toSvg(room.centroid);
            const sqft = (room.areaMm2 / (304.8 * 304.8)).toFixed(0);
            return (
              <text key={room.regionKey} x={x} y={y} fontSize={strokeScale * 5} textAnchor="middle" fill="#1e3a8a">
                {room.name ? `${room.name} (${sqft} sqft)` : `${sqft} sqft`}
              </text>
            );
          })}
        </g>
      )}
      <g id="curves">
        {solved.curves.map((c) => {
          const [cx, cy] = toSvg(c.center);
          return (
            <circle key={c.id} cx={cx} cy={cy} r={c.radius} fill="none" stroke="#0f172a" strokeWidth={strokeScale} />
          );
        })}
      </g>
      {showStations && (
        <g id="stations">
          {[...solved.stations.entries()].map(([id, pos]) => {
            const [x, y] = toSvg(pos);
            return <circle key={id} cx={x} cy={y} r={strokeScale * 4} fill="#dc2626" />;
          })}
        </g>
      )}
    </svg>
  );
}

function WallShape({
  wall,
  selected,
  strokeWidth,
  onClick,
}: {
  wall: SolvedWall;
  selected: boolean;
  strokeWidth: number;
  onClick: () => void;
}) {
  const dashed = wall.provisional.start || wall.provisional.end;
  const fill = selected ? '#f59e0b' : '#334155';

  if (wall.body.length >= 3) {
    return (
      <path
        d={pathD(wall.body)}
        fill={fill}
        stroke={dashed ? '#f59e0b' : 'none'}
        strokeDasharray={dashed ? `${strokeWidth * 4} ${strokeWidth * 2.5}` : undefined}
        strokeWidth={dashed ? strokeWidth : 0}
        onClick={onClick}
        cursor="pointer"
      />
    );
  }
  if (wall.a && wall.b) {
    const [x1, y1] = toSvg(wall.a);
    const [x2, y2] = toSvg(wall.b);
    return (
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={fill}
        strokeWidth={wall.thickness}
        strokeDasharray={dashed ? `${strokeWidth * 4} ${strokeWidth * 2.5}` : undefined}
        onClick={onClick}
      />
    );
  }
  return null;
}
