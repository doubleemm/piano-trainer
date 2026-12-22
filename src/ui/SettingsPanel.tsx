export interface AppSettings {
  fallBeats: number;
  earlyBeats: number;
  lateBeats: number;
  metronome: boolean;
  sfx: boolean;
  /** M2: microphone note detection feeds the sequencer like taps. */
  mic: boolean;
  /** Live detection diagnostics in the play area. */
  debug: boolean;
  /** Hold each tone as long as its bar crosses the hit line. */
  hold: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  fallBeats: 3,
  earlyBeats: 0.3,
  lateBeats: 0.3,
  metronome: false,
  sfx: false,
  mic: false,
  debug: false,
  /** Hold each tone as long as its bar crosses the hit line. */
  hold: true,
};

const STORAGE_KEY = 'piano-trainer:settings';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

interface Props {
  settings: AppSettings;
  onChange: (s: AppSettings) => void;
  onResume: () => void;
  onExit: () => void;
  /** Set when enabling the microphone failed (permission denied etc.). */
  micError: string | null;
}

const PRESETS = [
  { value: 0.2, label: 'eng' },
  { value: 0.3, label: 'normal' },
  { value: 0.5, label: 'weit' },
];

export default function SettingsPanel({ settings, onChange, onResume, onExit, micError }: Props) {
  const isPreset = PRESETS.some((p) => p.value === settings.earlyBeats && p.value === settings.lateBeats);
  return (
    <div className="overlay">
      <div className="panel">
        <h2>Einstellungen</h2>
        <div className="setting-row">
          <label htmlFor="fall">Fallzeit (Schläge)</label>
          <select
            id="fall"
            value={settings.fallBeats}
            onChange={(e) => onChange({ ...settings, fallBeats: Number(e.target.value) })}
          >
            <option value={2}>schnell (2)</option>
            <option value={3}>normal (3)</option>
            <option value={4}>langsam (4)</option>
            <option value={6}>sehr langsam (6)</option>
          </select>
        </div>
        <div className="setting-row">
          <label htmlFor="window">Toleranz</label>
          <select
            id="window"
            value={isPreset ? settings.earlyBeats : 'custom'}
            onChange={(e) => {
              if (e.target.value === 'custom') return;
              const v = Number(e.target.value);
              onChange({ ...settings, earlyBeats: v, lateBeats: v });
            }}
          >
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            {!isPreset && <option value="custom">eigene</option>}
          </select>
        </div>
        <div className="setting-row">
          <label htmlFor="metro">Metronom</label>
          <input
            id="metro"
            type="checkbox"
            checked={settings.metronome}
            onChange={(e) => onChange({ ...settings, metronome: e.target.checked })}
          />
        </div>
        <div className="setting-row">
          <label htmlFor="sfx">Feedback-Töne</label>
          <input
            id="sfx"
            type="checkbox"
            checked={settings.sfx}
            onChange={(e) => onChange({ ...settings, sfx: e.target.checked })}
          />
        </div>
        <div className="setting-row">
          <label htmlFor="mic">Mikrofon-Erkennung</label>
          <input
            id="mic"
            type="checkbox"
            checked={settings.mic}
            onChange={(e) => onChange({ ...settings, mic: e.target.checked })}
          />
        </div>
        {micError && <p className="mic-error">🎙 {micError}</p>}
        <div className="setting-row">
          <label htmlFor="debug">Debug-Anzeige (Erkennung)</label>
          <input
            id="debug"
            type="checkbox"
            checked={settings.debug}
            onChange={(e) => onChange({ ...settings, debug: e.target.checked })}
          />
        </div>
        <div className="setting-row">
          <label htmlFor="hold">Tonlänge beachten (halten)</label>
          <input
            id="hold"
            type="checkbox"
            checked={settings.hold}
            onChange={(e) => onChange({ ...settings, hold: e.target.checked })}
          />
        </div>
        <button className="btn" onClick={onResume}>
          Weiter
        </button>
        <button className="btn secondary" onClick={onExit}>
          Beenden
        </button>
      </div>
    </div>
  );
}
