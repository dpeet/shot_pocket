// Hybrid logical clock for the CRDT register stamps. No runtime imports (the Bun relay and the app share it).
// A stamp is `<wall ms, 15 digits>:<counter, 5 digits>:<deviceId>`, so plain string comparison is the time order.

export type HlcState = { wall: number; counter: number };
export type ParsedStamp = HlcState & { deviceId: string };

export const SEED_DEVICE = 'seed';
export const SEED_STAMP = '000000000000000:00000:seed';
export const STAMP_RE = /^\d{15}:\d{5}:[a-z0-9-]{1,32}$/;

/** The 5-digit counter field holds 0..99999; one past that must roll the wall (D6). */
const COUNTER_LIMIT = 100000;

export function formatStamp(s: HlcState, deviceId: string): string {
  return `${String(s.wall).padStart(15, '0')}:${String(s.counter).padStart(5, '0')}:${deviceId}`;
}

export function parseStamp(t: string): ParsedStamp | null {
  if (typeof t !== 'string' || !STAMP_RE.test(t)) return null;
  const [wall, counter, deviceId] = t.split(':');
  return { wall: Number(wall), counter: Number(counter), deviceId };
}

/** Next local state: wall = max(physical, s.wall); the counter bumps only when wall did not advance. */
export function tick(s: HlcState, physicalMs: number): HlcState {
  const wall = Math.max(physicalMs, s.wall);
  const counter = wall > s.wall ? 0 : s.counter + 1;
  // Because string order must equal time order, a full counter field rolls the wall instead of growing a 6th digit.
  if (counter >= COUNTER_LIMIT) return { wall: wall + 1, counter: 0 };
  return { wall, counter };
}

/** Advance past a received stamp so the next local stamp sorts after it. Null or malformed input leaves the state alone. */
export function observe(s: HlcState, t: string | null): HlcState {
  if (t === null) return s;
  const parsed = parseStamp(t);
  if (parsed === null) return s;
  const ahead = parsed.wall > s.wall || (parsed.wall === s.wall && parsed.counter > s.counter);
  return ahead ? { wall: parsed.wall, counter: parsed.counter } : s;
}

export type Hlc = {
  readonly deviceId: string;
  now(): string;
  receive(t: string | null): void;
  state(): HlcState;
};

export function createHlc(deviceId: string, clock: () => number = Date.now, initial?: HlcState): Hlc {
  // Copies in and out, so neither the caller's `initial` nor a `state()` result can alias the live clock (review G3).
  let current: HlcState = { ...(initial ?? { wall: 0, counter: 0 }) };
  return {
    deviceId,
    now() {
      current = tick(current, clock());
      return formatStamp(current, deviceId);
    },
    receive(t) {
      current = observe(current, t);
    },
    state() {
      return { ...current };
    },
  };
}
