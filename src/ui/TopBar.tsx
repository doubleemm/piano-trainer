import { RefObject } from 'react';

interface Props {
  title: string;
  notePos: string;
  micNote: string | null;
  micOn: boolean;
  levelFillRef: RefObject<HTMLSpanElement>;
  onSettings: () => void;
  barRef: RefObject<HTMLDivElement>;
}

export default function TopBar({ title, notePos, micNote, micOn, levelFillRef, onSettings, barRef }: Props) {
  return (
    <header className="topbar">
      <span className="title">{title}</span>
      <span className="mic">
        {micOn && (
          <>
            🎙 {micNote ?? ''}
            <span className="level">
              <span ref={levelFillRef} className="level-fill" />
            </span>
          </>
        )}
      </span>
      <span className="progress">{notePos}</span>
      <button className="iconbtn" onClick={onSettings} aria-label="Einstellungen">
        ⚙
      </button>
      <div className="bar-track">
        <div ref={barRef} className="bar-fill" />
      </div>
    </header>
  );
}
