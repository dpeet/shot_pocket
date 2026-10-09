import { APPEARANCE_KEY, createAppearanceStore, nativeColorScheme } from '../appearanceMode';
import { createMemoryKvStore } from '../kv';

describe('appearance store', () => {
  it('defaults to system when nothing is stored', () => {
    expect(createAppearanceStore(createMemoryKvStore()).get()).toBe('system');
  });

  it.each(['light', 'dark', 'system'] as const)('reads a stored %s choice', (mode) => {
    const kv = createMemoryKvStore({ [APPEARANCE_KEY]: mode });
    expect(createAppearanceStore(kv).get()).toBe(mode);
  });

  it('treats an unknown stored value as system', () => {
    const kv = createMemoryKvStore({ [APPEARANCE_KEY]: 'sepia' });
    expect(createAppearanceStore(kv).get()).toBe('system');
  });

  it('falls back to system with a warning when the read throws', () => {
    const kv = createMemoryKvStore({ [APPEARANCE_KEY]: 'dark' });
    kv.failNext('get');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createAppearanceStore(kv).get()).toBe('system');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('writes the choice under app:appearance and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const store = createAppearanceStore(kv);
    const listener = jest.fn();
    store.subscribe(listener);
    store.set('dark');
    expect(APPEARANCE_KEY).toBe('app:appearance');
    expect(kv.getItem(APPEARANCE_KEY)).toBe('dark');
    expect(store.get()).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the new mode in memory when the write fails, and warns', () => {
    const kv = createMemoryKvStore();
    const store = createAppearanceStore(kv);
    kv.failNext('set');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    store.set('light');
    expect(store.get()).toBe('light');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('stops notifying after unsubscribe', () => {
    const store = createAppearanceStore(createMemoryKvStore());
    const listener = jest.fn();
    store.subscribe(listener)();
    store.set('dark');
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('nativeColorScheme', () => {
  it('hands System back to the OS as unspecified and passes light and dark through', () => {
    expect(nativeColorScheme('system')).toBe('unspecified');
    expect(nativeColorScheme('light')).toBe('light');
    expect(nativeColorScheme('dark')).toBe('dark');
  });
});
