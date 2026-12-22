import { useCallback, useEffect, useRef, useState } from 'react';
import { Metronome } from './engine/metronome';
import { Sfx } from './engine/sfx';
import { Sequencer, RunStats } from './engine/sequencer';
import { Song, songRange } from './engine/song';
import { detectPitch, detectNotes } from './engine/detector';
import { MicInput } from './engine/mic';
import { midiName } from './engine/midi';
import { computeLayout, keyAtPoint, Layout } from './render/layout';
import { draw, DebugInfo, Flash, FLASH_MS } from './render/draw';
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

  // M2: microphone note detection
  const [micError, setMicError] = useState<string | null>(null);
  const [micNote, setMicNote] = useState<string | null>(null);
  const [micActive, setMicActive] = useState(false);
  const micRef = useRef<MicInput | null>(null);
  const micLevelFillRef = useRef<HTMLSpanElement>(null);
  const micBufRef = useRef<Float32Array<ArrayBuffer>>(new Float32Array(MicInput.FFT_SIZE));
  const micStableMidiRef = useRef<number | null>(null);
  const micStableCountRef = useRef(0);
  const micLastEmitRef = useRef(0);
  const micNoteUntilRef = useRef(0);
  const micNoteShownRef = useRef<string | null>(null);
  const micHeardRef = useRef<string | null>(null);
  const micChordCountsRef = useRef<Record<number, number>>({});
  const micChordNoteIndexRef = useRef(-1);
  const micSlowLevelRef = useRef(0);
  const micOnsetAtRef = useRef(0);
  const debugRef = useRef<DebugInfo | null>(null);
  /** Currently pressed on-screen keys, by pointer id → midi. */
  const pressedRef = useRef<Map<number, number>>(new Map());
  /** Notes sounding this frame (pressed keys + mic detection) — drives sustain. */
  const presentRef = useRef<Set<number>>(new Set());
  /** Peak-follower amplitude per chord tone of the current note (sustain floors). */
  const chordPeakRef = useRef<Record<number, number>>({});
  const chordNoteIndexRef = useRef(-1);

  const getAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = { metro: new Metronome(), sfx: new Sfx() };
    return audioRef.current;
  }, []);

  /** Requests the microphone (call from a user gesture). On failure the mic
   *  setting reverts and micError explains why. */
  const ensureMic = useCallback((): void => {
    const mic = micRef.current ?? (micRef.current = new MicInput());
    if (mic.active) return;
    setMicError(null);
    mic.start().then(
      () => setMicActive(true),
      () => {
        setMicError('Mikrofon nicht verfügbar – Zugriff im Browser erlauben.');
        const reverted = { ...settingsRef.current, mic: false };
        settingsRef.current = reverted;
        setSettings(reverted);
        saveSettings(reverted);
        mic.stop();
        setMicActive(false);
        setMicNote(null);
      }
    );
  }, []);

  const startSong = useCallback((song: Song) => {
    const a = getAudio();
    a.metro.unlock();
    a.sfx.unlock();
    if (settingsRef.current.mic) ensureMic();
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
        hold: settingsRef.current.hold,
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

  /** Shared input path for taps (M1) and microphone detection (M2). */
  const processInput = useCallback(
    (midi: number): void => {
      const run = runRef.current;
      if (!run || panelOpenRef.current || run.seq.phase === 'done') return;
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
    },
    [getAudio]
  );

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
      presentRef.current.clear();

      // M2/M3: microphone detection feeds the same input path as taps.
      if (settingsRef.current.mic && micRef.current?.active) {
        const mic = micRef.current;
        const buf = micBufRef.current;
        if (mic.read(buf)) {
          // Live level meter: shows whether the mic hears ANYTHING at all —
          // the key diagnostic when detection seems dead.
          let sq = 0;
          const step = 8;
          const n = Math.floor(buf.length / step);
          for (let i = 0; i < n; i++) {
            const v = buf[i * step];
            sq += v * v;
          }
          const levelRms = Math.sqrt(sq / n);
          const pct = Math.min(100, 100 * Math.sqrt(levelRms / 0.05));
          if (micLevelFillRef.current) {
            micLevelFillRef.current.style.width = `${pct.toFixed(0)}%`;
          }
          const cur = run.seq.current;
          let heard: string | null = null;
          if (cur && cur.midi.length > 1) {
            // M3: closed-set chord detection — measure each expected tone.
            const cr = detectNotes(buf, mic.sampleRate, cur.midi);
            // Sustain floors: a peak follower per tone tracks how loud this
            // note's tones were, so a naturally decaying held chord still
            // counts as present (floor = 30 % of the tone's own peak).
            const peaks = chordPeakRef.current;
            if (run.seq.noteIndex !== chordNoteIndexRef.current) {
              chordNoteIndexRef.current = run.seq.noteIndex;
              for (const k of Object.keys(peaks)) delete peaks[Number(k)];
            }
            for (const n of cr.notes) {
              const prev = peaks[n.midi] ?? n.amplitude;
              const peak = Math.max(n.amplitude, prev * 0.998);
              peaks[n.midi] = peak;
              if (n.amplitude >= Math.max(0.008, 0.3 * peak)) {
                presentRef.current.add(n.midi);
              }
            }
            if (settingsRef.current.debug) {
              debugRef.current = {
                kind: 'chord',
                level: levelRms,
                tones: cr.notes.map((n) => ({
                  name: midiName(n.midi),
                  amp: n.amplitude,
                  present: n.present,
                })),
              };
            }
            const counts = micChordCountsRef.current;
            if (run.seq.noteIndex !== micChordNoteIndexRef.current) {
              micChordNoteIndexRef.current = run.seq.noteIndex;
              for (const k of Object.keys(counts)) delete counts[Number(k)];
            }
            for (const n of cr.notes) {
              if (n.present) {
                counts[n.midi] = (counts[n.midi] ?? 0) + 1;
                // Two consecutive frames confirm the tone; a held tone does
                // not re-emit (processInput would ignore it anyway).
                if (counts[n.midi] === 2) processInput(n.midi);
              } else {
                counts[n.midi] = 0;
              }
            }
            if (cr.presentMidi.length > 0) {
              micNoteUntilRef.current = now + 1500;
              heard = cr.presentMidi.map(midiName).join('+');
            }
          } else {
            // M2: monophonic two-band autocorrelation (see detector.ts).
            const res = detectPitch(buf, mic.sampleRate);
            // Relaxed presence for the sustain check (onset needs 0.5).
            if (res.midi != null && res.clarity >= 0.4) {
              presentRef.current.add(res.midi);
            }
            if (settingsRef.current.debug) {
              debugRef.current = {
                kind: 'mono',
                name: res.midi != null ? midiName(res.midi) : '–',
                hz: res.hz ?? 0,
                clarity: res.clarity,
                level: levelRms,
              };
            }
            // Envelope follower: an attack transient (level rise well above
            // the sustain level) marks a fresh strike. Emission is only
            // allowed shortly after an onset — a still-ringing note must not
            // be re-fed as input once the melody has moved on.
            const slow = micSlowLevelRef.current;
            micSlowLevelRef.current = slow + 0.06 * (levelRms - slow);
            if (
              levelRms > 1.5 * micSlowLevelRef.current + 0.002 &&
              now - micOnsetAtRef.current > 100
            ) {
              micOnsetAtRef.current = now;
            }
            if (res.midi != null && res.clarity >= 0.5) {
              micNoteUntilRef.current = now + 1500;
              if (micStableMidiRef.current === res.midi) {
                micStableCountRef.current++;
              } else {
                micStableMidiRef.current = res.midi;
                micStableCountRef.current = 1;
              }
              // Two stable frames, shortly after an attack, with hold-off.
              if (
                micStableCountRef.current >= 2 &&
                now - micOnsetAtRef.current < 400 &&
                now - micLastEmitRef.current > 120
              ) {
                micLastEmitRef.current = now;
                processInput(res.midi);
              }
              heard = midiName(res.midi);
            } else {
              micStableMidiRef.current = null;
              micStableCountRef.current = 0;
            }
          }
          if (heard) micHeardRef.current = heard;
        }
      }
      const wantNote: string | null = micNoteUntilRef.current > now ? micHeardRef.current : null;
      if (wantNote !== micNoteShownRef.current) {
        micNoteShownRef.current = wantNote;
        setMicNote(wantNote);
      }

      if (!panelOpenRef.current) {
        // Held on-screen keys count as sounding notes for the sustain check.
        for (const m of pressedRef.current.values()) presentRef.current.add(m);
        const ev = run.seq.update(dt * (run.song.bpm / 60), presentRef.current);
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
          holding: run.seq.holding,
          debug: settingsRef.current.debug && settingsRef.current.mic ? debugRef.current : null,
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen, getAudio, processInput]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const run = runRef.current;
      const canvas = canvasRef.current;
      if (!run || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const midi = keyAtPoint(e.clientX - rect.left, e.clientY - rect.top, run.layout);
      if (midi == null) return;
      pressedRef.current.set(e.pointerId, midi);
      processInput(midi);
    },
    [processInput]
  );

  const onPointerEnd = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    pressedRef.current.delete(e.pointerId);
  }, []);

  return (
    <div className="app">
      <TopBar
        title={activeSong ? activeSong.title : 'Piano-Trainer'}
        notePos={notePos}
        micNote={micNote}
        micOn={micActive}
        levelFillRef={micLevelFillRef}
        onSettings={() => {
          if (screen === 'play') setPanelOpen(true);
        }}
        barRef={barRef}
      />
      <div className="stage">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        />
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
            micError={micError}
            onChange={(s) => {
              setSettings(s);
              saveSettings(s);
              const run = runRef.current;
              if (run) {
                run.seq.settings = {
                  fallBeats: s.fallBeats,
                  earlyBeats: s.earlyBeats,
                  lateBeats: s.lateBeats,
                  hold: s.hold,
                };
              }
              if (s.mic) {
                ensureMic();
              } else if (micRef.current?.active) {
                micRef.current.stop();
                setMicActive(false);
                setMicNote(null);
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
