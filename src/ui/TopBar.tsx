import { RefObject } from 'react';

interface Props {
  title: string;
  notePos: string;
  micNote: string | null;
  onSettings: () => void;
  barRef: RefObject<HTMLDivElement>;
}

export default function TopBar({ title, notePos, micNote, onSettings, barRef }: Props) {
  return (
    <header className="topbar">
      <span className="title">{title}</span>
      <span className="mic">{micNote ? `🎙 ${micNote}` : ''}</span>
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
