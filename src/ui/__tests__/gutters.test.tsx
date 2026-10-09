import { act, render, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';
import ChecklistScreen from '../../../app/(tabs)/checklist';
import { tinySeed } from '../../domain/__fixtures__/domainFixtures';
import { FilterBar } from '../../features/poses/FilterBar';
import { createDocsStore } from '../../storage/docsStore';
import { createMemoryKvStore } from '../../storage/kv';
import { DocsProvider } from '../../storage/useDocs';
import { ErrorBanner } from '../ErrorBanner';
import { setStorageBannerPreview } from '../storageBannerPreview';

jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../../features/checklist/__fixtures__/swiftUiMock').swiftUi);
jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../../features/checklist/__fixtures__/swiftUiMock').modifiers);

// Memory kv so the default stores never open sqlite.
jest.mock('../../storage/kv', () => {
  const actual = jest.requireActual('../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

// DP11: surfaces sit on a 16 pt gutter; 20 pt is for list-row content and header text only.
const SURFACE_GUTTER = 16;

const store = () => createDocsStore({ kv: createMemoryKvStore(), seed: tinySeed });

describe('DP11 gutters', () => {
  afterEach(() => act(async () => setStorageBannerPreview(false)));

  it('the storage banner insets 16 pt', async () => {
    await act(async () => setStorageBannerPreview(true));
    await render(
      <DocsProvider store={store()}>
        <ErrorBanner />
      </DocsProvider>,
    );
    expect(StyleSheet.flatten(screen.getByTestId('error-banner').props.style).marginHorizontal).toBe(SURFACE_GUTTER);
  });

  it('the filter chip rows inset 16 pt', async () => {
    await render(<FilterBar moments={['Pre']} looks={['Candid']} hasUntagged={false} moment={null} look={null} onMoment={() => {}} onLook={() => {}} />);
    for (const row of ['chips-moment', 'chips-look']) {
      expect(StyleSheet.flatten(screen.getByTestId(row).props.contentContainerStyle).paddingHorizontal).toBe(SURFACE_GUTTER);
    }
  });

  it('the overview cards column insets 16 pt', async () => {
    await renderRouter(
      {
        index: () => (
          <DocsProvider store={store()}>
            <ChecklistScreen />
          </DocsProvider>
        ),
      },
      { initialUrl: '/' },
    );
    expect(StyleSheet.flatten(screen.getByTestId('overview').props.contentContainerStyle).paddingHorizontal).toBe(SURFACE_GUTTER);
  });
});
