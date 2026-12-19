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
  /** Lowest frequency to look for, Hz. */
  minHz?: number;
  /** Highest frequency to look for, Hz. */
  maxHz?: number;
}

const DEFAULTS = {
  // Extended range: low notes down to E2 (~82 Hz) and high notes up to C7
  // (~2093 Hz), so free playing across the piano is recognized — not just
  // the C4–D5 range the bundled songs use.
  rmsThreshold: 0.004,
  clarityThreshold: 0.5,
  minHz: 80,
  maxHz: 2200,
};

/**
 * ACF2+-style detection:
 * 1. gate on RMS (silence → null)
 * 2. trim leading samples before the first zero crossing
 * 3. normalized autocorrelation over the lag range
 * 4. prefer the first strong local maximum over the global one to avoid
 *    octave-below errors
 * 5. parabolic interpolation for sub-sample lag precision
 */
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
  opts: DetectOptions = {}
): PitchResult {
  const { rmsThreshold, clarityThreshold, minHz, maxHz } = { ...DEFAULTS, ...opts };

  // 1. RMS gate
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  if (rms < rmsThreshold) return { hz: null, midi: null, clarity: 0, rms };

  // 2. Trim at the first zero crossing (removes DC / attack bias)
  let start = 0;
  while (start < buf.length - 1 && buf[start] * buf[start + 1] > 0) start++;
  const size = buf.length - start;
  const x = start === 0 ? buf : buf.subarray(start);
  if (size < 16) return { hz: null, midi: null, clarity: 0, rms };

  // 3. Normalized autocorrelation over the interesting lag range
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(size - 2, Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag) return { hz: null, midi: null, clarity: 0, rms };

  let c0 = 0;
  for (let i = 0; i < size; i++) c0 += x[i] * x[i];
  if (c0 === 0) return { hz: null, midi: null, clarity: 0, rms };

  const r = new Float32Array(maxLag + 2);
  let bestLag = -1;
  let bestVal = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0;
    for (let i = 0; i + lag < size; i++) c += x[i] * x[i + lag];
    // Unbiased normalization: divide by the overlap length, not by c0 alone.
    // The biased form decays linearly with lag, which pushes the main-lobe
    // remnant at short lags above the true period peak of low notes.
    r[lag] = (c * size) / (c0 * (size - lag));
    // Only interior lags qualify as the global maximum: at minLag the left
    // neighbour is never computed, and low notes are still inside their ACF
    // main lobe there — a fake "peak" that starves the octave scan.
    if (lag > minLag && lag < maxLag && r[lag] > bestVal) {
      bestVal = r[lag];
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestVal < clarityThreshold) {
    return { hz: null, midi: null, clarity: bestVal, rms };
  }

  // 4. Octave safeguard: the true fundamental is the FIRST strong peak.
  //    Peak-picking at 0.95 × the global maximum, scanning from short lags —
  //    high piano notes have strong second harmonics whose half-period peak
  //    must not win.
  let chosenLag = bestLag;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    const v = r[lag];
    if (v >= 0.95 * bestVal && v >= r[lag - 1] && v >= r[lag + 1]) {
      chosenLag = lag;
      break;
    }
  }

  // 5. Parabolic interpolation around the chosen lag
  const y0 = r[chosenLag - 1] ?? 0;
  const y1 = r[chosenLag];
  const y2 = r[chosenLag + 1] ?? 0;
  const denom = 2 * (2 * y1 - y0 - y2);
  const shift = denom !== 0 ? (y2 - y0) / denom : 0;
  const lag = chosenLag + Math.max(-1, Math.min(1, shift));
  const hz = sampleRate / lag;

  const clarity = r[chosenLag];
  if (hz < minHz || hz > maxHz) return { hz: null, midi: null, clarity, rms };
  return { hz, midi: midiFromHz(hz), clarity, rms };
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
