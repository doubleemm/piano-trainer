import { describe, expect, it } from 'vitest';
import { Sequencer, SeqSettings } from '../engine/sequencer';
import { Song } from '../engine/song';

const song: Song = {
  id: 't',
  title: 'Test',
  subtitle: '',
  bpm: 60,
  beatsPerBar: 4,
  notes: [
    { midi: [60], start: 2, dur: 1 }, // n0, window [1.7, 2.3]
    { midi: [62], start: 4, dur: 1 }, // n1, window [3.7, 4.3]
    { midi: [64, 67], start: 6, dur: 2 }, // n2 chord, window [5.7, 6.3]
    { midi: [60], start: 9, dur: 2 }, // n3, window [8.7, 9.3]
  ],
};

const settings: SeqSettings = { fallBeats: 4, earlyBeats: 0.3, lateBeats: 0.3 };

describe('Sequencer.update', () => {
  it('advances song time and reports crossed beats', () => {
    const seq = new Sequencer(song, settings);
    const e1 = seq.update(0.5);
    expect(e1.beatCrossed).toBe(false);
    const e2 = seq.update(0.6); // -> 1.1
    expect(e2.beatCrossed).toBe(true);
    expect(seq.songTime).toBeCloseTo(1.1);
  });

  it('freezes time while waiting', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    seq.input(69); // wrong key -> waiting
    expect(seq.phase).toBe('waiting');
    seq.update(10);
    expect(seq.songTime).toBeCloseTo(1.85);
  });

  it('becomes waiting when the window closes without a hit', () => {
    const seq = new Sequencer(song, settings);
    const ev = seq.update(2.35); // past n0 window (2.3)
    expect(ev.becameWaiting).toBe(true);
    expect(seq.phase).toBe('waiting');
  });
});

describe('Sequencer.input', () => {
  it('accepts a correct tap inside the window', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    expect(seq.input(60)).toEqual({ kind: 'hit', completed: true });
    expect(seq.noteIndex).toBe(1);
    expect(seq.stats.hits).toBe(1);
  });

  it('reports too-early taps without progressing', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.5);
    expect(seq.input(60)).toEqual({ kind: 'early' });
    expect(seq.noteIndex).toBe(0);
    expect(seq.phase).toBe('running');
    seq.update(0.35); // -> 1.85, inside window
    expect(seq.input(60)).toEqual({ kind: 'hit', completed: true });
  });

  it('ignores taps on invisible upcoming notes', () => {
    const late: Song = {
      ...song,
      notes: [{ midi: [60], start: 10, dur: 1 }],
    };
    const seq = new Sequencer(late, settings); // visible from beat 6
    seq.update(5);
    expect(seq.input(62)).toEqual({ kind: 'ignored' });
    expect(seq.stats.wrong).toBe(0);
    expect(seq.phase).toBe('running');
  });

  it('wrong key pauses and waits for the correct note', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    seq.input(60); // n0 done
    seq.update(2.0); // -> 3.85, n1 window
    expect(seq.input(69)).toEqual({ kind: 'wrong' });
    expect(seq.phase).toBe('waiting');
    expect(seq.stats.wrong).toBe(1);
    // Correct note resumes
    expect(seq.input(62)).toEqual({ kind: 'resume' });
    expect(seq.phase).toBe('running');
    expect(seq.noteIndex).toBe(2);
  });

  it('chords require all tones', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    seq.input(60); // n0
    seq.update(2.0); // -> 3.85
    seq.input(62); // n1
    seq.update(2.0); // -> 5.85, n2 window
    expect(seq.input(64)).toEqual({ kind: 'hit', completed: false });
    expect(seq.noteIndex).toBe(2); // still on the chord
    expect(seq.input(67)).toEqual({ kind: 'hit', completed: true });
    expect(seq.noteIndex).toBe(3);
  });

  it('chord completed after a mistake resumes', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    seq.input(60); // n0
    seq.update(2.0); // -> 3.85
    seq.input(62); // n1
    seq.update(2.05); // -> 5.9, n2 window
    seq.input(65); // wrong while chord visible -> waiting
    expect(seq.phase).toBe('waiting');
    expect(seq.input(64)).toEqual({ kind: 'hit', completed: false });
    expect(seq.input(67)).toEqual({ kind: 'resume' });
    expect(seq.phase).toBe('running');
  });

  it('missed notes do not count as first try', () => {
    const seq = new Sequencer(song, settings);
    seq.update(2.35); // n0 window missed -> waiting
    expect(seq.input(60)).toEqual({ kind: 'resume' });
    expect(seq.stats.firstTryNotes).toBe(0);
  });

  it('wrong taps while waiting are rejected', () => {
    const seq = new Sequencer(song, settings);
    seq.update(2.35); // waiting on n0
    expect(seq.input(65)).toEqual({ kind: 'wrong' });
    expect(seq.phase).toBe('waiting');
    expect(seq.stats.wrong).toBe(1);
    expect(seq.input(60)).toEqual({ kind: 'resume' });
    expect(seq.noteIndex).toBe(1);
  });

  it('finishes the song and reports stats', () => {
    const seq = new Sequencer(song, settings);
    seq.update(1.85);
    seq.input(60); // n0
    seq.update(2.0); // -> 3.85
    seq.input(62); // n1
    seq.update(2.0); // -> 5.85
    seq.input(64);
    seq.input(67); // n2
    seq.update(3.0); // -> 8.85
    expect(seq.input(60)).toEqual({ kind: 'hit', completed: true });
    expect(seq.phase).toBe('done');
    expect(seq.stats).toEqual({
      totalHits: 5,
      hits: 5,
      firstTryNotes: 4,
      totalNotes: 4,
      wrong: 0,
    });
    expect(seq.input(60)).toEqual({ kind: 'ignored' });
    expect(seq.update(1)).toEqual({ beatCrossed: false, becameWaiting: false });
  });
});
