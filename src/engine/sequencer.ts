import { Song, SongNote, totalNoteHits } from './song';

export type Phase = 'running' | 'waiting' | 'done';

export interface SeqSettings {
  fallBeats: number;
  earlyBeats: number;
  lateBeats: number;
  /** M3+: the tone must be HELD while its bar crosses the hit line. */
  hold: boolean;
}

/**
 * How long the tone may be absent while holding before the game pauses.
 * Absorbs detection flicker and brief re-articulation.
 */
export const GRACE_BEATS = 0.2;

export type InputResult =
  | { kind: 'hit'; completed: boolean }
  | { kind: 'resume' }
  | { kind: 'early' }
  | { kind: 'wrong' }
  | { kind: 'ignored' };

export interface SeqEvents {
  beatCrossed: boolean;
  becameWaiting: boolean;
}

export interface RunStats {
  totalHits: number;
  hits: number;
  firstTryNotes: number;
  totalNotes: number;
  wrong: number;
}

export class Sequencer {
  phase: Phase = 'running';
  songTime = 0;
  noteIndex = 0;
  satisfied: number[] = [];
  stats: RunStats;
  settings: SeqSettings;
  /** True from the strike until start + dur is reached (hold mode). */
  holding = false;
  private song: Song;
  private noteHadMistake = false;
  private sustainMiss = 0;

  constructor(song: Song, settings: SeqSettings) {
    this.song = song;
    this.settings = settings;
    this.stats = {
      totalHits: totalNoteHits(song),
      hits: 0,
      firstTryNotes: 0,
      totalNotes: song.notes.length,
      wrong: 0,
    };
  }

  get current(): SongNote | undefined {
    return this.song.notes[this.noteIndex];
  }

  /**
   * Advances the song. `present` is the set of MIDI notes currently sounding
   * (pressed keys + mic detection) — it drives the sustain check and the
   * auto-resume after a sustain loss.
   */
  update(dtBeats: number, present?: Set<number>): SeqEvents {
    const ev: SeqEvents = { beatCrossed: false, becameWaiting: false };
    if (this.phase === 'done') return ev;

    if (this.phase === 'waiting') {
      // Auto-resume: a fully struck note whose tones are audible again.
      const note = this.current;
      if (
        present &&
        note &&
        this.satisfied.length === note.midi.length &&
        note.midi.every((m) => present.has(m))
      ) {
        this.holding = true;
        this.sustainMiss = 0;
        this.phase = 'running';
      }
      return ev;
    }

    if (dtBeats <= 0) return ev;
    const before = this.songTime;
    this.songTime += dtBeats;
    if (Math.floor(this.songTime) > Math.floor(before)) ev.beatCrossed = true;

    const note = this.current;
    if (!note) return ev;

    if (this.holding) {
      // Hold the tone until the bar has fully crossed the hit line.
      if (this.songTime >= note.start + note.dur) {
        this.completeCurrent();
        return ev;
      }
      if (present && note.midi.some((m) => !present.has(m))) {
        this.sustainMiss += dtBeats;
        if (this.sustainMiss > GRACE_BEATS) {
          this.noteHadMistake = true;
          this.holding = false;
          this.sustainMiss = 0;
          this.phase = 'waiting';
          ev.becameWaiting = true;
        }
      } else {
        this.sustainMiss = 0;
      }
      return ev;
    }

    // Not yet struck: the window must not close without the full note.
    if (this.songTime >= note.start + this.settings.lateBeats) {
      this.noteHadMistake = true;
      this.phase = 'waiting';
      ev.becameWaiting = true;
    }
    return ev;
  }

  input(midi: number): InputResult {
    if (this.phase === 'done') return { kind: 'ignored' };
    const note = this.current;
    if (!note) return { kind: 'ignored' };
    const isExpected = note.midi.includes(midi);
    const already = this.satisfied.includes(midi);

    if (this.phase === 'running') {
      if (!isExpected) {
        if (this.songTime >= note.start - this.settings.fallBeats) {
          this.noteHadMistake = true;
          this.stats.wrong++;
          this.phase = 'waiting';
          return { kind: 'wrong' };
        }
        return { kind: 'ignored' };
      }
      if (already) return { kind: 'ignored' };
      if (this.songTime < note.start - this.settings.earlyBeats) return { kind: 'early' };
      this.satisfied.push(midi);
      this.stats.hits++;
      if (this.satisfied.length === note.midi.length) {
        if (this.settings.hold) {
          // Note is struck — now it must be held until start + dur.
          this.holding = true;
          this.sustainMiss = 0;
          return { kind: 'hit', completed: false };
        }
        this.completeCurrent();
        return { kind: 'hit', completed: true };
      }
      return { kind: 'hit', completed: false };
    }

    // waiting
    if (!isExpected) {
      this.stats.wrong++;
      return { kind: 'wrong' };
    }
    if (!already) {
      this.satisfied.push(midi);
      this.stats.hits++;
    }
    if (this.satisfied.length === note.midi.length) {
      if (this.settings.hold) {
        this.holding = true;
        this.sustainMiss = 0;
        this.phase = 'running';
        return { kind: 'resume' };
      }
      this.completeCurrent();
      if (this.noteIndex < this.song.notes.length) this.phase = 'running';
      return { kind: 'resume' };
    }
    return already ? { kind: 'ignored' } : { kind: 'hit', completed: false };
  }

  private completeCurrent(): void {
    if (!this.noteHadMistake) this.stats.firstTryNotes++;
    this.noteHadMistake = false;
    this.satisfied = [];
    this.holding = false;
    this.sustainMiss = 0;
    this.noteIndex++;
    if (this.noteIndex >= this.song.notes.length) this.phase = 'done';
  }
}
