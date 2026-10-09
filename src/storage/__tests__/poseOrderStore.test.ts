import { createMemoryKvStore } from '../kv';
import { POSE_ORDER_KEY, createPoseOrderStore } from '../poseOrderStore';

describe('pose order store', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('defaults to an empty order when nothing is stored', () => {
    expect(createPoseOrderStore(createMemoryKvStore()).get()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads a stored order', () => {
    const kv = createMemoryKvStore({ [POSE_ORDER_KEY]: '["b","a"]' });
    expect(createPoseOrderStore(kv).get()).toEqual(['b', 'a']);
  });

  it('reads corrupt JSON as empty, with a warning', () => {
    const kv = createMemoryKvStore({ [POSE_ORDER_KEY]: '[not json' });
    expect(createPoseOrderStore(kv).get()).toEqual([]);
    expect(warn).toHaveBeenCalledWith('pose order not read, using pack order', expect.anything());
  });

  it.each(['{"a":1}', '"abc"', '7', '["a",2]', '[null]'])('reads %s as empty, with a warning', (stored) => {
    const kv = createMemoryKvStore({ [POSE_ORDER_KEY]: stored });
    expect(createPoseOrderStore(kv).get()).toEqual([]);
    expect(warn).toHaveBeenCalledWith('pose order not read, using pack order', expect.anything());
  });

  it('falls back to empty with a warning when the read throws', () => {
    const kv = createMemoryKvStore({ [POSE_ORDER_KEY]: '["a"]' });
    kv.failNext('get');
    expect(createPoseOrderStore(kv).get()).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('writes the order as JSON under its own key and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const store = createPoseOrderStore(kv);
    const listener = jest.fn();
    store.subscribe(listener);
    store.set(['b', 'a']);
    expect(kv.getItem(POSE_ORDER_KEY)).toBe('["b","a"]');
    expect(store.get()).toEqual(['b', 'a']);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(createPoseOrderStore(kv).get()).toEqual(['b', 'a']);
  });

  it('keeps the new order in memory when the write fails, still notifies, and warns', () => {
    const kv = createMemoryKvStore();
    const store = createPoseOrderStore(kv);
    const listener = jest.fn();
    store.subscribe(listener);
    kv.failNext('set');
    store.set(['b', 'a']);
    expect(store.get()).toEqual(['b', 'a']);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('pose order not saved', expect.anything());
  });
});
