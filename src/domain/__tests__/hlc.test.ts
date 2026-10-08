import { SEED_STAMP, STAMP_RE, createHlc, formatStamp, observe, parseStamp, tick } from '../hlc';

describe('hlc', () => {
  it('issues strictly increasing stamps even when the clock jumps back 10 s', () => {
    const times = [1_000_000, 1_000_050, 990_000, 990_001, 1_000_100, 1_000_100];
    let i = 0;
    const hlc = createHlc('d-aaaa', () => times[i++]);
    const stamps = times.map(() => hlc.now());
    for (let k = 1; k < stamps.length; k++) expect(stamps[k] > stamps[k - 1]).toBe(true);
  });

  it('bumps the counter for calls in the same millisecond', () => {
    const hlc = createHlc('d-aaaa', () => 5000);
    expect(hlc.now()).toBe('000000000005000:00000:d-aaaa');
    expect(hlc.now()).toBe('000000000005000:00001:d-aaaa');
    expect(hlc.now()).toBe('000000000005000:00002:d-aaaa');
  });

  it('receive of a future stamp makes the next now() greater than it', () => {
    const hlc = createHlc('d-aaaa', () => 1000);
    const remote = formatStamp({ wall: 9_000_000, counter: 7 }, 'd-bbbb');
    hlc.receive(remote);
    expect(hlc.now() > remote).toBe(true);
    expect(hlc.state()).toEqual({ wall: 9_000_000, counter: 8 });
  });

  it('ignores a null or malformed receive', () => {
    const hlc = createHlc('d-aaaa', () => 1000);
    hlc.now();
    const before = hlc.state();
    hlc.receive(null);
    hlc.receive('garbage');
    hlc.receive('1:2:d-bbbb');
    hlc.receive('000000000009999:00000:UPPER');
    expect(hlc.state()).toEqual(before);
  });

  it('state() and initial do not alias the live clock (review G3)', () => {
    const initial = { wall: 5000, counter: 0 };
    const hlc = createHlc('d-aaaa', () => 0, initial);
    initial.wall = 0;
    const first = hlc.now();
    hlc.state().wall = 0;
    expect(hlc.now() > first).toBe(true);
    expect(first.startsWith('000000000005000:')).toBe(true);
  });

  it('observe ignores a stamp that is not ahead of the state', () => {
    const s = { wall: 100, counter: 5 };
    expect(observe(s, formatStamp({ wall: 100, counter: 5 }, 'x'))).toBe(s);
    expect(observe(s, formatStamp({ wall: 99, counter: 99 }, 'x'))).toBe(s);
    expect(observe(s, formatStamp({ wall: 100, counter: 6 }, 'x'))).toEqual({ wall: 100, counter: 6 });
  });

  it('rolls the wall forward when the counter would reach 100000 (D6)', () => {
    expect(tick({ wall: 500, counter: 99998 }, 500)).toEqual({ wall: 500, counter: 99999 });
    expect(tick({ wall: 500, counter: 99999 }, 500)).toEqual({ wall: 501, counter: 0 });
    const hlc = createHlc('d-aaaa', () => 500, { wall: 500, counter: 99999 });
    const a = hlc.now();
    const b = hlc.now();
    expect(a).toBe('000000000000501:00000:d-aaaa');
    expect(b > a).toBe(true);
    expect(STAMP_RE.test(a)).toBe(true);
  });

  it('round-trips formatStamp and parseStamp, and parses the seed stamp', () => {
    const s = { wall: 1_791_652_323_000, counter: 42 };
    const t = formatStamp(s, 'd-7k2q');
    expect(t).toBe('001791652323000:00042:d-7k2q');
    expect(parseStamp(t)).toEqual({ ...s, deviceId: 'd-7k2q' });
    expect(parseStamp(SEED_STAMP)).toEqual({ wall: 0, counter: 0, deviceId: 'seed' });
    expect(parseStamp('nope')).toBeNull();
  });
});
