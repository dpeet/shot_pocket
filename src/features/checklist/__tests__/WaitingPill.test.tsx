import { act, render, screen } from '@testing-library/react-native';

import { EXIT_MS } from '../../../ui/UndoToast';
import { WaitingPill } from '../WaitingPill';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const pill = (visible: boolean, count = 3) => (
  <WaitingPill count={count} visible={visible} bottom={100} lift={0} onPress={() => {}} />
);

test('pill stays mounted through its exit and unmounts afterwards', async () => {
  const view = await render(pill(true));
  expect(screen.queryByTestId('waiting-pill')).not.toBeNull();
  await view.rerender(pill(false, 0));
  expect(screen.queryByTestId('waiting-pill')).not.toBeNull();
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50));
  expect(screen.queryByTestId('waiting-pill')).toBeNull();
});

test('pill is absent until first shown', async () => {
  await render(pill(false, 0));
  expect(screen.queryByTestId('waiting-pill')).toBeNull();
});
