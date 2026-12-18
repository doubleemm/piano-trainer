import { ensureAudio } from './audio';

export class Sfx {
  unlock(): void {
    ensureAudio();
  }
  good(): void {
    this.blip(660, 0, 0.07, 'sine', 0.2);
    this.blip(990, 0.07, 0.1, 'sine', 0.16);
  }
  bad(): void {
    this.blip(150, 0, 0.16, 'square', 0.1);
  }
  early(): void {
    this.blip(440, 0, 0.06, 'sine', 0.08);
  }
  private blip(freq: number, delay: number, dur: number, type: OscillatorType, vol: number): void {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}
