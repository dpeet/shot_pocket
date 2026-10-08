import { createMemoryKvStore } from '../../storage/kv';
import { createFilterPanelStore, filterPanelKey } from '../FilterPanelStore';

describe('filter panel store', () => {
  it('defaults to expanded when nothing is stored', () => {
    expect(createFilterPanelStore(createMemoryKvStore(), 'poses').get()).toBe(false);
  });

  it('reads a stored collapsed choice', () => {
    const kv = createMemoryKvStore({ [filterPanelKey('poses')]: 'collapsed' });
    expect(createFilterPanelStore(kv, 'poses').get()).toBe(true);
  });

  it('treats an unknown stored value as expanded', () => {
    const kv = createMemoryKvStore({ [filterPanelKey('poses')]: 'sideways' });
    expect(createFilterPanelStore(kv, 'poses').get()).toBe(false);
  });

  it('falls back to expanded with a warning when the read throws', () => {
    const kv = createMemoryKvStore({ [filterPanelKey('poses')]: 'collapsed' });
    kv.failNext('get');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createFilterPanelStore(kv, 'poses').get()).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('writes under its own key per screen and notifies subscribers', () => {
    const kv = createMemoryKvStore();
    const poses = createFilterPanelStore(kv, 'poses');
    const checklist = createFilterPanelStore(kv, 'checklist');
    const listener = jest.fn();
    poses.subscribe(listener);
    poses.set(true);
    expect(kv.getItem('app:filterPanelCollapsed:poses')).toBe('collapsed');
    expect(kv.getItem('app:filterPanelCollapsed:checklist')).toBeNull();
    expect(checklist.get()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    poses.set(false);
    expect(kv.getItem('app:filterPanelCollapsed:poses')).toBe('expanded');
  });

  it('keeps the new state in memory when the write fails, and warns', () => {
    const kv = createMemoryKvStore();
    const store = createFilterPanelStore(kv, 'poses');
    kv.failNext('set');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    store.set(true);
    expect(store.get()).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('stops notifying after unsubscribe', () => {
    const store = createFilterPanelStore(createMemoryKvStore(), 'poses');
    const listener = jest.fn();
    store.subscribe(listener)();
    store.set(true);
    expect(listener).not.toHaveBeenCalled();
  });
});
