import { describe, expect, it } from 'vitest';
import { detectPitch, midiFromHz } from '../engine/detector';

const SAMPLE_RATE = 48000;

function sine(hz: number, ms: number, amplitude = 0.5, harmonics = 0): Float32Array {
  const len = Math.round((ms / 1000) * SAMPLE_RATE);
  const buf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let v = Math.sin(2 * Math.PI * hz * t);
    for (let h = 2; h <= 2 + harmonics - 1; h++) {
      v += (1 / h) * Math.sin(2 * Math.PI * hz * h * t);
    }
    buf[i] = amplitude * v;
  }
  return buf;
}

describe('midiFromHz', () => {
  it('maps concert pitch to MIDI numbers', () => {
    expect(midiFromHz(440)).toBe(69); // A4
    expect(midiFromHz(261.63)).toBe(60); // C4
    expect(midiFromHz(293.66)).toBe(62); // D4
    expect(midiFromHz(987.77)).toBe(83); // B5
  });

  it('rounds to the nearest semitone', () => {
    expect(midiFromHz(442)).toBe(69); // slightly sharp A4
    expect(midiFromHz(466.16)).toBe(70); // A#4
    expect(midiFromHz(415)).toBe(68); // slightly flat G#4
  });
});

describe('detectPitch', () => {
  it('detects a 440 Hz sine as A4', () => {
    const res = detectPitch(sine(440, 60), SAMPLE_RATE);
    expect(res.hz).toBeGreaterThan(438);
    expect(res.hz).toBeLessThan(442);
    expect(res.midi).toBe(69);
    expect(res.clarity).toBeGreaterThan(0.9);
  });

  it('detects piano-range notes across octaves', () => {
    expect(detectPitch(sine(261.63, 80), SAMPLE_RATE).midi).toBe(60); // C4
    expect(detectPitch(sine(329.63, 80), SAMPLE_RATE).midi).toBe(64); // E4
    expect(detectPitch(sine(493.88, 60), SAMPLE_RATE).midi).toBe(71); // B4
    expect(detectPitch(sine(987.77, 40), SAMPLE_RATE).midi).toBe(83); // B5
  });

  it('finds the fundamental of a harmonic-rich tone', () => {
    const res = detectPitch(sine(261.63, 100, 0.5, 3), SAMPLE_RATE); // C4 + overtones
    expect(res.midi).toBe(60);
  });

  it('returns null for silence', () => {
    const res = detectPitch(new Float32Array(2048), SAMPLE_RATE);
    expect(res.hz).toBeNull();
    expect(res.midi).toBeNull();
    expect(res.rms).toBe(0);
  });

  it('returns null for very quiet input below the RMS gate', () => {
    const res = detectPitch(sine(440, 50, 0.001), SAMPLE_RATE);
    expect(res.hz).toBeNull();
  });
});
