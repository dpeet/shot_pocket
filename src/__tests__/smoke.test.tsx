import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import TabsLayout from '../../app/(tabs)/_layout';
import Checklist from '../../app/(tabs)/checklist';
import Poses from '../../app/(tabs)/poses';
import Index from '../../app/index';

const routes = {
  index: Index,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/poses': Poses,
  '(tabs)/checklist': Checklist,
};

// Assert on the sublines: "Poses" and "Checklist" each appear twice (tab label + large title).
const POSES_SUBLINE = 'Scaffold · built in P7';
const CHECKLIST_SUBLINE = 'Scaffold · built in P8';

test('landing route redirects to the Poses tab', async () => {
  await renderRouter(routes, { initialUrl: '/' });
  expect(screen.getByText(POSES_SUBLINE)).toBeTruthy();
});

test('tab bar switches between Poses and Checklist', async () => {
  await renderRouter(routes, { initialUrl: '/' });

  await fireEvent.press(screen.getByRole('button', { name: /Checklist/ }));
  expect(screen.getByText(CHECKLIST_SUBLINE)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: /Poses/ }));
  expect(screen.getByText(POSES_SUBLINE)).toBeTruthy();
});
