import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { getDefaultChecklistListModeStore } from '../../../storage/checklistListMode';
import { ListErrorBoundary } from '../ListErrorBoundary';

jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

function Boom(): never {
  throw new Error('render failed');
}

describe('ListErrorBoundary', () => {
  let error: jest.SpyInstance;
  let warn: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, 'error').mockImplementation(() => {}); // React logs every caught render error
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    getDefaultChecklistListModeStore().set('custom');
  });
  afterEach(() => {
    error.mockRestore();
    warn.mockRestore();
    getDefaultChecklistListModeStore().set('native');
  });

  it('renders its children when nothing throws', async () => {
    await render(
      <ListErrorBoundary fallback={<Text>native</Text>}>
        <Text>custom</Text>
      </ListErrorBoundary>,
    );
    expect(screen.getByText('custom')).toBeTruthy();
    expect(getDefaultChecklistListModeStore().get()).toBe('custom');
  });

  it('a throwing child renders the fallback, flips the stored mode to native and warns', async () => {
    await render(
      <ListErrorBoundary fallback={<Text>native</Text>}>
        <Boom />
      </ListErrorBoundary>,
    );
    expect(screen.getByText('native')).toBeTruthy();
    expect(getDefaultChecklistListModeStore().get()).toBe('native');
    expect(warn).toHaveBeenCalled();
  });
});
