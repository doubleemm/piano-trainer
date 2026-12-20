/**
 * Monophonic pitch detection via normalized autocorrelation.
 *
 * The detector is intentionally framework- and DOM-free so it can be unit
 * tested in Node: it only sees a Float32Array of PCM samples and a sample
 * rate. The app uses the "closed set" approach — it knows which note it
 * expects and only needs the detector to answer "which note is playing
 * right now, and how confidently".
 */

export interface PitchResult {
  /** Detected frequency in Hz, or null when the input is (near) silent. */
  hz: number | null;
  /** Nearest MIDI note for hz, or null when silent. */
  midi: number | null;
  /** Normalized autocorrelation peak, 0..1 — how "tonal" the input is. */
  clarity: number;
  /** Root mean square of the input, 0..1 — how loud the input is. */
  rms: number;
}

/** MIDI note number for a frequency (A4 = 440 Hz = 69), rounded to nearest. */
export function midiFromHz(hz: number): number {
  return Math.round(69 + 12 * Math.log2(hz / 440));
}

export interface DetectOptions {
  /** Ignore signals below this RMS (0..1). */
  rmsThreshold?: number;
  /** Ignore detections below this clarity (0..1). */
  clarityThreshold?: number;
}

const DEFAULTS = {
  rmsThreshold: 0.004,
  clarityThreshold: 0.5,
};

/** Band 1: full-rate analysis on the first half of the window. */
const HIGH_BAND = { minHz: 200, maxHz: 4190 };
/** Band 2: ×4-decimated full window (≈170 ms at 48 kHz) — piano bass to A0. */
const LOW_BAND = { minHz: 27, maxHz: 205 };
const DECIMATION = 4;

/** Crude averaging decimator — good enough to low-pass before the bass search. */
function decimate(x: Float32Array, factor: number): Float32Array {
  const n = Math.floor(x.length / factor);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < factor; j++) s += x[i * factor + j];
    out[i] = s / factor;
  }
  return out;
}

/**
 * Unbiased normalized autocorrelation over [minHz..maxHz] of one band:
 * 1. trim leading samples before the first zero crossing
 * 2. normalized autocorrelation with overlap correction (unbiased — the
 *    biased form decays linearly with lag and buries the period peaks of
 *    low notes under the main-lobe remnant)
 * 3. pick the FIRST strong local maximum (0.95 × global max), scanning from
 *    short lags — avoids octave-below errors
 * 4. parabolic interpolation for sub-sample lag precision
 * When no genuine local maximum exists (e.g. the main lobe of a note that
 * is below this band's range), returns null instead of falling back to the
 * boundary maximum.
 */
function acfPitch(
  x: Float32Array,
  sampleRate: number,
  band: { minHz: number; maxHz: number },
  clarityThreshold: number
): { hz: number | null; midi: number | null; clarity: number } {
  const size = x.length;

  // Trim at the first zero crossing (removes DC / attack bias)
  let start = 0;
  while (start < size - 1 && x[start] * x[start + 1] > 0) start++;
  const len = size - start;
  const s = start === 0 ? x : x.subarray(start);
  if (len < 16) return { hz: null, midi: null, clarity: 0 };

  const minLag = Math.max(2, Math.floor(sampleRate / band.maxHz));
  const maxLag = Math.min(len - 3, Math.ceil(sampleRate / band.minHz));
  if (maxLag <= minLag + 2) return { hz: null, midi: null, clarity: 0 };

  // Fill two extra lags on each side so peak checks never read unfilled cells
  const loFill = Math.max(2, minLag - 2);
  const hiFill = Math.min(len - 1, maxLag + 2);

  let c0 = 0;
  for (let i = 0; i < len; i++) c0 += s[i] * s[i];
  if (c0 === 0) return { hz: null, midi: null, clarity: 0 };

  const r = new Float32Array(hiFill + 2);
  let bestLag = -1;
  let bestVal = 0;
  for (let lag = loFill; lag <= hiFill; lag++) {
    let c = 0;
    for (let i = 0; i + lag < len; i++) c += s[i] * s[i + lag];
    r[lag] = (c * len) / (c0 * (len - lag));
    if (lag >= minLag && lag <= maxLag && r[lag] > bestVal) {
      bestVal = r[lag];
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestVal < clarityThreshold) {
    return { hz: null, midi: null, clarity: bestVal };
  }

  let chosenLag = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = r[lag];
    if (v >= 0.95 * bestVal && v >= r[lag - 1] && v >= r[lag + 1]) {
      chosenLag = lag;
      break;
    }
  }
  if (chosenLag < 0) return { hz: null, midi: null, clarity: bestVal };

  // Parabolic interpolation around the chosen lag
  const y0 = r[chosenLag - 1];
  const y1 = r[chosenLag];
  const y2 = r[chosenLag + 1];
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = denom !== 0 ? (y2 - y0) / denom : 0;
  const lag = chosenLag + Math.max(-1, Math.min(1, shift));
  const hz = sampleRate / lag;

  const clarity = r[chosenLag];
  if (hz < band.minHz || hz > band.maxHz) return { hz: null, midi: null, clarity };
  return { hz, midi: midiFromHz(hz), clarity };
}

/**
 * Two-band pitch detection across the whole piano:
 * - Band 1 (full rate, 200–4190 Hz) answers first; its short window has the
 *   resolution high notes need.
 * - Band 2 (×4 decimated, 27–205 Hz) only runs when band 1 found nothing —
 *   the long 170 ms window resolves the bass fundamental correctly instead
 *   of locking onto its overtones.
 */
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
  opts: DetectOptions = {}
): PitchResult {
  const { rmsThreshold, clarityThreshold } = { ...DEFAULTS, ...opts };

  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  if (rms < rmsThreshold) return { hz: null, midi: null, clarity: 0, rms };

  const p1 = acfPitch(buf.subarray(0, Math.ceil(buf.length / 2)), sampleRate, HIGH_BAND, clarityThreshold);
  if (p1.hz != null) return { hz: p1.hz, midi: p1.midi, clarity: p1.clarity, rms };

  const dec = decimate(buf, DECIMATION);
  const p2 = acfPitch(dec, sampleRate / DECIMATION, LOW_BAND, clarityThreshold);
  return { hz: p2.hz, midi: p2.midi, clarity: p2.clarity, rms };
}

// ---------------------------------------------------------------------------
// M3: closed-set chord detection.
//
// The app knows which 2–3 tones the current chord expects. For each expected
// tone we measure the amplitude of its exact fundamental frequency in the
// signal (Hann-windowed DFT at arbitrary frequency via a recursive
// oscillator). A tone counts as present when it clears an absolute floor and
// a fraction of the loudest expected tone. Triad tones never coincide with
// each other's harmonics in equal temperament, which makes this robust; the
// long analysis window (8192 samples) keeps neighbouring-semitone leakage
// around/below 1 %.
// ---------------------------------------------------------------------------

export interface NotePresence {
  midi: number;
  hz: number;
  /** Estimated amplitude of the fundamental, ~0..1 (1 = full-scale sine). */
  amplitude: number;
  present: boolean;
}

export interface ChordResult {
  rms: number;
  notes: NotePresence[];
  /** Expected tones detected as present, in ascending order. */
  presentMidi: number[];
}

export interface DetectNotesOptions {
  /** Ignore signals below this RMS (0..1). */
  rmsThreshold?: number;
  /** Absolute amplitude floor for a tone to count as present. */
  ampFloor?: number;
  /** A tone must reach this fraction of the loudest expected tone. */
  relFactor?: number;
}

const NOTES_DEFAULTS = {
  // Phone mics pick up distant pianos faintly — keep the floors low; the
  // 8192-sample window keeps semitone leakage ~1 %, far below the floor.
  rmsThreshold: 0.004,
  ampFloor: 0.01,
  relFactor: 0.15,
};

/** Frequency of a MIDI note in Hz (A4 = 440). */
export function hzOfMidi(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const hannCache = new Map<number, Float32Array>();
function hannWindow(size: number): Float32Array {
  let w = hannCache.get(size);
  if (!w) {
    w = new Float32Array(size);
    for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    hannCache.set(size, w);
  }
  return w;
}

/** Amplitude of the exact frequency component, normalized by the window sum. */
function toneAmplitude(
  x: Float32Array,
  win: Float32Array,
  hz: number,
  sampleRate: number
): number {
  const n = x.length;
  const dw = (2 * Math.PI * hz) / sampleRate;
  const cw = Math.cos(dw);
  const sw = Math.sin(dw);
  let cRe = 1; // complex oscillator e^{-j w i}
  let cIm = 0;
  let re = 0;
  let im = 0;
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const s = x[i] * win[i];
    wsum += win[i];
    re += s * cRe;
    im += s * cIm;
    const nRe = cRe * cw + cIm * sw;
    cIm = cIm * cw - cRe * sw;
    cRe = nRe;
  }
  const mag = Math.sqrt(re * re + im * im);
  return (2 * mag) / Math.max(1, wsum);
}

export function detectNotes(
  buf: Float32Array,
  sampleRate: number,
  targets: number[],
  opts: DetectNotesOptions = {}
): ChordResult {
  const { rmsThreshold, ampFloor, relFactor } = { ...NOTES_DEFAULTS, ...opts };

  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  if (rms < rmsThreshold || targets.length === 0) {
    return { rms, notes: [], presentMidi: [] };
  }

  const win = hannWindow(buf.length);
  let maxAmp = 0;
  const notes: NotePresence[] = targets.map((m) => {
    const hz = hzOfMidi(m);
    const amplitude = toneAmplitude(buf, win, hz, sampleRate);
    if (amplitude > maxAmp) maxAmp = amplitude;
    return { midi: m, hz, amplitude, present: false };
  });

  const presentMidi: number[] = [];
  for (const n of notes) {
    n.present = n.amplitude >= ampFloor && n.amplitude >= relFactor * maxAmp;
    if (n.present) presentMidi.push(n.midi);
  }
  return { rms, notes, presentMidi };
}
