import { Layout, KeyRect } from './layout';
import { isBlackKey, midiName } from '../engine/midi';
import { Song } from '../engine/song';

export interface Flash {
  midi: number;
  kind: 'good' | 'bad' | 'early';
  t0: number;
}

export const FLASH_MS = 220;

/** Live detection diagnostics rendered into the play area (settings: debug). */
export type DebugInfo =
  | { kind: 'mono'; name: string; hz: number; clarity: number; level: number }
  | {
      kind: 'chord';
      level: number;
      tones: Array<{ name: string; amp: number; present: boolean }>;
    };

export interface DrawState {
  song: Song;
  phase: 'running' | 'waiting' | 'done';
  songTime: number;
  noteIndex: number;
  satisfied: number[];
  fallBeats: number;
  flashes: Flash[];
  now: number;
  /** True while the current note is struck and being held (hold mode). */
  holding: boolean;
  debug: DebugInfo | null;
}

const COLOR_RUNNING = '#38bdf8';
const COLOR_WAITING = '#f59e0b';
const COLOR_DONE = '#22c55e';
const COLOR_PAST = 'rgba(148, 163, 184, 0.35)';

export function draw(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  const { w, h, keyboardTop, topInset } = layout;

  // 1. Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  // 2. Play area
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, topInset, w, keyboardTop - topInset);

  drawBars(ctx, layout, st);
  drawHitLine(ctx, layout, st);
  drawDebug(ctx, layout, st);
  drawFlashes(ctx, layout, st);
  drawKeys(ctx, layout, st);
  if (st.phase === 'waiting') {
    drawWaitingHint(ctx, layout, st);
  }
}

function pxPerBeat(layout: Layout, fallBeats: number): number {
  return (layout.hitLineY - layout.topInset) / fallBeats;
}

function findKey(midi: number, layout: Layout): KeyRect | null {
  for (const b of layout.blacks) {
    if (b.midi === midi) return b;
  }
  for (const k of layout.whites) {
    if (k.midi === midi) return k;
  }
  return null;
}

function barWidth(key: KeyRect, layout: Layout): number {
  return (isBlackKey(key.midi) ? layout.blackW : layout.whiteW) * 0.85;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawBars(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  const pxb = pxPerBeat(layout, st.fallBeats);
  const { notes } = st.song;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, layout.topInset, layout.w, layout.hitLineY - layout.topInset + 4);
  ctx.clip();

  const drawNote = (idx: number, color: (midi: number) => string) => {
    const n = notes[idx];
    const barBottom = layout.hitLineY - (n.start - st.songTime) * pxb;
    const barTop = layout.hitLineY - (n.start + n.dur - st.songTime) * pxb;
    for (const m of n.midi) {
      const key = findKey(m, layout);
      if (!key) continue;
      const cx = key.x + key.w / 2;
      const bw = barWidth(key, layout);
      ctx.fillStyle = color(m);
      roundRect(ctx, cx - bw / 2, barTop, bw, Math.max(2, barBottom - barTop), 6);
      ctx.fill();
    }
  };

  // The note just completed may still be visible — draw it faded.
  if (st.noteIndex > 0) {
    drawNote(st.noteIndex - 1, () => COLOR_PAST);
  }
  // Current and upcoming notes
  for (let i = st.noteIndex; i < notes.length; i++) {
    const n = notes[i];
    const barBottom = layout.hitLineY - (n.start - st.songTime) * pxb;
    const barTop = layout.hitLineY - (n.start + n.dur - st.songTime) * pxb;
    if (barBottom < layout.topInset) break; // fully above the visible area
    if (barTop > layout.hitLineY + 4) continue; // not on screen yet
    drawNote(i, (m) =>
      i === st.noteIndex && (st.holding || st.satisfied.includes(m))
        ? COLOR_DONE
        : st.phase === 'waiting' && i === st.noteIndex
          ? COLOR_WAITING
          : COLOR_RUNNING
    );
  }
  ctx.restore();
}

function drawHitLine(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  ctx.strokeStyle = st.phase === 'waiting' ? '#f59e0b' : '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(0, layout.hitLineY);
  ctx.lineTo(layout.w, layout.hitLineY);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawFlashes(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  for (const f of st.flashes) {
    const key = findKey(f.midi, layout);
    if (!key) continue;
    const alpha = Math.max(0, 1 - (st.now - f.t0) / FLASH_MS);
    ctx.fillStyle =
      f.kind === 'good'
        ? `rgba(74, 222, 128, ${alpha * 0.45})`
        : f.kind === 'bad'
          ? `rgba(239, 68, 68, ${alpha * 0.45})`
          : `rgba(251, 191, 36, ${alpha * 0.45})`;
    ctx.beginPath();
    ctx.arc(key.x + key.w / 2, key.y, key.w * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawKeys(ctx: CanvasRenderingContext2D, layout: Layout, _st: DrawState): void {
  // White keys
  for (const k of layout.whites) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(k.x, k.y, k.w, k.h);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.strokeRect(k.x + 0.5, k.y + 0.5, k.w - 1, k.h - 1);
    ctx.fillStyle = '#475569';
    ctx.font = `${Math.max(9, Math.min(13, k.w * 0.28))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(midiName(k.midi), k.x + k.w / 2, k.y + k.h - 6);
  }
  // Black keys
  for (const k of layout.blacks) {
    ctx.fillStyle = '#111827';
    ctx.fillRect(k.x, k.y, k.w, k.h);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(k.x + 0.5, k.y + 0.5, k.w - 1, k.h - 1);
  }
}

function drawDebug(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  const d = st.debug;
  if (!d) return;
  let text: string;
  if (d.kind === 'mono') {
    const hz = d.hz > 0 ? `${d.hz.toFixed(1)} Hz` : '—';
    text = `${d.name} · ${hz} · K ${d.clarity.toFixed(2)} · lvl ${(d.level * 100).toFixed(1)}%`;
  } else {
    const tones = d.tones
      .map((t) => `${t.name} ${(t.amp * 1000).toFixed(0)}${t.present ? '✓' : '·'}`)
      .join('  ');
    text = `${tones} · lvl ${(d.level * 100).toFixed(1)}%`;
  }
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
  ctx.fillRect(4, layout.topInset + 4, w, 18);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(text, 10, layout.topInset + 8);
}

function drawWaitingHint(ctx: CanvasRenderingContext2D, layout: Layout, st: DrawState): void {
  const n = st.song.notes[st.noteIndex];
  if (!n) return;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(0, 0, layout.w, layout.topInset);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const names = n.midi.map(midiName).join(' + ');
  ctx.fillText(`Pausiert – spiel: ${names}`, layout.w / 2, layout.topInset / 2);
}
