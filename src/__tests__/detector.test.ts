import { describe, expect, it } from 'vitest';
import { detectPitch, detectNotes, hzOfMidi, midiFromHz } from '../engine/detector';

const SAMPLE_RATE = 48000;
const WINDOW = 8192; // 170.7 ms — the size the mic feeds the chord detector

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

function tone(midi: number, samples: number, amplitude: number): Float32Array {
  return sine(hzOfMidi(midi), (samples / SAMPLE_RATE) * 1000, amplitude);
}

function mix(...bufs: Float32Array[]): Float32Array {
  const out = new Float32Array(bufs[0].length);
  for (const b of bufs) for (let i = 0; i < out.length; i++) out[i] += b[i];
  return out;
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
    expect(detectPitch(sine(493.88, 60), SAMPLE_RATE).midi).toBe(71); // H4
    expect(detectPitch(sine(987.77, 40), SAMPLE_RATE).midi).toBe(83); // H5
  });

  it('detects notes below C4', () => {
    expect(detectPitch(sine(130.81, 80), SAMPLE_RATE).midi).toBe(48); // C3
    expect(detectPitch(sine(110.0, 80), SAMPLE_RATE).midi).toBe(45); // A2
    expect(detectPitch(sine(98.0, 90), SAMPLE_RATE).midi).toBe(43); // G2
  });

  it('detects the deep bass (user report: C2, C#2, D2, C1)', () => {
    expect(detectPitch(sine(65.406, 170), SAMPLE_RATE).midi).toBe(36); // C2
    expect(detectPitch(sine(69.296, 170), SAMPLE_RATE).midi).toBe(37); // C#2
    expect(detectPitch(sine(73.416, 170), SAMPLE_RATE).midi).toBe(38); // D2
    expect(detectPitch(sine(32.703, 170), SAMPLE_RATE).midi).toBe(24); // C1
    expect(detectPitch(sine(27.5, 170), SAMPLE_RATE).midi).toBe(21); // A0
  });

  it('detects high notes up to C8 (user report: C#7/D7 were an octave low)', () => {
    expect(detectPitch(sine(1318.51, 40), SAMPLE_RATE).midi).toBe(88); // E6
    expect(detectPitch(sine(1396.91, 40), SAMPLE_RATE).midi).toBe(89); // F6
    expect(detectPitch(sine(2093.0, 40), SAMPLE_RATE).midi).toBe(96); // C7
    expect(detectPitch(sine(2217.46, 40), SAMPLE_RATE).midi).toBe(97); // C#7
    expect(detectPitch(sine(2349.32, 40), SAMPLE_RATE).midi).toBe(98); // D7
    expect(detectPitch(sine(2793.83, 40), SAMPLE_RATE).midi).toBe(101); // F7
    expect(detectPitch(sine(4186.01, 40), SAMPLE_RATE).midi).toBe(108); // C8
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

describe('detectNotes (closed-set chord detection)', () => {
  const TRIAD = [60, 64, 67]; // C4 + E4 + G4

  it('detects all tones of a played C major triad', () => {
    const buf = mix(
      tone(60, WINDOW, 0.15),
      tone(64, WINDOW, 0.15),
      tone(67, WINDOW, 0.15)
    );
    const res = detectNotes(buf, SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toEqual([60, 64, 67]);
  });

  it('detects a single chord tone and ignores the others', () => {
    const res = detectNotes(tone(64, WINDOW, 0.15), SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toEqual([64]);
    const e4 = res.notes.find((n) => n.midi === 64)!;
    expect(e4.amplitude).toBeGreaterThan(0.1);
  });

  it('rejects a loud neighbouring semitone (C#4) when C4 is expected', () => {
    const res = detectNotes(tone(61, WINDOW, 0.4), SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toEqual([]);
  });

  it('rejects an octave above (C5) when C4 is expected', () => {
    const res = detectNotes(tone(72, WINDOW, 0.2), SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toEqual([]);
  });

  it('keeps a quieter tone of an unbalanced chord', () => {
    const buf = mix(tone(60, WINDOW, 0.2), tone(64, WINDOW, 0.05));
    const res = detectNotes(buf, SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toContain(60);
    expect(res.presentMidi).toContain(64);
    expect(res.presentMidi).not.toContain(67);
  });

  it('returns nothing for silence', () => {
    const res = detectNotes(new Float32Array(WINDOW), SAMPLE_RATE, TRIAD);
    expect(res.presentMidi).toEqual([]);
  });
});
