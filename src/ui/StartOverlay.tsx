import { Song, totalNoteHits } from '../engine/song';

interface Props {
  songs: Song[];
  onStart: (song: Song) => void;
}

export default function StartOverlay({ songs, onStart }: Props) {
  return (
    <div className="overlay">
      <div className="panel">
        <h1>Piano-Trainer</h1>
        <p>
          Tippe die Taste unten, wenn der farbige Balken die Linie erreicht. Falsch
          gespielt? Das Lied pausiert, bis du den richtigen Ton triffst.
        </p>
        <div className="songlist">
          {songs.map((s) => (
            <button key={s.id} onClick={() => onStart(s)}>
              {s.title}
              <small>
                {s.subtitle} · {totalNoteHits(s)} Töne · {s.bpm} BPM
              </small>
            </button>
          ))}
        </div >
      </div >
    </div >
  );
}
