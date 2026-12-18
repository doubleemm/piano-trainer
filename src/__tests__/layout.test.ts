import { describe, expect, it } from 'vitest';
import { computeLayout, keyAtPoint } from '../render/layout';

describe('computeLayout', () => {
  it('creates a C..B keyboard with 7 white and 5 black keys', () => {
    const l = computeLayout(400, 800, 60, 71); // C4..B4
    expect(l.whites).toHaveLength(7);
    expect(l.blacks).toHaveLength(5);
    expect(l.whites[0].midi).toBe(60);
    expect(l.whites[6].midi).toBe(71);
    expect(l.blacks.map((b) => b.midi)).toEqual([61, 63, 66, 68, 70]);
  });

  it('supports a 2-octave range', () => {
    const l = computeLayout(390, 800, 60, 83); // C4..B5
    expect(l.whites).toHaveLength(14);
    expect(l.blacks).toHaveLength(10);
  });

  it('spaces white keys evenly across the width', () => {
    const l = computeLayout(400, 800, 60, 71);
    const ww = 400 / 7;
    expect(l.whiteW).toBeCloseTo(ww);
    expect(l.whites[0].x).toBeCloseTo(0);
    expect(l.whites[3].x).toBeCloseTo(3 * ww);
    expect(l.whites[6].x + l.whiteW).toBeCloseTo(400);
  });

  it('centers black keys on white-key boundaries', () => {
    const l = computeLayout(400, 800, 60, 71);
    const cs4 = l.blacks.find((b) => b.midi === 61)!;
    expect(cs4.x + cs4.w / 2).toBeCloseTo(400 / 7, 5);
    const fs4 = l.blacks.find((b) => b.midi === 66)!;
    expect(fs4.x + fs4.w / 2).toBeCloseTo((4 * 400) / 7, 5);
    expect(cs4.w).toBeCloseTo(l.whiteW * 0.62, 5);
  });

  it('computes keyboard and hit-line positions', () => {
    const l = computeLayout(400, 800, 60, 71);
    expect(l.keyboardTop).toBeCloseTo(800 * 0.74);
    expect(l.hitLineY).toBeLessThan(l.keyboardTop);
    expect(l.hitLineY).toBeGreaterThan(l.topInset);
    expect(l.whiteH).toBeCloseTo(800 - l.keyboardTop);
    expect(l.blackH).toBeCloseTo(l.whiteH * 0.6);
  });
});

describe('keyAtPoint', () => {
  const l = computeLayout(400, 800, 60, 71);
  const ww = 400 / 7;

  it('detects white keys', () => {
    expect(keyAtPoint(ww / 2, l.keyboardTop + l.whiteH / 2, l)).toBe(60);
    expect(keyAtPoint(ww * 4.5, l.keyboardTop + l.whiteH / 2, l)).toBe(67);
  });

  it('detects black keys', () => {
    const cs4 = l.blacks.find((b) => b.midi === 61)!;
    expect(keyAtPoint(cs4.x + cs4.w / 2, l.keyboardTop + 10, l)).toBe(61);
  });

  it('ignores taps above the keyboard', () => {
    expect(keyAtPoint(100, l.keyboardTop - 50, l)).toBeNull();
  });

  it('ignores taps in the white gap below a black key boundary', () => {
    const cs4 = l.blacks.find((b) => b.midi === 61)!;
    // Below the black key, the boundary point falls into the neighboring white keys.
    const r = keyAtPoint(cs4.x + cs4.w / 2, l.keyboardTop + l.whiteH - 5, l);
    expect(r === 60 || r === 62).toBe(true);
  });
});
