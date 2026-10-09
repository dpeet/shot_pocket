import { act, renderHook } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { getDefaultAppearanceStore } from '../../storage/appearanceMode';
import { darkTokens, lightTokens, useTheme } from '../theme';

// Memory kv so the default appearance store never opens sqlite.
jest.mock('../../storage/kv', () => {
  const actual = jest.requireActual('../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

let os: 'light' | 'dark' = 'light';
beforeEach(() => {
  os = 'light';
  jest.spyOn(ReactNative, 'useColorScheme').mockImplementation(() => os);
});
afterEach(async () => {
  await act(async () => getDefaultAppearanceStore().set('system'));
  jest.restoreAllMocks();
});

describe('useTheme', () => {
  it.each([
    ['light', lightTokens],
    ['dark', darkTokens],
  ] as const)('System follows a %s OS', async (osScheme, tokens) => {
    os = osScheme;
    const { result } = await renderHook(() => useTheme());
    expect(result.current.scheme).toBe(osScheme);
    expect(result.current.t).toBe(tokens);
  });

  it('Dark overrides a light OS at once, and System goes back', async () => {
    const { result } = await renderHook(() => useTheme());
    await act(async () => getDefaultAppearanceStore().set('dark'));
    expect(result.current.t).toBe(darkTokens);
    await act(async () => getDefaultAppearanceStore().set('system'));
    expect(result.current.t).toBe(lightTokens);
  });

  it('Light overrides a dark OS', async () => {
    os = 'dark';
    const { result } = await renderHook(() => useTheme());
    await act(async () => getDefaultAppearanceStore().set('light'));
    expect(result.current.scheme).toBe('light');
  });
});
