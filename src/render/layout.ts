import { isBlackKey } from '../engine/midi';

export interface KeyRect {
  midi: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  w: number;
  h: number;
  whites: KeyRect[];
  blacks: KeyRect[];
  keyboardTop: number;
  hitLineY: number;
  topInset: number;
  low: number;
  high: number;
  whiteW: number;
  whiteH: number;
  blackW: number;
  blackH: number;
}

/**
 * Piano layout for the range [low..high]. The caller must pass a range that
 * starts on a C and ends on a B (songRange guarantees that).
 * White keys form the base row; black keys sit on the boundaries.
 */
export function computeLayout(w: number, h: number, low: number, high: number): Layout {
  const topInset = 64;
  const keyboardTop = h * 0.74;
  const hitLineY = keyboardTop - Math.max(16, h * 0.035);

  const midiList: number[] = [];
  for (let m = low; m <= high; m++) midiList.push(m);

  const whiteCount = midiList.filter((m) => !isBlackKey(m)).length;
  const whiteW = w / whiteCount;
  const whiteH = h - keyboardTop;
  const blackW = whiteW * 0.62;
  const blackH = whiteH * 0.6;

  const whites: KeyRect[] = [];
  const blacks: KeyRect[] = [];
  let whiteIndex = 0;
  for (const m of midiList) {
    if (isBlackKey(m)) {
      // Black key sits centered on the boundary between the previous and next white key.
      const boundary = whiteIndex * whiteW;
      blacks.push({ midi: m, x: boundary - blackW / 2, y: keyboardTop, w: blackW, h: blackH });
    } else {
      whites.push({ midi: m, x: whiteIndex * whiteW, y: keyboardTop, w: whiteW, h: whiteH });
      whiteIndex++;
    }
  }

  return {
    w,
    h,
    whites,
    blacks,
    keyboardTop,
    hitLineY,
    topInset,
    low,
    high,
    whiteW,
    whiteH,
    blackW,
    blackH,
  };
}

/** Hit test: black keys win (they are drawn on top), then white keys. */
export function keyAtPoint(x: number, y: number, layout: Layout): number | null {
  if (y < layout.keyboardTop) return null;
  for (const b of layout.blacks) {
    if (x >= b.x && x <= b.x + b.w && y <= b.y + b.h) {
      return b.midi;
    }
  }
  for (const k of layout.whites) {
    if (x >= k.x && x <= k.x + k.w) {
      return k.midi;
    }
  }
  return null;
}
