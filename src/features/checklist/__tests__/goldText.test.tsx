import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';
import ChecklistScreen from '../../../../app/(tabs)/checklist';
import sampleEventJson from '../../../../content/events/sample/event.json';
import type { EventSeed } from '../../../domain/types';
import { getDefaultAppearanceStore } from '../../../storage/appearanceMode';
import { createDocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';
import { darkTokens, lightTokens } from '../../../ui/theme';

jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../__fixtures__/swiftUiMock').swiftUi);
jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../__fixtures__/swiftUiMock').modifiers);
// Memory kv so the default appearance store never opens sqlite.
jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

const sampleSeed = sampleEventJson as unknown as EventSeed;

/** Mounts the Checklist screen under a forced OS scheme. */
async function mount(scheme: 'light' | 'dark') {
  jest.spyOn(ReactNative, 'useColorScheme').mockImplementation(() => scheme);
  const store = createDocsStore({ kv: createMemoryKvStore(), seed: sampleSeed });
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

afterEach(async () => {
  await act(async () => getDefaultAppearanceStore().set('system'));
  jest.restoreAllMocks();
});

const colorOf = (el: ReturnType<typeof screen.getByTestId>): unknown => StyleSheet.flatten(el.props.style)?.color;

describe('T1: gold used as text takes accentText (fills stay accent)', () => {
  it.each([
    ['light', lightTokens],
    ['dark', darkTokens],
  ] as const)('%s: the overview card n/m progress and the list meta progress use accentText', async (scheme, tokens) => {
    await mount(scheme);
    // The card progress has no testID; it is the "0/<total>" text beside the heading.
    const cardProgress = screen.getAllByText(/^\d+\/\d+$/)[0];
    expect(colorOf(cardProgress)).toBe(tokens.accentText);
    await fireEvent.press(screen.getByTestId('overview-card-A'));
    expect(colorOf(screen.getByTestId('list-progress'))).toBe(tokens.accentText);
  });
});
