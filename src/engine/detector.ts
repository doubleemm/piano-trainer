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
  rmsThreshold: 0.01,
  clarityThreshold: 0.5,
  minHz: 180,
  maxHz: 1300,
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
    r[lag] = c / c0;
    if (r[lag] > bestVal) {
      bestVal = r[lag];
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestVal < clarityThreshold) {
    return { hz: null, midi: null, clarity: bestVal, rms };
  }

  // 4. Octave safeguard: the true fundamental is the FIRST strong peak.
  //    Peak-picking at 0.9 × the global maximum, scanning from short lags.
  let chosenLag = bestLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = r[lag];
    if (v >= 0.9 * bestVal && v >= r[lag - 1] && v >= r[lag + 1]) {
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
