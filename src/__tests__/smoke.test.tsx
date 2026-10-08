import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import TabsLayout from '../../app/(tabs)/_layout';
import Checklist from '../../app/(tabs)/checklist';
import Poses from '../../app/(tabs)/poses';
import Index from '../../app/index';

// Screens read the app-wide docs store; swap the sqlite kv for the in-memory one, because jest has no native sqlite (C2 S4).
jest.mock('../storage/kv', () => {
  const actual = jest.requireActual('../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

const routes = {
  index: Index,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/poses': Poses,
  '(tabs)/checklist': Checklist,
};

// Assert on screen-root testIDs, because P7/P8 replace the screens' text and both titles also appear as tab labels.
const POSES = 'screen-poses';
const CHECKLIST = 'screen-checklist';

test('landing route redirects to the Poses tab', async () => {
  await renderRouter(routes, { initialUrl: '/' });
  expect(screen.getByTestId(POSES)).toBeTruthy();
});

test('tab bar switches between Poses and Checklist', async () => {
  await renderRouter(routes, { initialUrl: '/' });

  await fireEvent.press(screen.getByRole('button', { name: /Checklist/ }));
  expect(screen.getByTestId(CHECKLIST)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: /Poses/ }));
  expect(screen.getByTestId(POSES)).toBeTruthy();
});
