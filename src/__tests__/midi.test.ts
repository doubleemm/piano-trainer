import { describe, expect, it } from 'vitest';
import { isBlackKey, midiName } from '../engine/midi';

describe('midiName', () => {
  it('formats midi numbers as German note names', () => {
    expect(midiName(60)).toBe('C4');
    expect(midiName(61)).toBe('C#4');
    expect(midiName(69)).toBe('A4');
    expect(midiName(70)).toBe('B4'); // German B = English A#/B♭
    expect(midiName(71)).toBe('H4'); // German H = English B
    expect(midiName(72)).toBe('C5');
    expect(midiName(83)).toBe('H5');
  });

  it('handles edge values', () => {
    expect(midiName(0)).toBe('C-1');
    expect(midiName(-5)).toBe('?');
    expect(midiName(128)).toBe('?');
  });
});

describe('isBlackKey', () => {
  it('detects black keys', () => {
    expect(isBlackKey(61)).toBe(true); // C#4
    expect(isBlackKey(63)).toBe(true); // D#4
    expect(isBlackKey(66)).toBe(true); // F#4
    expect(isBlackKey(68)).toBe(true); // G#4
    expect(isBlackKey(70)).toBe(true); // A#4
  });

  it('detects white keys', () => {
    expect(isBlackKey(60)).toBe(false); // C4
    expect(isBlackKey(62)).toBe(false); // D4
    expect(isBlackKey(64)).toBe(false); // E4
    expect(isBlackKey(65)).toBe(false); // F4
    expect(isBlackKey(67)).toBe(false); // G4
    expect(isBlackKey(71)).toBe(false); // B4
  });
});
