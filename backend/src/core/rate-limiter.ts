// Hàng đợi tuần tự có khoảng cách tối thiểu giữa hai lần gọi (Nominatim: tối đa 1 yêu cầu/giây)
export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export function createLimiter(minMs: number, clock: Clock = realClock) {
  let tail: Promise<unknown> = Promise.resolve();
  let last = -Infinity;
  return function limit<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(async () => {
      const wait = last + minMs - clock.now();
      if (wait > 0) await clock.sleep(wait);
      last = clock.now();
      return fn();
    });
    tail = run.catch(() => undefined); // một lần lỗi không làm kẹt hàng đợi
    return run;
  };
}

// LRU có hạn dùng
export function createCache<V>(max: number, ttlMs: number, now: () => number = Date.now) {
  const m = new Map<string, { v: V; at: number }>();
  return {
    get(k: string): V | undefined {
      const e = m.get(k);
      if (!e) return undefined;
      if (now() - e.at > ttlMs) { m.delete(k); return undefined; }
      m.delete(k); m.set(k, e); // đưa lên đầu
      return e.v;
    },
    set(k: string, v: V) {
      m.delete(k); m.set(k, { v, at: now() });
      if (m.size > max) m.delete(m.keys().next().value!);
    },
    get size() { return m.size; },
  };
}
