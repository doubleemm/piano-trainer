import { useCallback, useEffect, useRef, useState } from 'react';
import { Metronome } from './engine/metronome';
import { Sfx } from './engine/sfx';
import { Sequencer, RunStats } from './engine/sequencer';
import { Song, songRange } from './engine/song';
import { computeLayout, keyAtPoint, Layout } from './render/layout';
import { draw, Flash, FLASH_MS } from './render/draw';
import { SONGS } from './songs';
import DoneOverlay from './ui/DoneOverlay';
import SettingsPanel, { AppSettings, loadSettings, saveSettings } from './ui/SettingsPanel';
import StartOverlay from './ui/StartOverlay';
import TopBar from './ui/TopBar';

interface Run {
  song: Song;
  seq: Sequencer;
  layout: Layout;
  flashes: Flash[];
}

type Screen = 'start' | 'play' | 'done';

export default function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [activeSong, setActiveSong] = useState<Song | null>(null);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [panelOpen, setPanelOpen] = useState(false);
  const [finalStats, setFinalStats] = useState<RunStats | null>(null);
  const [notePos, setNotePos] = useState('0/0');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const runRef = useRef<Run | null>(null);
  const audioRef = useRef<{ metro: Metronome; sfx: Sfx } | null>(null);
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastNoteIndexRef = useRef(-1);

  const getAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = { metro: new Metronome(), sfx: new Sfx() };
    return audioRef.current;
  }, []);

  const startSong = useCallback((song: Song) => {
    const a = getAudio();
    a.metro.unlock();
    a.sfx.unlock();
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth ?? 390;
    const h = canvas?.clientHeight ?? 700;
    const range = songRange(song);
    runRef.current = {
      song,
      seq: new Sequencer(song, {
        fallBeats: settingsRef.current.fallBeats,
        earlyBeats: settingsRef.current.earlyBeats,
        lateBeats: settingsRef.current.lateBeats,
      }),
      layout: computeLayout(w, h, range.low, range.high),
      flashes: [],
    };
    lastNoteIndexRef.current = -1;
    setFinalStats(null);
    setActiveSong(song);
    setNotePos(`0/${song.notes.length}`);
    setScreen('play');
  }, [getAudio]);

  const stopRun = useCallback(() => {
    runRef.current = null;
    setActiveSong(null);
    setPanelOpen(false);
    setScreen('start');
  }, []);

  // main loop
  useEffect(() => {
    if (screen !== 'play') return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const run = runRef.current;
      const canvas = canvasRef.current;
      if (!run || !canvas) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const range = songRange(run.song);
        run.layout = computeLayout(w, h, range.low, range.high);
      }

      run.flashes = run.flashes.filter((f) => now - f.t0 < FLASH_MS);

      if (!panelOpenRef.current) {
        const ev = run.seq.update(dt * (run.song.bpm / 60));
        if (ev.beatCrossed && settingsRef.current.metronome) {
          const beat = Math.floor(run.seq.songTime);
          getAudio().metro.click(beat % run.song.beatsPerBar === 0);
        }
        if (run.seq.phase === 'done') {
          setFinalStats({ ...run.seq.stats });
          setScreen('done');
          return;
        }
      }

      if (barRef.current) {
        barRef.current.style.width = `${(run.seq.noteIndex / run.song.notes.length) * 100}%`;
      }
      if (run.seq.noteIndex !== lastNoteIndexRef.current) {
        lastNoteIndexRef.current = run.seq.noteIndex;
        setNotePos(`${run.seq.noteIndex}/${run.song.notes.length}`);
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw(ctx, run.layout, {
          song: run.song,
          phase: run.seq.phase,
          songTime: run.seq.songTime,
          noteIndex: run.seq.noteIndex,
          satisfied: run.seq.satisfied,
          fallBeats: run.seq.settings.fallBeats,
          flashes: run.flashes,
          now,
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen, getAudio]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const run = runRef.current;
    const canvas = canvasRef.current;
    if (!run || !canvas || panelOpenRef.current || run.seq.phase === 'done') return;
    const rect = canvas.getBoundingClientRect();
    const midi = keyAtPoint(e.clientX - rect.left, e.clientY - rect.top, run.layout);
    if (midi == null) return;
    const res = run.seq.input(midi);
    const s = settingsRef.current;
    const now = performance.now();
    if (res.kind === 'hit' || res.kind === 'resume') {
      run.flashes.push({ midi, kind: 'good', t0: now });
      if (s.sfx) getAudio().sfx.good();
    } else if (res.kind === 'wrong') {
      run.flashes.push({ midi, kind: 'bad', t0: now });
      if (s.sfx) getAudio().sfx.bad();
    } else if (res.kind === 'early') {
      run.flashes.push({ midi, kind: 'early', t0: now });
      if (s.sfx) getAudio().sfx.early();
    }
  }, [getAudio]);

  return (
    <div className="app">
      <TopBar
        title={activeSong ? activeSong.title : 'Piano-Trainer'}
        notePos={notePos}
        onSettings={() => {
          if (screen === 'play') setPanelOpen(true);
        }}
        barRef={barRef}
      />
      <div className="stage">
        <canvas ref={canvasRef} onPointerDown={onPointerDown} />
        {screen === 'start' && <StartOverlay songs={SONGS} onStart={startSong} />}
        {screen === 'done' && activeSong && finalStats && (
          <DoneOverlay
            title={activeSong.title}
            stats={finalStats}
            onRestart={() => startSong(activeSong)}
            onPickSong={stopRun}
          />
        )}
        {screen === 'play' && panelOpen && (
          <SettingsPanel
            settings={settings}
            onChange={(s) => {
              setSettings(s);
              saveSettings(s);
              const run = runRef.current;
              if (run) {
                run.seq.settings = {
                  fallBeats: s.fallBeats,
                  earlyBeats: s.earlyBeats,
                  lateBeats: s.lateBeats,
                };
              }
            }}
            onResume={() => setPanelOpen(false)}
            onExit={stopRun}
          />
        )}
        <div className="landscape-hint">Bitte das Gerät im Hochformat halten 🎹</div>
      </div>
    </div>
  );
}
