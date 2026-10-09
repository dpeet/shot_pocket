import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { ActionSheetIOS } from 'react-native';
import EventScreen from '../../../../app/event';
import { TINY_POSE_IDS, makeCtx, tinySeed } from '../../../domain/__fixtures__/domainFixtures';
import { setDeviceName } from '../../../domain/eventDoc';
import { createDocsStore, type DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore, type MemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';
import { getDefaultSyncStatus } from '../../../sync/syncStatus';
// jest-expo reports the light colour scheme, so the screen renders the light tokens.
import { darkTokens, lightTokens } from '../../../ui/theme';
import { getDefaultAppearanceStore } from '../../../storage/appearanceMode';
import { getDefaultChecklistListModeStore } from '../../../storage/checklistListMode';
import { getDefaultPoseDragModeStore } from '../../../storage/poseDragMode';
import { getDefaultPoseOrderStore } from '../../../storage/poseOrderStore';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.0.3', ios: { buildNumber: '3' } } } }));
jest.mock('../../../pack', () => jest.requireActual('../../poses/__fixtures__/fixturePack'));
// The default sync status opens the sqlite kv; swap it for memory so the test is hermetic (C2 S4).
jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

const [POSE_A, POSE_B] = TINY_POSE_IDS;

async function mount(prepare?: (store: DocsStore) => void): Promise<{ store: DocsStore; kv: MemoryKvStore }> {
  const kv = createMemoryKvStore();
  const store = createDocsStore({ kv, seed: tinySeed });
  prepare?.(store);
  const Layout = () => (
    <DocsProvider store={store}>
      <Stack />
    </DocsProvider>
  );
  await renderRouter({ _layout: Layout, event: EventScreen }, { initialUrl: '/event' });
  return { store, kv };
}

const text = (testID: string): string => {
  const el = screen.getByTestId(testID);
  return [el.props.children].flat(Infinity).join('');
};
const press = async (testID: string): Promise<void> => {
  await fireEvent.press(screen.getByTestId(testID));
};

let sheet: jest.SpyInstance;
beforeEach(() => {
  getDefaultPoseOrderStore().set([]);
  sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
});
afterEach(() => {
  sheet.mockRestore();
});

/** The Event screen's toast has one text node; read it through the toast's own subtree. */
const toastMessage = (): string => String(within(screen.getByTestId('toast')).getAllByText(/./)[0].props.children);
/** A disc is a View around one letter. */
const discLetter = (testID: string): string => String(within(screen.getByTestId(testID)).getByText(/./).props.children);
const choose = async (index: number): Promise<void> => {
  const callback = sheet.mock.calls[sheet.mock.calls.length - 1][1] as (i: number) => void;
  await act(async () => {
    callback(index);
  });
};
const lastSheetOptions = () => sheet.mock.calls[sheet.mock.calls.length - 1][0];

describe('Event card, sync and phone rows', () => {
  it('shows the event name, summary and the unnamed/other-phone state', async () => {
    const { store } = await mount((s) => {
      s.actions.toggleDone('A1');
      s.actions.setPoseUsed(POSE_A, true);
    });
    expect(screen.getByTestId('screen-event')).toBeTruthy();
    expect(screen.getByText('Test Wedding')).toBeTruthy();
    expect(text('event-summary')).toBe('Sat the wedding date · 1 / 5 shots · 1 pose used');
    expect(text('event-shared-with')).toBe('No other phone yet');

    const other = makeCtx('d-bbbb', () => Date.now() + 5000);
    const doc = setDeviceName(store.getSnapshot().eventDoc, other, 'Guest').doc;
    await act(async () => {
      store.applyRemote({ event: doc.registers, poses: {} });
    });
    expect(text('event-shared-with')).toBe('Guest');
    expect(discLetter('event-shared-with-disc')).toBe('W');
  });

  it('Last synced: Never, then a danger "Sync not configured", then a success time (G3)', async () => {
    // One test, because the default sync status is a module singleton and cannot be reset between tests.
    const status = getDefaultSyncStatus();
    await mount();
    expect(text('event-last-synced')).toBe('Never');
    expect(screen.getByTestId('event-last-synced')).not.toHaveStyle({ color: lightTokens.danger });

    await act(async () => {
      status.recordFailure('misconfigured', '', null, Date.now());
    });
    expect(text('event-last-synced')).toBe('Sync not configured');
    expect(screen.getByTestId('event-last-synced')).toHaveStyle({ color: lightTokens.danger });

    await act(async () => {
      status.recordSuccess(Date.now() - 14 * 60_000);
    });
    expect(text('event-last-synced')).toMatch(/^\d{1,2}:\d{2} (AM|PM) · 14 min ago$/);
    expect(screen.getByTestId('event-last-synced')).not.toHaveStyle({ color: lightTokens.danger });
  });

  it('shows the pack stats, pack build time, saving state and app build', async () => {
    await mount();
    expect(text('event-pack')).toBe('4 poses · 3 tagged');
    expect(text('event-pack-built')).toMatch(/^Oct \d{1,2}, 2026 · \d{1,2}:\d{2} (AM|PM)$/);
    expect(text('event-saving')).toBe('OK');
    // The mocked config carries a build number on purpose: the row must show the bare version (versioning, Devon 2026-10-08).
    expect(text('event-app-build')).toBe('0.0.3');
  });

  it('D22: Saving reads Failing and lists each failure after a write fails', async () => {
    const { kv, store } = await mount();
    expect(screen.queryByTestId('error-banner')).toBeNull();
    kv.failNext('set');
    await act(async () => {
      store.actions.toggleDone('A1');
    });
    expect(text('event-saving')).toBe('Failing');
    expect(screen.getByTestId('error-banner')).toBeTruthy();
    expect(screen.getByText('write-failed · event:test-event:doc:v1')).toBeTruthy();
    expect(text('event-device-id')).toBe(`Device ${store.getSnapshot().deviceId}`);
  });
});

describe('device name (D14)', () => {
  it('shows the hint while unnamed; "  Devon  " + submit saves "Devon", shows the D disc and an Undo toast', async () => {
    const { store } = await mount();
    const self = store.getSnapshot().deviceId;
    expect(screen.getByTestId('event-name-hint')).toBeTruthy();
    expect(discLetter('event-device-disc')).toBe('?');

    await fireEvent.changeText(screen.getByTestId('event-device-name'), '  Devon  ');
    await fireEvent(screen.getByTestId('event-device-name'), 'submitEditing');
    expect(store.getSnapshot().event.deviceNames[self]).toBe('Devon');
    expect(screen.getByTestId('event-device-name').props.value).toBe('Devon');
    expect(discLetter('event-device-disc')).toBe('D');
    expect(screen.queryByTestId('event-name-hint')).toBeNull();
    expect(toastMessage()).toBe('Name saved');

    // Blur after submit does not write or toast a second time.
    const before = store.getSnapshot().eventDoc;
    await fireEvent(screen.getByTestId('event-device-name'), 'blur');
    expect(store.getSnapshot().eventDoc).toBe(before);

    await press('toast-undo');
    expect(store.getSnapshot().event.deviceNames[self]).toBe('');
    expect(screen.getByTestId('event-name-hint')).toBeTruthy();
  });

  it('a blank submit writes nothing', async () => {
    const { store } = await mount();
    const before = store.getSnapshot().eventDoc;
    await fireEvent.changeText(screen.getByTestId('event-device-name'), '   ');
    await fireEvent(screen.getByTestId('event-device-name'), 'submitEditing');
    expect(store.getSnapshot().eventDoc).toBe(before);
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.getByTestId('event-device-name').props.value).toBe('');
  });

  it('blur also saves', async () => {
    const { store } = await mount();
    await fireEvent.changeText(screen.getByTestId('event-device-name'), 'Guest');
    await fireEvent(screen.getByTestId('event-device-name'), 'blur');
    expect(store.getSnapshot().event.deviceNames[store.getSnapshot().deviceId]).toBe('Guest');
  });
});

describe('resets (A15, A19)', () => {
  it('Clear used poses: sheet copy, Cancel changes nothing, confirm clears with an Undo toast', async () => {
    const { store } = await mount((s) => {
      s.actions.setPoseUsed(POSE_A, true);
      s.actions.setPoseUsed(POSE_B, true);
    });
    await press('btn-clear-used');
    expect(lastSheetOptions()).toEqual(
      expect.objectContaining({
        title: 'Clear used marks on 2 poses?',
        message: 'Every pose in the the couple pack becomes unused again, on both phones.',
        options: ['Clear used poses', 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
      }),
    );
    await choose(1);
    expect(store.getSnapshot().event.usedPoseIds.size).toBe(2);
    expect(screen.queryByTestId('toast')).toBeNull();

    await press('btn-clear-used');
    await choose(0);
    expect(store.getSnapshot().event.usedPoseIds.size).toBe(0);
    expect(toastMessage()).toBe('Cleared used marks on 2 poses');
    expect(text('event-summary')).toContain('0 poses used');

    await press('toast-undo');
    expect([...store.getSnapshot().event.usedPoseIds].sort()).toEqual([POSE_A, POSE_B].sort());
  });

  it('counts only marks on poses in the pack, while confirm still clears the stale mark too (review C5 G1)', async () => {
    const STALE = 'deadbeef0000'; // a pose removed from the pack, like IMG_2587
    const { store } = await mount((s) => {
      s.actions.setPoseUsed(POSE_A, true);
      s.actions.setPoseUsed(STALE, true);
    });
    expect(text('event-summary')).toContain('· 1 pose used');
    await press('btn-clear-used');
    expect(lastSheetOptions()).toEqual(expect.objectContaining({ title: 'Clear used marks on 1 pose?' }));
    await choose(0);
    expect(toastMessage()).toBe('Cleared used marks on 1 pose');
    expect(store.getSnapshot().event.usedPoseIds.size).toBe(0);
  });

  it('with only a stale mark it toasts "No used poses to clear" instead of asking', async () => {
    await mount((s) => {
      s.actions.setPoseUsed('deadbeef0000', true);
    });
    expect(text('event-summary')).toContain('· 0 poses used');
    await press('btn-clear-used');
    expect(sheet).not.toHaveBeenCalled();
    expect(toastMessage()).toBe('No used poses to clear');
  });

  it('with no used poses it toasts instead of asking', async () => {
    await mount();
    await press('btn-clear-used');
    expect(sheet).not.toHaveBeenCalled();
    expect(toastMessage()).toBe('No used poses to clear');
  });

  it('Reset checklist: confirm reopens A1 and removes the added item; Undo brings both back', async () => {
    const { store } = await mount((s) => {
      s.actions.toggleDone('A1');
      s.actions.addItem({ listId: 'A', label: 'Extra shot' });
    });
    const addedId = Object.keys(store.getSnapshot().event.itemsById).find((id) => id.startsWith('u-'));
    expect(addedId).toBeDefined();
    await press('btn-reset-checklist');
    expect(lastSheetOptions()).toEqual(
      expect.objectContaining({
        title: 'Reset checklist to original?',
        message: 'All 5 shots go back to unchecked and added shots are removed, on both phones.',
        options: ['Reset checklist', 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
      }),
    );
    await choose(0);
    const after = store.getSnapshot().event;
    expect(after.itemsById.A1.status).toBe('open');
    expect(after.itemsById[addedId as string]).toBeUndefined();
    expect(toastMessage()).toBe('Checklist reset');

    await press('toast-undo');
    const undone = store.getSnapshot().event;
    expect(undone.itemsById.A1.status).toBe('done');
    expect(undone.itemsById[addedId as string]).toBeDefined();
  });
});

describe('Reset pose order (pose-grid-reorder 2.6)', () => {
  it('sits between Clear used poses and Reset checklist', async () => {
    await mount();
    expect(screen.getByTestId('btn-reset-pose-order')).toBeTruthy();
    expect(screen.getByText('Reset pose order to original')).toBeTruthy();
    const labels = screen.getAllByRole('button').map((b) => b.props.testID).filter((id) => typeof id === 'string' && id.startsWith('btn-'));
    expect(labels.slice(labels.indexOf('btn-clear-used'), labels.indexOf('btn-reset-checklist') + 1)).toEqual([
      'btn-clear-used',
      'btn-reset-pose-order',
      'btn-reset-checklist',
    ]);
  });

  it('with no custom order and no shuffle it toasts instead of asking', async () => {
    await mount();
    await press('btn-reset-pose-order');
    expect(sheet).not.toHaveBeenCalled();
    expect(toastMessage()).toBe('Pose order is already the original');
  });

  it('a stored order equal to the pack order (and no shuffle) also toasts instead of asking', async () => {
    await mount();
    await act(async () => {
      getDefaultPoseOrderStore().set([...TINY_POSE_IDS]);
    });
    await press('btn-reset-pose-order');
    expect(sheet).not.toHaveBeenCalled();
    expect(toastMessage()).toBe('Pose order is already the original');
  });

  it('confirm clears the order and the shuffle seed; Undo restores both', async () => {
    const { store } = await mount((s) => {
      s.updateUi({ shuffleSeed: 7 });
    });
    await act(async () => {
      getDefaultPoseOrderStore().set([POSE_B, POSE_A]);
    });
    await press('btn-reset-pose-order');
    expect(lastSheetOptions()).toEqual(
      expect.objectContaining({
        title: 'Reset pose order to original?',
        options: ['Reset pose order', 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
      }),
    );
    await choose(1);
    expect(getDefaultPoseOrderStore().get()).toEqual([POSE_B, POSE_A]);
    expect(screen.queryByTestId('toast')).toBeNull();

    await press('btn-reset-pose-order');
    await choose(0);
    expect(getDefaultPoseOrderStore().get()).toEqual([]);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(0);
    expect(toastMessage()).toBe('Pose order reset');

    await press('toast-undo');
    expect(getDefaultPoseOrderStore().get()).toEqual([POSE_B, POSE_A]);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(7);
  });

  it('a shuffle alone (no custom order) still asks and resets the seed', async () => {
    const { store } = await mount((s) => {
      s.updateUi({ shuffleSeed: 5 });
    });
    await press('btn-reset-pose-order');
    await choose(0);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(0);
  });
});

test('the Reset section has no explanatory caption about asking first or Undo', async () => {
  await mount();
  expect(screen.queryByText(/Whole-event actions ask first/)).toBeNull();
});

describe('Checklist list toggle (custom list 1.1)', () => {
  const selected = (testID: string): boolean => screen.getByTestId(testID).props.accessibilityState?.selected === true;

  // One test, because the mode store is a module singleton shared by the Event and Checklist screens.
  it('starts on Native, switches to Custom and back, and stores the choice under app:checklistList', async () => {
    await mount();
    expect(selected('checklist-list-native')).toBe(true);
    expect(selected('checklist-list-custom')).toBe(false);

    await press('checklist-list-custom');
    expect(selected('checklist-list-custom')).toBe(true);
    expect(selected('checklist-list-native')).toBe(false);
    expect(getDefaultChecklistListModeStore().get()).toBe('custom');

    await press('checklist-list-native');
    expect(selected('checklist-list-native')).toBe(true);
    expect(getDefaultChecklistListModeStore().get()).toBe('native');
  });
});

describe('Drag to reorder poses switch (pose grid reorder)', () => {
  // One test, because the drag-mode store is a module singleton shared with the Poses screen.
  it('is off by default, turns on and off, and stores the choice under app:poseDrag', async () => {
    await mount();
    expect(screen.getByText('Drag to reorder poses')).toBeTruthy();
    expect(screen.getByTestId('setting-pose-drag').props.value).toBe(false);

    await fireEvent(screen.getByTestId('setting-pose-drag'), 'valueChange', true);
    expect(screen.getByTestId('setting-pose-drag').props.value).toBe(true);
    expect(getDefaultPoseDragModeStore().get()).toBe(true);

    await fireEvent(screen.getByTestId('setting-pose-drag'), 'valueChange', false);
    expect(screen.getByTestId('setting-pose-drag').props.value).toBe(false);
    expect(getDefaultPoseDragModeStore().get()).toBe(false);
  });
});

describe('Display section (Devon 2026-10-08)', () => {
  it('Hide used poses and Hide done shots write the UiState fields the tabs read, and show their current value', async () => {
    const { store } = await mount();
    expect(screen.getByTestId('setting-hide-used').props.value).toBe(false);
    expect(screen.getByTestId('setting-hide-done').props.value).toBe(false);

    await fireEvent(screen.getByTestId('setting-hide-used'), 'valueChange', true);
    expect(store.getSnapshot().ui.hideUsed).toBe(true);
    expect(screen.getByTestId('setting-hide-used').props.value).toBe(true);

    await fireEvent(screen.getByTestId('setting-hide-done'), 'valueChange', true);
    expect(store.getSnapshot().ui.hideDone).toBe(true);
    expect(store.getSnapshot().ui.hideUsed).toBe(true);
  });

  it('reflects a value already stored by the tabs', async () => {
    await mount((s) => s.updateUi({ hideDone: true }));
    expect(screen.getByTestId('setting-hide-done').props.value).toBe(true);
  });
});

describe('Preview storage banner (custom list 1.75)', () => {
  it('forces the banner on without touching the real storage health, and switching off clears it', async () => {
    const { store } = await mount();
    expect(screen.queryByTestId('error-banner')).toBeNull();

    await fireEvent(screen.getByTestId('setting-preview-banner'), 'valueChange', true);
    expect(screen.getByTestId('error-banner')).toBeTruthy();
    expect(screen.getByTestId('setting-preview-banner').props.value).toBe(true);
    // The real health stays ok: Saving reads OK and no failure captions appear.
    expect(text('event-saving')).toBe('OK');
    expect(store.getSnapshot().health.ok).toBe(true);
    expect(screen.queryAllByTestId('event-failure')).toHaveLength(0);

    await fireEvent(screen.getByTestId('setting-preview-banner'), 'valueChange', false);
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('never persists: the docs kv is unchanged by the toggle', async () => {
    const { kv } = await mount();
    const before = JSON.stringify(kv.dump());
    await fireEvent(screen.getByTestId('setting-preview-banner'), 'valueChange', true);
    expect(JSON.stringify(kv.dump())).toBe(before);
    await fireEvent(screen.getByTestId('setting-preview-banner'), 'valueChange', false);
  });
});

describe('Appearance toggle (Devon 2026-10-08)', () => {
  const selected = (testID: string): boolean => screen.getByTestId(testID).props.accessibilityState?.selected === true;
  afterEach(() => act(() => getDefaultAppearanceStore().set('system')));

  it('starts on System, switches to Dark and Light, and stores the choice in the appearance store', async () => {
    await mount();
    expect(selected('appearance-system')).toBe(true);

    await press('appearance-dark');
    expect(selected('appearance-dark')).toBe(true);
    expect(selected('appearance-system')).toBe(false);
    expect(getDefaultAppearanceStore().get()).toBe('dark');

    await press('appearance-light');
    expect(selected('appearance-light')).toBe(true);
    expect(getDefaultAppearanceStore().get()).toBe('light');
  });

  it('re-themes the open screen at once', async () => {
    await mount();
    await press('appearance-dark');
    expect(screen.getByTestId('screen-event').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ backgroundColor: darkTokens.bg })]));
  });
});

describe('Section order (Devon 2026-10-08)', () => {
  it('reads Event, Sync, Display, On this phone, Reset, Experimental', async () => {
    await mount();
    const heads = screen.getAllByRole('header').map((h) => String(h.props.children));
    expect(heads.filter((h) => ['Event', 'Sync', 'Display', 'On this phone', 'Reset', 'Experimental'].includes(h))).toEqual([
      'Event',
      'Sync',
      'Display',
      'On this phone',
      'Reset',
      'Experimental',
    ]);
  });

  it('keeps the Display caption', async () => {
    await mount();
    expect(screen.getByText('Applies to this phone only.')).toBeTruthy();
  });
});
