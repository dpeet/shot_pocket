import { createMemoryKvStore } from '../../storage/kv';
import { createSyncStatus, formatSyncLine, LAST_SYNC_KEY, type SyncStatusSnapshot } from '../syncStatus';

// Local-time constructors, so the expected "h:mm AM/PM" strings hold in any timezone.
const at = (hour: number, minute: number, second = 0): number => new Date(2026, 9, 10, hour, minute, second).getTime();
const NOON = at(12, 0);

const ok = (lastSuccessAt: number | null): SyncStatusSnapshot => ({ lastSuccessAt, error: null });
const withError = (
  kind: NonNullable<SyncStatusSnapshot['error']>['kind'],
  lastSuccessAt: number | null = null,
  status: number | null = null,
): SyncStatusSnapshot => ({ lastSuccessAt, error: { kind, status, detail: 'x', at: NOON } });

describe('formatSyncLine', () => {
  it('says Never without a success', () => {
    expect(formatSyncLine(ok(null), NOON)).toEqual({ text: 'Never', tone: 'normal' });
  });

  it('says Just now under 60 s', () => {
    expect(formatSyncLine(ok(NOON - 59_000), NOON)).toEqual({ text: 'Just now', tone: 'normal' });
    expect(formatSyncLine(ok(NOON), NOON).text).toBe('Just now');
  });

  it('shows time and minutes ago from 60 s to 59 min', () => {
    expect(formatSyncLine(ok(at(11, 46)), NOON).text).toBe('11:46 AM · 14 min ago');
    expect(formatSyncLine(ok(NOON - 60_000), NOON).text).toBe('11:59 AM · 1 min ago');
    expect(formatSyncLine(ok(at(11, 1)), NOON).text).toBe('11:01 AM · 59 min ago');
  });

  it('shows hours ago from 60 min to 23 h', () => {
    expect(formatSyncLine(ok(at(9, 0)), NOON).text).toBe('9:00 AM · 3 h ago');
    expect(formatSyncLine(ok(NOON - 23 * 3600_000), NOON).text).toMatch(/ · 23 h ago$/);
  });

  it('shows days ago from 24 h', () => {
    const twoDaysAgo = new Date(2026, 9, 8, 16, 52).getTime();
    expect(formatSyncLine(ok(twoDaysAgo), twoDaysAgo + 2 * 86_400_000).text).toBe('4:52 PM · 2 d ago');
  });

  it('formats midnight and noon as 12', () => {
    const justAfterMidnight = at(0, 5);
    expect(formatSyncLine(ok(justAfterMidnight), justAfterMidnight + 120_000).text).toBe('12:05 AM · 2 min ago');
    expect(formatSyncLine(ok(at(12, 30)), at(12, 32)).text).toBe('12:30 PM · 2 min ago');
    expect(formatSyncLine(ok(at(23, 7)), at(23, 9)).text).toBe('11:07 PM · 2 min ago');
  });

  it('appends " · no signal" for offline and server errors, including on Never and Just now', () => {
    expect(formatSyncLine(withError('offline', NOON - 5000), NOON)).toEqual({ text: 'Just now · no signal', tone: 'normal' });
    expect(formatSyncLine(withError('offline'), NOON)).toEqual({ text: 'Never · no signal', tone: 'normal' });
    expect(formatSyncLine(withError('server', at(11, 46), 502), NOON).text).toBe('11:46 AM · 14 min ago · no signal');
  });

  it('shows the danger lines for config, auth, rejection and disabled sync', () => {
    expect(formatSyncLine(withError('misconfigured'), NOON)).toEqual({ text: 'Sync not configured', tone: 'danger' });
    expect(formatSyncLine(withError('unauthorized', null, 401), NOON)).toEqual({ text: 'Sync key rejected', tone: 'danger' });
    expect(formatSyncLine(withError('rejected', null, 400), NOON)).toEqual({ text: 'Sync rejected (HTTP 400)', tone: 'danger' });
    expect(formatSyncLine(withError('disabled'), NOON)).toEqual({ text: 'Sync off · storage error', tone: 'danger' });
  });
});

describe('createSyncStatus', () => {
  it('persists lastSuccessAt, and a second store on the same kv sees it', () => {
    const kv = createMemoryKvStore();
    createSyncStatus(kv).recordSuccess(1234);
    expect(kv.dump()[LAST_SYNC_KEY]).toBe('1234');
    expect(createSyncStatus(kv).getSnapshot()).toEqual({ lastSuccessAt: 1234, error: null });
  });

  it('a throwing read gives lastSuccessAt null without throwing', () => {
    const kv = createMemoryKvStore({ [LAST_SYNC_KEY]: '99' });
    kv.failNext('get');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(createSyncStatus(kv).getSnapshot().lastSuccessAt).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('recordSuccess clears the error; recordFailure keeps lastSuccessAt', () => {
    const status = createSyncStatus(createMemoryKvStore());
    status.recordSuccess(10);
    status.recordFailure('offline', 'timeout', null, 20);
    expect(status.getSnapshot()).toEqual({ lastSuccessAt: 10, error: { kind: 'offline', status: null, detail: 'timeout', at: 20 } });
    status.recordSuccess(30);
    expect(status.getSnapshot()).toEqual({ lastSuccessAt: 30, error: null });
  });

  it('a throwing write still updates the snapshot and only warns', () => {
    const kv = createMemoryKvStore();
    const status = createSyncStatus(kv);
    kv.failNext('set');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => status.recordSuccess(5)).not.toThrow();
      expect(status.getSnapshot().lastSuccessAt).toBe(5);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('notifies subscribers until they unsubscribe', () => {
    const status = createSyncStatus(createMemoryKvStore());
    const listener = jest.fn();
    const unsubscribe = status.subscribe(listener);
    status.recordSuccess(1);
    status.recordFailure('server', 'HTTP 502', 502, 2);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    status.recordSuccess(3);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
