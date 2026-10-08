import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { EXIT_MS, TOAST_MS, UndoToast, useUndoToast, type ToastSpec } from '../UndoToast';

// Each spec gets a `show-<index>` button, because the hook can only be driven from inside a component.
function Host({ specs }: { specs: ToastSpec[] }) {
  const { toast, show, clear } = useUndoToast();
  return (
    <>
      {specs.map((spec, index) => (
        <Pressable key={index} testID={`show-${index}`} onPress={() => show(spec)} />
      ))}
      <Text testID="probe">{toast === null ? 'none' : `${toast.key}:${toast.text}`}</Text>
      <UndoToast toast={toast} onDismiss={clear} bottom={100} />
    </>
  );
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const probe = () => screen.getByTestId('probe').props.children;

test('auto-dismisses at 5000 ms', async () => {
  await render(<Host specs={[{ text: 'C5 done' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  expect(screen.getByTestId('toast')).toBeTruthy();
  await act(async () => jest.advanceTimersByTime(TOAST_MS - 1));
  expect(screen.queryByTestId('toast')).not.toBeNull();
  await act(async () => jest.advanceTimersByTime(1));
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50)); // exit fade, then unmount
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a second show replaces the first and restarts the timer', async () => {
  await render(<Host specs={[{ text: 'first' }, { text: 'second' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  await act(async () => jest.advanceTimersByTime(3000));
  await fireEvent.press(screen.getByTestId('show-1'));
  expect(probe()).toMatch(/second$/);
  await act(async () => jest.advanceTimersByTime(3000)); // 6 s after the first, 3 s after the second
  expect(screen.queryByTestId('toast')).not.toBeNull();
  await act(async () => jest.advanceTimersByTime(2000)); // timer fires; exit starts on the next render
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50));
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('Undo calls onUndo once and dismisses', async () => {
  const onUndo = jest.fn();
  await render(<Host specs={[{ text: 'Deleted C8', onUndo }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  await fireEvent.press(screen.getByTestId('toast-undo'));
  expect(onUndo).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50));
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('no Undo button without onUndo', async () => {
  await render(<Host specs={[{ text: 'Tags saved' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  expect(screen.getByTestId('toast')).toBeTruthy();
  expect(screen.queryByTestId('toast-undo')).toBeNull();
});

test('unmount clears the pending timer', async () => {
  const view = await render(<Host specs={[{ text: 'x' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
  await view.unmount();
  expect(clearSpy).toHaveBeenCalled();
  clearSpy.mockRestore();
});

test('toast stays mounted through its exit and unmounts afterwards', async () => {
  await render(<Host specs={[{ text: 'C5 done' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  await act(async () => jest.advanceTimersByTime(TOAST_MS)); // hook clears the toast; exit starts
  expect(screen.queryByTestId('toast')).not.toBeNull();
  expect(within(screen.getByTestId('toast')).getByText('C5 done')).toBeTruthy(); // last text kept
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50));
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('showing again during the exit keeps the toast mounted', async () => {
  await render(<Host specs={[{ text: 'first' }, { text: 'second' }]} />);
  await fireEvent.press(screen.getByTestId('show-0'));
  await act(async () => jest.advanceTimersByTime(TOAST_MS));
  await fireEvent.press(screen.getByTestId('show-1'));
  await act(async () => jest.advanceTimersByTime(EXIT_MS + 50));
  expect(within(screen.getByTestId('toast')).getByText('second')).toBeTruthy();
});
