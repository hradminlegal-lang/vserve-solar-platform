/**
 * Autosave: saves the latest content a short while after the last change, never two saves at once,
 * and once more if changes arrived during a save. Timer and save are injected for tests.
 */
export type SaveState = 'idle' | 'waiting' | 'saving' | 'saved' | 'error';

export class Autosaver<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private latest: T | null = null;
  private inFlight = false;
  private dirty = false;
  state: SaveState = 'idle';

  constructor(
    private save: (value: T) => Promise<boolean>,
    private onState: (s: SaveState) => void,
    private delayMs = 1500,
    // Wrapped: browsers refuse setTimeout called as a method of another object.
    private timers: {
      set: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
      clear: (t: ReturnType<typeof setTimeout>) => void;
    } = {
      set: (fn, ms) => setTimeout(fn, ms),
      clear: (t) => clearTimeout(t),
    },
  ) {}

  change(value: T) {
    this.latest = value;
    this.dirty = true;
    this.set('waiting');
    if (this.timer) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => void this.flush(), this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    if (this.inFlight || !this.dirty || this.latest === null) return;
    this.inFlight = true;
    this.dirty = false;
    this.set('saving');
    const ok = await this.save(this.latest).catch(() => false);
    this.inFlight = false;
    if (!ok) {
      this.dirty = true;
      this.set('error');
      this.timer = this.timers.set(() => void this.flush(), this.delayMs * 4);
      return;
    }
    if (this.dirty) return this.flush();
    this.set('saved');
  }

  get pending() {
    return this.dirty || this.inFlight;
  }

  private set(s: SaveState) {
    this.state = s;
    this.onState(s);
  }
}
