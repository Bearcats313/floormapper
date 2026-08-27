// Shared primitive types used across core/. No DOM, no React, no async, no I/O.

export type Mm = number;
export type Id = string; // nanoid, 12 chars
export type Direction = 'E' | 'W' | 'N' | 'S';
export type LengthMode = 'imperial' | 'metric';

export interface Point {
  x: Mm;
  y: Mm;
}
