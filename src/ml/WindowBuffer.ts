import type { MlSample } from './types';

/** Fixed non-overlapping 60s window over live BLE samples. */
export class WindowBuffer {
  private readonly windowMs: number;
  private samples: MlSample[] = [];
  private windowStartMs: number | null = null;

  constructor(windowSeconds = 60) {
    this.windowMs = windowSeconds * 1000;
  }

  reset() {
    this.samples = [];
    this.windowStartMs = null;
  }

  /**
   * Push a sample. When the active window closes, returns that window's
   * samples and starts the next non-overlapping window.
   */
  push(sample: MlSample): MlSample[] | null {
    if (this.windowStartMs == null) {
      this.windowStartMs = sample.ts;
    }

    const elapsed = sample.ts - this.windowStartMs;
    if (elapsed < this.windowMs) {
      this.samples.push(sample);
      return null;
    }

    // Close current window (exclude this sample — it starts the next window)
    const closed = this.samples.slice();
    this.samples = [sample];
    this.windowStartMs = sample.ts;
    return closed.length > 0 ? closed : null;
  }

  /** Progress 0..1 of the current open window. */
  progress(now = Date.now()): number {
    if (this.windowStartMs == null) return 0;
    return Math.min(1, Math.max(0, (now - this.windowStartMs) / this.windowMs));
  }

  get currentCount() {
    return this.samples.length;
  }

  get currentStartMs() {
    return this.windowStartMs;
  }
}
