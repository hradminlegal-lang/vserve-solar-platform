import { describe, expect, it, vi } from 'vitest';
import { Autosaver } from './autosave';
import { commit, redo, start, undo } from './history';

describe('undo and redo', () => {
  it('steps back and forward, and a new change clears redo', () => {
    let h = start(0);
    h = commit(h, 1);
    h = commit(h, 2);
    h = undo(h);
    expect(h.present).toBe(1);
    h = undo(h);
    expect(h.present).toBe(0);
    h = undo(h);
    expect(h.present).toBe(0);
    h = redo(h);
    expect(h.present).toBe(1);
    h = commit(h, 5);
    expect(h.future).toEqual([]);
    expect(redo(h).present).toBe(5);
  });
  it('keeps at most 100 steps', () => {
    let h = start(0);
    for (let i = 1; i <= 150; i++) h = commit(h, i);
    expect(h.past).toHaveLength(100);
  });
});

describe('autosave', () => {
  it('saves once after a burst of changes, with the latest content', async () => {
    vi.useFakeTimers();
    const saved: number[] = [];
    const states: string[] = [];
    const a = new Autosaver<number>(
      async (v) => (saved.push(v), true),
      (s) => states.push(s),
      1000,
    );
    a.change(1);
    a.change(2);
    a.change(3);
    await vi.advanceTimersByTimeAsync(999);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([3]);
    expect(states.at(-1)).toBe('saved');
    vi.useRealTimers();
  });
  it('a change during a save is saved right after', async () => {
    let release: () => void = () => {};
    const saved: number[] = [];
    const a = new Autosaver<number>(
      (v) =>
        new Promise((r) => {
          saved.push(v);
          release = () => r(true);
        }),
      () => {},
      10_000,
    );
    a.change(1);
    const first = a.flush();
    a.change(2);
    release();
    await vi.waitFor(() => expect(saved).toEqual([1, 2]));
    release();
    await first;
    expect(saved).toEqual([1, 2]);
    expect(a.pending).toBe(false);
  });
  it('a failed save is retried and nothing is lost', async () => {
    vi.useFakeTimers();
    let fail = true;
    const saved: number[] = [];
    const a = new Autosaver<number>(
      async (v) => (fail ? false : (saved.push(v), true)),
      () => {},
      1000,
    );
    a.change(7);
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.state).toBe('error');
    fail = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(saved).toEqual([7]);
    vi.useRealTimers();
  });
});
