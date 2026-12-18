import { describe, expect, it } from 'vitest';
import { Song, songRange, totalNoteHits, validateSong } from '../engine/song';
import { SONGS } from '../songs';

const good: Song = {
  id: 'x',
  title: 'X',
  subtitle: '',
  bpm: 100,
  beatsPerBar: 4,
  notes: [
    { midi: [60, 64], start: 0, dur: 1 },
    { midi: [62], start: 1, dur: 1 },
  ],
};

describe('validateSong', () => {
  it('accepts a valid song', () => {
    expect(validateSong(good)).toEqual([]);
  });

  it('rejects overlapping notes', () => {
    const bad: Song = {
      ...good,
      notes: [
        { midi: [60], start: 0, dur: 2 },
        { midi: [62], start: 1, dur: 1 },
      ],
    };
    expect(validateSong(bad).some((e) => e.includes('overlaps'))).toBe(true);
  });

  it('rejects unsorted chord midi', () => {
    const bad: Song = {
      ...good,
      notes: [{ midi: [64, 60], start: 0, dur: 1 }],
    };
    expect(validateSong(bad).some((e) => e.includes('ascending'))).toBe(true);
  });

  it('rejects out-of-range midi', () => {
    const bad: Song = {
      ...good,
      notes: [{ midi: [200], start: 0, dur: 1 }],
    };
    expect(validateSong(bad).some((e) => e.includes('invalid midi'))).toBe(true);
  });

  it('rejects too many chord tones', () => {
    const bad: Song = {
      ...good,
      notes: [{ midi: [60, 62, 64, 67], start: 0, dur: 1 }],
    };
    expect(validateSong(bad).some((e) => e.includes('1–3'))).toBe(true);
  });

  it('rejects invalid bpm', () => {
    const bad = { ...good, bpm: 0 } as Song;
    expect(validateSong(bad).some((e) => e.includes('bpm'))).toBe(true);
  });
});

describe('bundled songs', () => {
  it('all registered songs are valid', () => {
    for (const s of SONGS) {
      expect(validateSong(s)).toEqual([]);
    }
  });

  it('note counts are as designed', () => {
    const byId = Object.fromEntries(SONGS.map((s) => [s.id, s]));
    expect(totalNoteHits(byId.twinkle)).toBe(14);
    expect(totalNoteHits(byId['haenschen-klein'])).toBe(14);
    expect(totalNoteHits(byId['akkord-uebung'])).toBe(24);
  });

  it('ranges are expanded to C..B', () => {
    const byId = Object.fromEntries(SONGS.map((s) => [s.id, s]));
    expect(songRange(byId.twinkle)).toEqual({ low: 60, high: 71 });
    expect(songRange(byId['haenschen-klein'])).toEqual({ low: 60, high: 71 });
    expect(songRange(byId['akkord-uebung'])).toEqual({ low: 60, high: 83 });
  });
});
