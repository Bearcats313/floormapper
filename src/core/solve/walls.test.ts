import { describe, expect, it } from 'vitest';
import { perpShotOffset, solveAxisWallOffset } from './walls';

describe('perpShotOffset — all four directions', () => {
  const station = { x: 100, y: 200 };
  const d = 50;

  it('E: offset = sx + d, axis NS, measuredSide negative', () => {
    expect(perpShotOffset('E', station, d)).toEqual({ axis: 'NS', offset: 150, side: 'negative' });
  });
  it('W: offset = sx - d, axis NS, measuredSide positive', () => {
    expect(perpShotOffset('W', station, d)).toEqual({ axis: 'NS', offset: 50, side: 'positive' });
  });
  it('N: offset = sy + d, axis EW, measuredSide negative', () => {
    expect(perpShotOffset('N', station, d)).toEqual({ axis: 'EW', offset: 250, side: 'negative' });
  });
  it('S: offset = sy - d, axis EW, measuredSide positive', () => {
    expect(perpShotOffset('S', station, d)).toEqual({ axis: 'EW', offset: 150, side: 'positive' });
  });
});

describe('solveAxisWallOffset — redundancy', () => {
  it('averages same-side estimates and reports ok severity under 12.7mm spread', () => {
    const result = solveAxisWallOffset('w1', 'NS', [
      { obsId: 'a', value: 1000, side: 'negative' },
      { obsId: 'b', value: 1005, side: 'negative' },
    ], 100);
    expect(result.offset).toBeCloseTo(1002.5, 6);
    expect(result.residual.severity).toBe('ok');
  });

  it('flags warn between 12.7 and 25.4mm spread', () => {
    const result = solveAxisWallOffset('w1', 'NS', [
      { obsId: 'a', value: 1000, side: 'negative' },
      { obsId: 'b', value: 1020, side: 'negative' },
    ], 100);
    expect(result.residual.severity).toBe('warn');
  });

  it('flags error above 25.4mm spread', () => {
    const result = solveAxisWallOffset('w1', 'NS', [
      { obsId: 'a', value: 1000, side: 'negative' },
      { obsId: 'b', value: 1030, side: 'negative' },
    ], 100);
    expect(result.residual.severity).toBe('error');
  });

  it('derives measured thickness when both faces are shot, without flagging it as a redundancy error', () => {
    const result = solveAxisWallOffset('w1', 'NS', [
      { obsId: 'a', value: 1000, side: 'negative' },
      { obsId: 'b', value: 1114.3, side: 'positive' },
    ], 999 /* default should be ignored */);
    expect(result.measuredSide).toBe('both');
    expect(result.thicknessMeasured).toBe(true);
    expect(result.thickness).toBeCloseTo(114.3, 6);
    expect(result.offset).toBeCloseTo(1000, 6);
    expect(result.residual.severity).toBe('ok');
  });

  it('honors a pinned estimate over the mean', () => {
    const result = solveAxisWallOffset('w1', 'NS', [
      { obsId: 'a', value: 1000, side: 'negative' },
      { obsId: 'b', value: 1020, side: 'negative' },
    ], 100, { pinnedObsId: 'b' });
    expect(result.offset).toBe(1020);
  });
});
