import { CHECKLIST_LIST_KEY, createChecklistListModeStore } from '../checklistListMode';
import { createMemoryKvStore } from '../kv';

describe('checklist list mode store', () => {
  it('defaults to custom when nothing is stored (Devon D5, 2026-10-09)', () => {
    expect(createChecklistListModeStore(createMemoryKvStore()).get()).toBe('custom');
  });

  it('keeps a stored native choice', () => {
    const kv = createMemoryKvStore({ [CHECKLIST_LIST_KEY]: 'native' });
    expect(createChecklistListModeStore(kv).get()).toBe('native');
  });

  it('reads a stored custom choice', () => {
    const kv = createMemoryKvStore({ [CHECKLIST_LIST_KEY]: 'custom' });
    expect(createChecklistListModeStore(kv).get()).toBe('custom');
  });

  it('treats an unknown stored value as native', () => {
    const kv = createMemoryKvStore({ [CHECKLIST_LIST_KEY]: 'sideways' });
    expect(createChecklistListModeStore(kv).get()).toBe('native');
  });

  it('falls back to native with a warning when the read throws', () => {
    const kv = createMemoryKvStore({ [CHECKLIST_LIST_KEY]: 'custom' });
    kv.failNext('get');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createChecklistListModeStore(kv).get()).toBe('native');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('writes the choice under its own key and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const store = createChecklistListModeStore(kv);
    const listener = jest.fn();
    store.subscribe(listener);
    store.set('custom');
    expect(kv.getItem(CHECKLIST_LIST_KEY)).toBe('custom');
    expect(store.get()).toBe('custom');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the new mode in memory when the write fails, and warns', () => {
    const kv = createMemoryKvStore();
    const store = createChecklistListModeStore(kv);
    kv.failNext('set');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    store.set('custom');
    expect(store.get()).toBe('custom');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('stops notifying after unsubscribe', () => {
    const store = createChecklistListModeStore(createMemoryKvStore());
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.set('custom');
    expect(listener).not.toHaveBeenCalled();
  });
});
