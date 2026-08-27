// Length parsing and formatting. Display/input concern only — everything else
// in the app works exclusively in millimeters (see Mm in ./types).
//
// Canonical conversions (exact, not approximated):
//   1 inch = 25.4 mm
//   1 foot = 12 inches = 304.8 mm

import type { LengthMode, Mm } from './types';

const MM_PER_INCH = 25.4;
const MM_PER_FOOT = MM_PER_INCH * 12;

export interface ParseSuccess {
  ok: true;
  mm: Mm;
  /** Present when the input is legal but suspicious, e.g. inches > 11. */
  warning?: string;
}

export interface ParseError {
  ok: false;
  error: string;
}

export type ParseResult = ParseSuccess | ParseError;

/** @deprecated kept for TRD-signature compatibility; prefer ParseResult. */
export type ParseLengthReturn = ParseResult;

function err(error: string): ParseError {
  return { ok: false, error };
}

function ok(mm: Mm, warning?: string): ParseSuccess {
  return warning ? { ok: true, mm, warning } : { ok: true, mm };
}

/**
 * Parses a token representing an inch quantity that may carry a vulgar
 * fraction, e.g. "14", "2 1/2", "2-1/2". Returns null if unparseable.
 */
function parseInchesToken(token: string): number | null {
  const t = token.trim();
  if (t.length === 0) return null;

  const fracWithWhole = t.match(/^(\d+(?:\.\d+)?)[\s-](\d+)\/(\d+)$/);
  if (fracWithWhole) {
    const whole = Number(fracWithWhole[1]);
    const num = Number(fracWithWhole[2]);
    const den = Number(fracWithWhole[3]);
    if (den === 0) return null;
    return whole + num / den;
  }

  const fracOnly = t.match(/^(\d+)\/(\d+)$/);
  if (fracOnly) {
    const num = Number(fracOnly[1]);
    const den = Number(fracOnly[2]);
    if (den === 0) return null;
    return num / den;
  }

  const plain = t.match(/^\d+(?:\.\d+)?$/);
  if (plain) return Number(t);

  return null;
}

function feetInchesToMm(feet: number, inches: number): { mm: Mm; warning?: string } {
  const mm = feet * MM_PER_FOOT + inches * MM_PER_INCH;
  const warning =
    inches > 11 ? 'Inches over 11 is legal arithmetic but usually a typo' : undefined;
  return { mm, warning };
}

/**
 * Parses a length string into millimeters. `mode` controls how a bare
 * number (no unit) and space/hyphen-separated feet-inches forms are
 * interpreted. Explicit unit suffixes (', ", mm, cm, m, in, ft) are honored
 * regardless of mode.
 *
 * See docs/floorplan-builder-trd.md §3.1 for the required input table.
 */
export function parseLength(input: string, mode: LengthMode): ParseResult {
  if (typeof input !== 'string') return err('Input must be a string');
  const s = input.trim();
  if (s.length === 0) return err('Empty input');

  // A literal double-apostrophe is ambiguous shorthand for a double-quote
  // mixed with more text — reject outright rather than guess.
  if (s.includes("''")) return err('Ambiguous input');

  // --- Explicit metric suffixes (checked before anything else) ---
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*mm$/i);
  if (m) return finish(Number(m[1]));

  m = s.match(/^(-?\d+(?:\.\d+)?)\s*cm$/i);
  if (m) return finish(Number(m[1]) * 10);

  m = s.match(/^(-?\d+(?:\.\d+)?)\s*m$/i);
  if (m) return finish(Number(m[1]) * 1000);

  // --- Explicit inches-only suffix ---
  m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:in|")$/i);
  if (m) return finish(Number(m[1]) * MM_PER_INCH);

  // --- Explicit feet-only suffix with nothing after it (decimal feet, or
  //     integer feet with an explicit inches group) ---
  m = s.match(
    /^(-?\d+(?:\.\d+)?)\s*(?:'|ft)\s*(?:([\d/\s.-]+?)\s*(?:"|in)?)?$/i,
  );
  if (m) {
    const feet = Number(m[1]);
    const inchesToken = m[2];
    if (inchesToken === undefined || inchesToken.trim() === '') {
      // Decimal feet, e.g. "41.17'"
      return finish(feet * MM_PER_FOOT);
    }
    const inches = parseInchesToken(inchesToken);
    if (inches === null) return err(`Could not parse inches token "${inchesToken}"`);
    if (feet < 0) return err('Negative lengths rejected');
    const { mm, warning } = feetInchesToMm(feet, inches);
    return finish(mm, warning);
  }

  // --- Space or hyphen separated feet-inches, imperial mode only ---
  if (mode === 'imperial') {
    const sh = s.match(/^(-?\d+)[\s-](\d+(?:[\s-]\d+\/\d+)?)$/);
    if (sh) {
      const feet = Number(sh[1]);
      const inches = parseInchesToken(sh[2]);
      if (inches === null) return err(`Could not parse inches token "${sh[2]}"`);
      if (feet < 0) return err('Negative lengths rejected');
      const { mm, warning } = feetInchesToMm(feet, inches);
      return finish(mm, warning);
    }
  }

  // --- Bare number: follows mode ---
  const bare = s.match(/^(-?\d+(?:\.\d+)?)$/);
  if (bare) {
    const n = Number(bare[1]);
    return finish(mode === 'imperial' ? n * MM_PER_FOOT : n);
  }

  return err(`Unrecognized length format: "${input}"`);

  function finish(mm: Mm, warning?: string): ParseResult {
    if (mm < 0) return err('Negative lengths rejected');
    if (mm === 0) return err('Zero-length readings rejected');
    return ok(mm, warning);
  }
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Formats a millimeter value for display. `precision` is the denominator of
 * the smallest imperial fraction to round to (default 8, i.e. nearest
 * 1/8"); ignored in metric mode.
 */
export function formatLength(mm: Mm, mode: LengthMode, precision = 8): string {
  const sign = mm < 0 ? '-' : '';
  const abs = Math.abs(mm);

  if (mode === 'metric') {
    return `${sign}${abs.toFixed(1)}mm`;
  }

  const totalInches = abs / MM_PER_INCH;
  let feet = Math.floor(totalInches / 12);
  let remainderInches = totalInches - feet * 12;

  let numerator = Math.round(remainderInches * precision);
  if (numerator >= 12 * precision) {
    feet += 1;
    numerator -= 12 * precision;
  }

  const wholeInches = Math.floor(numerator / precision);
  let fracNum = numerator % precision;
  let fracDen = precision;
  if (fracNum > 0) {
    const g = gcd(fracNum, fracDen);
    fracNum /= g;
    fracDen /= g;
  }

  const inchesStr = fracNum > 0 ? `${wholeInches} ${fracNum}/${fracDen}` : `${wholeInches}`;
  return `${sign}${feet}' ${inchesStr}"`;
}
