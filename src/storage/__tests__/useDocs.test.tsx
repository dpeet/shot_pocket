import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { steppingClock, tinySeed } from '../../domain/__fixtures__/domainFixtures';
import { ACTIVE_EVENT_ID } from '../../pack';
import { ACTIVE_EVENT_KEY, createDocsStore, uiKey } from '../docsStore';
import { createMemoryKvStore } from '../kv';
import {
  DocsProvider,
  getDefaultDocsStore,
  useDocs,
  useDocsStore,
  useStorageHealth,
  useUiState,
} from '../useDocs';

// The default singleton must never reach the native sqlite module under Jest (S4), so it gets a memory store.
let mockDefaultKv = createMemoryKvStore();
jest.mock('../kv', () => ({
  ...jest.requireActual('../kv'),
  createSqliteKvStore: () => mockDefaultKv,
}));

function setup() {
  const kv = createMemoryKvStore();
  const store = createDocsStore({ kv, seed: tinySeed, clock: steppingClock([1_791_000_000_000]), random: () => 0.5 });
  const wrapper = ({ children }: { children: ReactNode }) => <DocsProvider store={store}>{children}</DocsProvider>;
  return { kv, store, wrapper };
}

describe('useDocs', () => {
  it('shows the seeded state and re-renders after an action', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => useDocs(), { wrapper });
    expect(result.current.event.itemsById.A1.status).toBe('open');
    await act(async () => {
      result.current.actions.toggleDone('A1');
    });
    expect(result.current.event.itemsById.A1.status).toBe('done');
    expect(result.current.event.done).toBe(1);
  });

  it('two hooks under one provider see the same snapshot', async () => {
    const { wrapper } = setup();
    const { result } = await renderHook(() => ({ a: useDocs(), b: useDocs() }), { wrapper });
    await act(async () => {
      result.current.a.actions.toggleDone('A2');
    });
    expect(result.current.b.event.itemsById.A2.status).toBe('done');
    expect(result.current.b.eventDoc).toBe(result.current.a.eventDoc);
  });
});

describe('useUiState', () => {
  it('patches the state and persists it to the kv', async () => {
    const { kv, wrapper } = setup();
    const { result } = await renderHook(() => useUiState(), { wrapper });
    expect(result.current[0].tab).toBe('poses');
    await act(async () => {
      result.current[1]({ tab: 'checklist' });
    });
    expect(result.current[0].tab).toBe('checklist');
    expect(JSON.parse(kv.dump()[uiKey(tinySeed.eventId)]).tab).toBe('checklist');
  });
});

describe('useStorageHealth', () => {
  it('flips to not-ok after a failed write', async () => {
    const { kv, wrapper } = setup();
    const { result } = await renderHook(() => useStorageHealth(), { wrapper });
    expect(result.current.ok).toBe(true);
    const docs = await renderHook(() => useDocs(), { wrapper });
    kv.failNext('set', new Error('disk full'));
    await act(async () => {
      docs.result.current.actions.toggleDone('A1');
    });
    expect(result.current.ok).toBe(false);
    expect(result.current.failures[0].kind).toBe('write-failed');
  });
});

describe('no provider', () => {
  it('useDocsStore returns the default singleton built on the (mocked) sqlite kv', async () => {
    const { result } = await renderHook(() => useDocsStore());
    expect(result.current).toBe(getDefaultDocsStore());
    expect(result.current.getSnapshot().eventId).toBe(ACTIVE_EVENT_ID);
    expect(mockDefaultKv.getItem('app:deviceId')).toMatch(/^d-[0-9a-z]{4}$/);
  });

  it('falls back to the active event and rewrites the key when the stored active-event id is unknown', () => {
    const prevKv = mockDefaultKv;
    const freshKv = createMemoryKvStore();
    freshKv.setItem(ACTIVE_EVENT_KEY, 'unknown-event-id');
    mockDefaultKv = freshKv;
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const isolated = require('../useDocs') as typeof import('../useDocs');
        const store = isolated.getDefaultDocsStore();
        expect(store.getSnapshot().eventId).toBe(ACTIVE_EVENT_ID);
        expect(freshKv.getItem(ACTIVE_EVENT_KEY)).toBe(ACTIVE_EVENT_ID);
      });
    } finally {
      mockDefaultKv = prevKv;
    }
  });
});
