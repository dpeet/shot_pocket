import { createDeviceChoiceStore } from '../deviceChoiceStore';
import { createMemoryKvStore } from '../kv';

const options = (kv: ReturnType<typeof createMemoryKvStore>) => ({
  kv,
  key: 'test:choice',
  fallback: 'a' as 'a' | 'b',
  parse: (raw: string | null): 'a' | 'b' => (raw === 'b' ? 'b' : 'a'),
  serialize: (value: 'a' | 'b'): string => value,
  readWarning: 'choice not read',
  writeWarning: 'choice not saved',
});

describe('createDeviceChoiceStore', () => {
  it('parses the stored string, and parses null when nothing is stored', () => {
    expect(createDeviceChoiceStore(options(createMemoryKvStore({ 'test:choice': 'b' }))).get()).toBe('b');
    expect(createDeviceChoiceStore(options(createMemoryKvStore())).get()).toBe('a');
  });

  it('reads once and caches, so a later change in the kv does not flip the value mid-session', () => {
    const kv = createMemoryKvStore({ 'test:choice': 'b' });
    const store = createDeviceChoiceStore(options(kv));
    expect(store.get()).toBe('b');
    kv.setItem('test:choice', 'a');
    expect(store.get()).toBe('b');
  });

  it('uses the fallback and warns with the given text when the read throws', () => {
    const kv = createMemoryKvStore({ 'test:choice': 'b' });
    kv.failNext('get');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createDeviceChoiceStore(options(kv)).get()).toBe('a');
    expect(warn).toHaveBeenCalledWith('choice not read', expect.anything());
    warn.mockRestore();
  });

  it('writes the serialized value, keeps it in memory, and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const store = createDeviceChoiceStore(options(kv));
    const listener = jest.fn();
    store.subscribe(listener);
    store.set('b');
    expect(kv.getItem('test:choice')).toBe('b');
    expect(store.get()).toBe('b');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the value in memory, notifies and warns when the write fails', () => {
    const kv = createMemoryKvStore();
    const store = createDeviceChoiceStore(options(kv));
    const listener = jest.fn();
    store.subscribe(listener);
    kv.failNext('set');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    store.set('b');
    expect(store.get()).toBe('b');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('choice not saved', expect.anything());
    warn.mockRestore();
  });

  it('stops notifying after unsubscribe', () => {
    const store = createDeviceChoiceStore(options(createMemoryKvStore()));
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.set('b');
    expect(listener).not.toHaveBeenCalled();
  });
});
