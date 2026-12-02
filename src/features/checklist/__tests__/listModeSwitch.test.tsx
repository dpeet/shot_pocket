import { act, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import ChecklistScreen from '../../../../app/(tabs)/checklist';
import sampleEventJson from '../../../../content/events/sample/event.json';
import type { EventSeed } from '../../../domain/types';
import { getDefaultChecklistListModeStore } from '../../../storage/checklistListMode';
import { createDocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';

jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../__fixtures__/swiftUiMock').swiftUi);
jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../__fixtures__/swiftUiMock').modifiers);
// The gesture list is spiked in the simulator (todo Phase 0); here only the choice of list is under test.
jest.mock('../CustomChecklistList', () => {
  const { View } = jest.requireActual('react-native');
  return { CustomChecklistList: () => <View testID="custom-list-stub" /> };
});
jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

const sampleSeed = sampleEventJson as unknown as EventSeed;

async function mountFocusedOnC(): Promise<void> {
  const store = createDocsStore({ kv: createMemoryKvStore(), seed: sampleSeed });
  store.updateUi({ focusListId: 'C' });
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
}

describe('checklist list mode', () => {
  afterEach(() => {
    getDefaultChecklistListModeStore().set('native');
  });

  it('renders the custom list by default (Devon D5, 2026-10-09)', async () => {
    await mountFocusedOnC();
    expect(screen.getByTestId('custom-list-stub')).toBeTruthy();
    expect(screen.queryByTestId('foreach-active')).toBeNull();
  });

  it('renders the native list when the stored mode is native', async () => {
    getDefaultChecklistListModeStore().set('native');
    await mountFocusedOnC();
    expect(screen.getByTestId('foreach-active')).toBeTruthy();
    expect(screen.queryByTestId('custom-list-stub')).toBeNull();
  });

  it('renders the custom list when the mode is custom, and switches live', async () => {
    getDefaultChecklistListModeStore().set('custom');
    await mountFocusedOnC();
    expect(screen.getByTestId('custom-list-stub')).toBeTruthy();
    expect(screen.queryByTestId('foreach-active')).toBeNull();

    await act(async () => {
      getDefaultChecklistListModeStore().set('native');
    });
    expect(screen.getByTestId('foreach-active')).toBeTruthy();
  });
});
