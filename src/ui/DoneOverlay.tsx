import { RunStats } from '../engine/sequencer';

interface Props {
  title: string;
  stats: RunStats;
  onRestart: () => void;
  onPickSong: () => void;
}

export default function DoneOverlay({ title, stats, onRestart, onPickSong }: Props) {
  const accuracy = stats.totalHits > 0 ? Math.round((stats.hits / stats.totalHits) * 100) : 0;
  return (
    <div className="overlay">
      <div className="panel">
        <h2 className="text-center">{title} – fertig! 🎉</h2>
        <div className="stats">
          <div className="stat">
            <div className="value">{accuracy}%</div>
            <div className="label">Trefferquote</div>
          </div>
          <div className="stat">
            <div className="value">
              {stats.firstTryNotes}/{stats.totalNotes}
            </div>
            <div className="label">beim ersten Versuch</div>
          </div>
          <div className="stat">
            <div className="value">{stats.hits}</div>
            <div className="label">getroffene Töne</div>
          </div>
          <div className="stat">
            <div className="value">{stats.wrong}</div>
            <div className="label">falsche Töne</div>
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={onRestart}>
            Nochmal
          </button>
          <button className="btn secondary" onClick={onPickSong}>
            Anderes Lied
          </button>
        </div>
      </div>
    </div>
  );
}
