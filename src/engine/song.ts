export interface SongNote {
  /** 1–3 MIDI numbers, strictly ascending (1 = monophonic note, 2–3 = chord). */
  midi: number[];
  /** Start in beats from the beginning of the song. */
  start: number;
  /** Duration in beats. */
  dur: number;
}

export interface Song {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  beatsPerBar: number;
  notes: SongNote[];
}

/** Returns a list of human-readable problems; empty list = valid. */
export function validateSong(song: Song): string[] {
  const errors: string[] = [];
  if (!song.id) errors.push('missing id');
  if (!song.title) errors.push('missing title');
  if (!Number.isFinite(song.bpm) || song.bpm <= 0) errors.push('bpm must be > 0');
  if (!Number.isInteger(song.beatsPerBar) || song.beatsPerBar <= 0) {
    errors.push('beatsPerBar must be a positive integer');
  }
  if (!Array.isArray(song.notes) || song.notes.length === 0) {
    errors.push('notes must be a non-empty array');
    return errors;
  }
  let prevEnd = -1;
  song.notes.forEach((n, i) => {
    if (!Array.isArray(n.midi) || n.midi.length === 0 || n.midi.length > 3) {
      errors.push(`note ${i}: midi must contain 1–3 notes`);
    } else {
      const sorted = [...n.midi].sort((a, b) => a - b);
      if (JSON.stringify(sorted) !== JSON.stringify(n.midi)) {
        errors.push(`note ${i}: midi must be strictly ascending`);
      }
      for (const m of n.midi) {
        if (!Number.isInteger(m) || m < 0 || m > 127) {
          errors.push(`note ${i}: invalid midi ${m}`);
        }
      }
    }
    if (!Number.isFinite(n.start) || n.start < 0) {
      errors.push(`note ${i}: start must be >= 0`);
    }
    if (!Number.isFinite(n.dur) || n.dur <= 0) {
      errors.push(`note ${i}: dur must be > 0`);
    }
    if (Number.isFinite(n.start) && n.start < prevEnd - 1e-9) {
      errors.push(`note ${i}: overlaps the previous note`);
    }
    if (Number.isFinite(n.start) && Number.isFinite(n.dur)) {
      prevEnd = n.start + n.dur;
    }
  });
  return errors;
}

/**
 * Keyboard range covering the whole song, expanded to full C..B boundaries.
 * Guarantees at most 2 octaves for the bundled songs.
 */
export function songRange(song: Song): { low: number; high: number } {
  let low = Infinity;
  let high = -Infinity;
  for (const n of song.notes) {
    for (const m of n.midi) {
      if (m < low) low = m;
      if (m > high) high = m;
    }
  }
  while (low % 12 !== 0) low--;
  while (high % 12 !== 11) high++;
  return { low, high };
}

export function songDurationBeats(song: Song): number {
  let d = 0;
  for (const n of song.notes) d = Math.max(d, n.start + n.dur);
  return d;
}

/** Total number of individual tones to hit (chords count once per note). */
export function totalNoteHits(song: Song): number {
  return song.notes.reduce((sum, n) => sum + n.midi.length, 0);
}
