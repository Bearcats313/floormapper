import { describe, expect, it } from 'vitest';
import { formatLength, parseLength } from './units';

function mm(input: string, mode: 'imperial' | 'metric' = 'imperial'): number {
  const r = parseLength(input, mode);
  if (!r.ok) throw new Error(`expected success for "${input}", got error: ${r.error}`);
  return r.mm;
}

describe('parseLength — TRD §3.1 table', () => {
  it.each([
    ["41' 2\"", 12547.6],
    ["41'2\"", 12547.6],
    ["41'2", 12547.6],
    ['41 2', 12547.6],
    ['41-2', 12547.6],
    ["41' 2 1/2\"", 12560.3],
    ["41' 2-1/2\"", 12560.3],
    ["41.17'", 12548.6],
    ['494"', 12547.6],
    ['494in', 12547.6],
    ['12547.6mm', 12547.6],
    ['12.5476m', 12547.6],
  ])('parses %s -> %s mm', (input, expected) => {
    expect(mm(input)).toBeCloseTo(expected, 1);
  });

  it('bare number follows mode: imperial -> feet', () => {
    expect(mm('41', 'imperial')).toBeCloseTo(12496.8, 1);
  });

  it('bare number follows mode: metric -> mm', () => {
    expect(mm('41', 'metric')).toBeCloseTo(41, 6);
  });

  it('rejects ambiguous double-prime input', () => {
    const r = parseLength("41'' 2", 'imperial');
    expect(r.ok).toBe(false);
  });

  it('rejects negative lengths', () => {
    const r = parseLength("-5'", 'imperial');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/negative/i);
  });

  it('rejects zero-length readings', () => {
    const r = parseLength('0', 'imperial');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/zero/i);
  });

  it('accepts inches over 11 with a warning (legal arithmetic, likely typo)', () => {
    const r = parseLength("41' 14\"", 'imperial');
    expect(r.ok).toBe(true);
    if (r.ok) {
      // 41ft + 14in = 492in + 14in = 506in = 12852.4mm.
      // (The TRD table lists 13005.4mm for this row; that figure does not
      // reconcile with the stated conversion factors for any reading of
      // "41' 14"", so we treat it as a documentation slip and assert the
      // arithmetically correct total instead.)
      expect(r.mm).toBeCloseTo(12852.4, 1);
      expect(r.warning).toBeTruthy();
    }
  });

  it('space-separated form is imperial-mode only', () => {
    // In metric mode "41 2" has no unit and two tokens — not a recognized form.
    const r = parseLength('41 2', 'metric');
    expect(r.ok).toBe(false);
  });
});

describe('formatLength', () => {
  it('round-trips through parseLength within 1/32" at precision=16', () => {
    const samples = [12547.6, 1, 25.4, 304.8, 12560.3, 9999.9, 100000];
    for (const x of samples) {
      const formatted = formatLength(x, 'imperial', 16);
      const parsed = mm(formatted, 'imperial');
      // 1/32 inch = 0.79375mm
      expect(Math.abs(parsed - x)).toBeLessThanOrEqual(0.79375 + 1e-6);
    }
  });

  it('formats metric round-trip exactly', () => {
    const formatted = formatLength(12547.6, 'metric');
    expect(mm(formatted, 'metric')).toBeCloseTo(12547.6, 1);
  });
});
