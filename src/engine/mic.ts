/**
 * Microphone input: manages getUserMedia + AudioContext + AnalyserNode.
 * DOM-dependent, therefore not unit tested — the pitch math it feeds lives in
 * detector.ts and is covered there.
 *
 * Disables echo cancellation, noise suppression and auto gain control:
 * those DSP stages help speech but distort musical tones.
 */
export class MicInput {
  /** 8192 samples (≈170 ms): long enough to suppress semitone leakage for
   *  chord detection; mono pitch detection uses the first half of the window. */
  static readonly FFT_SIZE = 8192;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;

  get active(): boolean {
    return this.stream !== null && this.analyser !== null;
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  async start(): Promise<void> {
    if (this.active) return;
    const media = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const Ctor: typeof AudioContext =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
    this.ctx = new Ctor();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.stream = media;
    const src = this.ctx.createMediaStreamSource(media);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = MicInput.FFT_SIZE;
    src.connect(this.analyser);
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.analyser = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  /** Copies the current time-domain frame into out. False when inactive. */
  read(out: Float32Array<ArrayBuffer>): boolean {
    if (!this.active || !this.analyser) return false;
    if (out.length !== this.analyser.fftSize) return false;
    this.analyser.getFloatTimeDomainData(out);
    return true;
  }
}
