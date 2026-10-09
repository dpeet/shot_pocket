import { createMemoryKvStore } from '../kv';
import { POSE_DRAG_KEY, createPoseDragModeStore } from '../poseDragMode';

describe('pose drag mode store', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('defaults to off when nothing is stored', () => {
    expect(createPoseDragModeStore(createMemoryKvStore()).get()).toBe(false);
  });

  it('reads a stored on and off', () => {
    expect(createPoseDragModeStore(createMemoryKvStore({ [POSE_DRAG_KEY]: 'on' })).get()).toBe(true);
    expect(createPoseDragModeStore(createMemoryKvStore({ [POSE_DRAG_KEY]: 'off' })).get()).toBe(false);
  });

  it('treats an unknown stored value as off', () => {
    expect(createPoseDragModeStore(createMemoryKvStore({ [POSE_DRAG_KEY]: 'sideways' })).get()).toBe(false);
  });

  it('falls back to off with a warning when the read throws', () => {
    const kv = createMemoryKvStore({ [POSE_DRAG_KEY]: 'on' });
    kv.failNext('get');
    expect(createPoseDragModeStore(kv).get()).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it('writes on/off under its own key and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const store = createPoseDragModeStore(kv);
    const listener = jest.fn();
    store.subscribe(listener);
    store.set(true);
    expect(kv.getItem(POSE_DRAG_KEY)).toBe('on');
    store.set(false);
    expect(kv.getItem(POSE_DRAG_KEY)).toBe('off');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps the new value in memory when the write fails, and warns', () => {
    const kv = createMemoryKvStore();
    const store = createPoseDragModeStore(kv);
    kv.failNext('set');
    store.set(true);
    expect(store.get()).toBe(true);
    expect(warn).toHaveBeenCalled();
  });
});
