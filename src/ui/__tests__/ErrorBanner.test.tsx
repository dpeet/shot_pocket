import { act, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { renderRouter } from 'expo-router/testing-library';
import { Text, View } from 'react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';
import ChecklistScreen from '../../../app/(tabs)/checklist';
import { tinySeed } from '../../domain/__fixtures__/domainFixtures';
import { createDocsStore, type DocsStore } from '../../storage/docsStore';
import { createMemoryKvStore } from '../../storage/kv';
import { DocsProvider, useStorageHealth } from '../../storage/useDocs';
import { makeStore, renderPosesApp } from '../../features/poses/__fixtures__/renderPoses';
import { ErrorBanner, useStorageAlertHaptic } from '../ErrorBanner';
import { setStorageBannerPreview } from '../storageBannerPreview';

jest.mock('../../pack', () => jest.requireActual('../../features/poses/__fixtures__/fixturePack'));
jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../../features/checklist/__fixtures__/swiftUiMock').swiftUi);
jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../../features/checklist/__fixtures__/swiftUiMock').modifiers);
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

const notify = Haptics.notificationAsync as jest.Mock;

function failingStore(): { store: DocsStore; fail: () => Promise<void> } {
  const kv = createMemoryKvStore();
  const store = createDocsStore({ kv, seed: tinySeed });
  // One failed write is enough to flip health to not-ok, and later writes then succeed (health keeps the failure).
  const fail = () => {
    kv.failNext('set');
    return act(async () => {
      store.actions.toggleDone('A1');
    });
  };
  return { store, fail };
}

/** testIDs in tree order, so "after the header, before the content" is checkable without layout. */
function testIdsInOrder(node: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap(testIdsInOrder);
  const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
  const children = (node.children ?? []).filter((c): c is ReactTestRendererJSON => typeof c !== 'string');
  return [...own, ...children.flatMap(testIdsInOrder)];
}

function findJson(node: ReactTestRendererJSON | ReactTestRendererJSON[] | null, testID: string): ReactTestRendererJSON | null {
  if (node === null) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findJson(n, testID);
      if (hit) return hit;
    }
    return null;
  }
  if (node.props.testID === testID) return node;
  for (const c of node.children ?? []) {
    if (typeof c === 'string') continue;
    const hit = findJson(c, testID);
    if (hit) return hit;
  }
  return null;
}

function rootChildIds(rootTestID: string): string[][] {
  const root = findJson(screen.toJSON(), rootTestID);
  if (root === null) throw new Error(`no ${rootTestID}`);
  return (root.children ?? []).map((c) => (typeof c === 'string' ? [] : testIdsInOrder(c)));
}

beforeEach(() => notify.mockClear());
afterEach(() => act(() => setStorageBannerPreview(false)));

describe('ErrorBanner visibility and copy', () => {
  it('renders nothing while storage is healthy', async () => {
    const store = makeStore();
    await render(
      <DocsProvider store={store}>
        <ErrorBanner />
      </DocsProvider>,
    );
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('shows the canvas copy as an alert after a failed write, and stays', async () => {
    const { store, fail } = failingStore();
    await render(
      <DocsProvider store={store}>
        <ErrorBanner />
      </DocsProvider>,
    );
    await fail();
    const banner = screen.getByTestId('error-banner');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(screen.getByText('Not saving — screenshot this')).toBeTruthy();
    expect(screen.getByText('Checks still show on screen but won’t survive a restart. Keep shooting; screenshot the checklist.')).toBeTruthy();
    await act(async () => {
      store.actions.toggleDone('A2');
    });
    expect(screen.getByTestId('error-banner')).toBeTruthy();
  });
});

describe('storage banner preview (1.75)', () => {
  function Probe() {
    return <Text testID="probe-health">{useStorageHealth().ok ? 'ok' : 'failing'}</Text>;
  }

  it('shows the banner while on without touching useStorageHealth, and hides it when off', async () => {
    const store = makeStore();
    await render(
      <DocsProvider store={store}>
        <ErrorBanner />
        <Probe />
      </DocsProvider>,
    );
    expect(screen.queryByTestId('error-banner')).toBeNull();
    await act(async () => setStorageBannerPreview(true));
    expect(screen.getByTestId('error-banner')).toBeTruthy();
    expect(screen.getByTestId('probe-health').props.children).toBe('ok');
    expect(store.getSnapshot().health.ok).toBe(true);
    await act(async () => setStorageBannerPreview(false));
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('does not fire the Warning haptic, because the real storage is still healthy', async () => {
    function Root() {
      useStorageAlertHaptic();
      return <ErrorBanner />;
    }
    await render(
      <DocsProvider store={makeStore()}>
        <Root />
      </DocsProvider>,
    );
    await act(async () => setStorageBannerPreview(true));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('useStorageAlertHaptic', () => {
  function Root() {
    useStorageAlertHaptic();
    return (
      <View>
        <ErrorBanner />
        <ErrorBanner />
      </View>
    );
  }

  it('fires the Warning haptic once, however many banners are mounted, and not again on a second failure', async () => {
    const { store, fail } = failingStore();
    await render(
      <DocsProvider store={store}>
        <Root />
      </DocsProvider>,
    );
    expect(notify).not.toHaveBeenCalled();
    await fail();
    expect(screen.getAllByTestId('error-banner')).toHaveLength(2);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Warning);
    await fail();
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('placement (D9)', () => {
  it('Poses: banner sits after the header and before the grid, and the filter bar stays last', async () => {
    const { store, fail } = failingStore();
    await renderPosesApp(store);
    await fail();
    const children = rootChildIds('screen-poses');
    const flat = children.flat();
    expect(flat.indexOf('poses-count')).toBeGreaterThanOrEqual(0);
    expect(flat.indexOf('error-banner')).toBeGreaterThan(flat.indexOf('poses-count'));
    expect(flat.indexOf('error-banner')).toBeLessThan(flat.indexOf('pose-tile-aaaaaaaaaaaa'));
    // The banner is its own direct child of the screen column, directly after the header; the filter bar is the last child.
    expect(children[1]).toEqual(['error-banner']);
    expect(children[children.length - 1]).toContain('chip-moment-all');
  });

  it('Checklist overview: banner sits after the header and before the cards, and the panel stays below the content', async () => {
    const { store, fail } = failingStore();
    await renderRouter(
      {
        index: () => (
          <DocsProvider store={store}>
            <ChecklistScreen />
          </DocsProvider>
        ),
      },
      { initialUrl: '/' },
    );
    await fail();
    const children = rootChildIds('screen-checklist');
    const flat = children.flat();
    expect(flat.indexOf('error-banner')).toBeGreaterThan(flat.indexOf('checklist-title'));
    expect(flat.indexOf('error-banner')).toBeLessThan(flat.indexOf('overview-card-A'));
    expect(children[1]).toEqual(['error-banner']);
    const contentIndex = children.findIndex((ids) => ids.includes('overview-card-A'));
    const panelIndex = children.findIndex((ids) => ids.includes('overview-hint'));
    expect(contentIndex).toBe(2);
    expect(panelIndex).toBe(3);
  });

  it('Checklist focused list: banner sits before the list rows and the switcher panel stays below them', async () => {
    const { store, fail } = failingStore();
    store.updateUi({ focusListId: 'A' });
    await renderRouter(
      {
        index: () => (
          <DocsProvider store={store}>
            <ChecklistScreen />
          </DocsProvider>
        ),
      },
      { initialUrl: '/' },
    );
    await fail();
    const children = rootChildIds('screen-checklist');
    const flat = children.flat();
    expect(flat.indexOf('error-banner')).toBeLessThan(flat.indexOf('row-A1'));
    expect(children[1]).toEqual(['error-banner']);
    expect(children.findIndex((ids) => ids.includes('row-A1'))).toBe(2);
    expect(children.findIndex((ids) => ids.includes('switcher-all'))).toBe(3);
  });
});
