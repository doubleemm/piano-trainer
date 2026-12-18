const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Human-readable name for a MIDI number, e.g. 60 -> "C4". */
export function midiName(midi: number): string {
  if (midi < 0 || midi > 127) return '?';
  return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

/** True for C#, D#, F#, G#, A# (pitch classes 1, 3, 6, 8, 10). */
export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}
