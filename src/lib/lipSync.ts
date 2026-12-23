export type VisemeId = 'rest' | 'AA' | 'EE' | 'OH' | 'MBP' | 'FV';

export interface VisemeFrame {
  viseme: VisemeId;
  openness: number; // 0..1
  width: number;    // 0..1
  round: number;    // 0..1
  energy: number;   // 0..1
}

const CHAR_TO_VISEME: Record<string, VisemeId> = {
  a: 'AA', h: 'AA',
  e: 'EE', i: 'EE', y: 'EE',
  o: 'OH', u: 'OH', w: 'OH',
  m: 'MBP', b: 'MBP', p: 'MBP',
  f: 'FV', v: 'FV',
};

const VISEME_TARGETS: Record<VisemeId, Omit<VisemeFrame, 'viseme' | 'energy'>> = {
  rest: { openness: 0.04, width: 0.45, round: 0.0 },
  AA: { openness: 0.88, width: 0.65, round: 0.2 },
  EE: { openness: 0.42, width: 0.92, round: 0.0 },
  OH: { openness: 0.72, width: 0.32, round: 0.88 },
  MBP: { openness: 0.02, width: 0.52, round: 0.0 },
  FV: { openness: 0.22, width: 0.68, round: 0.1 },
};

interface QueuedViseme {
  atMs: number;
  viseme: VisemeId;
}

class LipSyncEngine {
  private queue: QueuedViseme[] = [];
  private active = false;
  private startPerfMs = 0;
  private jitterBufferMs = 75; // 50-120ms jitter buffer
  private current: VisemeFrame = { viseme: 'rest', openness: 0.04, width: 0.45, round: 0.0, energy: 0 };

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBuf: Uint8Array<ArrayBuffer> | null = null;
  private wordPulseEnergy = 0;

  public pulseWord(word: string): void {
    const ch = (word.trim()[0] || 'a').toLowerCase();
    const v = CHAR_TO_VISEME[ch] || 'AA';
    const now = performance.now();
    this.startPerfMs = now;
    this.queue = [
      { atMs: 0, viseme: v },
      { atMs: 90, viseme: 'EE' },
      { atMs: 180, viseme: 'rest' },
    ];
    this.wordPulseEnergy = 0.9;
    this.active = true;
  }

  public startFromText(text: string, audioEl?: HTMLAudioElement): void {
    const clean = text.replace(/\[[^\]]+\]/g, ' ').trim();
    const now = performance.now();
    this.queue = [];
    let cursorMs = this.jitterBufferMs;

    for (const ch of clean.toLowerCase()) {
      if (ch === ' ' || ch === ',' || ch === '.') {
        this.queue.push({ atMs: cursorMs, viseme: 'rest' });
        cursorMs += ch === '.' ? 220 : 105;
      } else if ('aeiou'.includes(ch)) {
        const v = CHAR_TO_VISEME[ch] || 'AA';
        this.queue.push({ atMs: cursorMs, viseme: v });
        cursorMs += 115;
      } else if ('mbpfv'.includes(ch)) {
        const v = CHAR_TO_VISEME[ch] || 'MBP';
        this.queue.push({ atMs: cursorMs, viseme: v });
        cursorMs += 85;
      }
    }
    this.queue.push({ atMs: cursorMs + 80, viseme: 'rest' });
    this.startPerfMs = now;
    this.active = true;

    if (audioEl) {
      this.attachAudioElement(audioEl);
    }
  }

  private attachAudioElement(audioEl: HTMLAudioElement): void {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const src = this.audioCtx.createMediaElementSource(audioEl);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(this.audioCtx.destination);
      this.analyser = analyser;
      this.freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // Element may already be connected or CORS-restricted; text viseme queue still drives lip-sync.
    }
  }

  public stop(): void {
    this.active = false;
    this.queue = [];
    this.analyser = null;
    this.current = { viseme: 'rest', openness: 0.04, width: 0.45, round: 0.0, energy: 0 };
  }

  public sample(dtSec: number): VisemeFrame {
    let targetId: VisemeId = 'rest';
    let audioEnergy = 0;

    if (this.active) {
      const elapsed = performance.now() - this.startPerfMs;
      while (this.queue.length > 1 && this.queue[1].atMs <= elapsed) {
        this.queue.shift();
      }
      if (this.queue.length > 0 && this.queue[0].atMs <= elapsed) {
        targetId = this.queue[0].viseme;
      }
      if (this.analyser && this.freqBuf) {
        this.analyser.getByteFrequencyData(this.freqBuf);
        let sum = 0;
        for (let i = 0; i < this.freqBuf.length; i++) sum += this.freqBuf[i];
        audioEnergy = Math.min(1, (sum / this.freqBuf.length) / 72);
      } else {
        this.wordPulseEnergy = Math.max(0, this.wordPulseEnergy - dtSec * 3.5);
        audioEnergy = Math.max(this.wordPulseEnergy, targetId === 'rest' ? 0.05 : 0.62);
      }
    }

    const t = VISEME_TARGETS[targetId];
    const alpha = Math.min(1, dtSec * 18);
    const targetOpen = targetId === 'rest' ? t.openness : Math.max(t.openness * 0.55, t.openness * (0.5 + 0.5 * audioEnergy));

    this.current = {
      viseme: targetId,
      openness: this.current.openness + (targetOpen - this.current.openness) * alpha,
      width: this.current.width + (t.width - this.current.width) * alpha,
      round: this.current.round + (t.round - this.current.round) * alpha,
      energy: this.current.energy + (audioEnergy - this.current.energy) * alpha,
    };
    return this.current;
  }
}

export const lipSyncEngine = new LipSyncEngine();
