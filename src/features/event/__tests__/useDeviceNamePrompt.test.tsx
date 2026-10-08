import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Alert, type AlertButton } from 'react-native';
import { tinySeed } from '../../../domain/__fixtures__/domainFixtures';
import { createDocsStore, type DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore, type MemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';
import { DEVICE_NAME_PROMPTED_KEY, useDeviceNamePrompt } from '../useDeviceNamePrompt';

// The hook opens the sqlite kv itself; hand it the same memory kv the docs store uses (C2 S4).
let mockKv: MemoryKvStore;
jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => mockKv };
});

let prompt: jest.SpyInstance;
beforeEach(() => {
  mockKv = createMemoryKvStore();
  prompt = jest.spyOn(Alert, 'prompt').mockImplementation(() => {});
});
afterEach(() => {
  prompt.mockRestore();
  jest.restoreAllMocks();
});

async function run(store: DocsStore): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => <DocsProvider store={store}>{children}</DocsProvider>;
  await renderHook(() => useDeviceNamePrompt(), { wrapper });
}

const newStore = (): DocsStore => createDocsStore({ kv: mockKv, seed: tinySeed });
const ownName = (store: DocsStore): string | undefined => {
  const { deviceId, event } = store.getSnapshot();
  return event.deviceNames[deviceId];
};
const button = (text: string): AlertButton => {
  const buttons = prompt.mock.calls[0][2] as AlertButton[];
  return buttons.find((b) => b.text === text) as AlertButton;
};

describe('useDeviceNamePrompt (D23a)', () => {
  it('asks once on an unnamed store, with the plan copy', async () => {
    await run(newStore());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(prompt.mock.calls[0][0]).toBe('Name this phone');
    expect(prompt.mock.calls[0][1]).toBe('Its first letter marks the shots you check, e.g. Devon’s iPhone.');
    expect((prompt.mock.calls[0][2] as AlertButton[]).map((b) => b.text)).toEqual(['Later', 'Save']);
    expect(mockKv.getItem(DEVICE_NAME_PROMPTED_KEY)).toBeNull();
  });

  it('Save "  Devon " writes "Devon" and sets the flag', async () => {
    const store = newStore();
    await run(store);
    (button('Save').onPress as (value?: string) => void)('  Devon ');
    expect(ownName(store)).toBe('Devon');
    expect(mockKv.getItem(DEVICE_NAME_PROMPTED_KEY)).toBe('1');
  });

  it('Save with a blank value writes nothing but sets the flag', async () => {
    const store = newStore();
    await run(store);
    (button('Save').onPress as (value?: string) => void)('   ');
    expect(ownName(store)).toBeUndefined();
    expect(mockKv.getItem(DEVICE_NAME_PROMPTED_KEY)).toBe('1');
  });

  it('Later writes no name but sets the flag, so the next launch does not ask', async () => {
    const store = newStore();
    await run(store);
    (button('Later').onPress as () => void)();
    expect(ownName(store)).toBeUndefined();
    expect(mockKv.getItem(DEVICE_NAME_PROMPTED_KEY)).toBe('1');

    prompt.mockClear();
    await run(newStore());
    expect(prompt).not.toHaveBeenCalled();
  });

  it('does not ask when the phone is already named', async () => {
    const store = newStore();
    store.actions.setDeviceName('Guest');
    await run(store);
    expect(prompt).not.toHaveBeenCalled();
  });

  it('does not ask when it was asked before', async () => {
    mockKv.setItem(DEVICE_NAME_PROMPTED_KEY, '1');
    await run(newStore());
    expect(prompt).not.toHaveBeenCalled();
  });

  it('a kv read failure warns and neither throws nor prompts', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const store = newStore();
    mockKv.failNext('get');
    await run(store);
    expect(prompt).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(store.getSnapshot().health.ok).toBe(true);
  });

  it('a kv write failure on a button warns and does not raise the storage banner', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const store = newStore();
    await run(store);
    mockKv.failNext('set');
    expect(() => (button('Later').onPress as () => void)()).not.toThrow();
    expect(warn).toHaveBeenCalled();
    expect(store.getSnapshot().health.ok).toBe(true);
  });
});
