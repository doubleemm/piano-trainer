import { Song, SongNote, totalNoteHits } from './song';

export type Phase = 'running' | 'waiting' | 'done';

export interface SeqSettings {
  fallBeats: number;
  earlyBeats: number;
  lateBeats: number;
}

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
  private song: Song;
  private noteHadMistake = false;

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

  update(dtBeats: number): SeqEvents {
    const ev: SeqEvents = { beatCrossed: false, becameWaiting: false };
    if (this.phase !== 'running' || dtBeats <= 0) return ev;
    const before = this.songTime;
    this.songTime += dtBeats;
    if (Math.floor(this.songTime) > Math.floor(before)) ev.beatCrossed = true;
    const note = this.current;
    if (note && this.songTime >= note.start + this.settings.lateBeats) {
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
        this.completeCurrent();
        if (this.noteIndex >= this.song.notes.length) this.phase = 'done';
        return { kind: 'hit', completed: true };
      }
      return { kind: 'hit', completed: false };
    }

    // waiting
    if (!isExpected) {
      this.stats.wrong++;
      return { kind: 'wrong' };
    }
    if (already) return { kind: 'ignored' };
    this.satisfied.push(midi);
    this.stats.hits++;
    if (this.satisfied.length === note.midi.length) {
      this.completeCurrent();
      if (this.noteIndex >= this.song.notes.length) this.phase = 'done';
      else this.phase = 'running';
      return { kind: 'resume' };
    }
    return { kind: 'hit', completed: false };
  }

  private completeCurrent(): void {
    if (!this.noteHadMistake) this.stats.firstTryNotes++;
    this.noteHadMistake = false;
    this.satisfied = [];
    this.noteIndex++;
  }
}
