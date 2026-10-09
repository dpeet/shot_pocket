// Jest stand-in for `react-native-gesture-handler/ReanimatedSwipeable`. Lives outside `__tests__` because jest-expo runs every file there as a suite.
//
//   jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => jest.requireActual('../__fixtures__/swipeableMock'));
//
// What the tests can rely on:
// - both drawers always render (under `swipe-leading` / `swipe-trailing`), because a closed drawer is hidden from the accessibility tree
//   and the tests press its buttons by test id;
// - the swipeable is a View with `testID="swipe-<child testID>"` (e.g. `swipe-row-A2`) carrying its callbacks as events:
//   `fireEvent(swipe, 'swipeableOpen', 'left')`, `'swipeableWillOpen'`, `'swipeableWillClose'`, `'swipeableOpenStartDrag'`, `'swipeableCloseStartDrag'`;
// - `swipeMethods('row-A2')` returns that row's `close` / `openLeft` / `openRight` spies;
// - `leadingTranslation.value` is what the drawers' translation shared value reads, to simulate the release point of a swipe;
// - like the real library (ReanimatedSwipeable.tsx), `swipeableOpenStartDrag` reaches the row only while it is closed and
//   `swipeableCloseStartDrag` only while it is open (open = last `swipeableOpen` without a later `swipeableClose`); firing one
//   on the wrong state throws, so a test cannot rely on an event the device never delivers;
// - `swipeableCallbacks('row-A2')` returns the event callbacks the row passed on its latest render, so a test can assert their identity is
//   stable (a changed identity makes the real library rebuild its pan gesture, which kills a swipe in progress);
// - call `resetSwipeableMock()` between tests.
import { Children, isValidElement, useImperativeHandle, type ReactElement, type ReactNode, type Ref } from 'react';
import { View } from 'react-native';

export enum SwipeDirection {
  LEFT = 'left',
  RIGHT = 'right',
}

type Methods = { close: jest.Mock; openLeft: jest.Mock; openRight: jest.Mock; reset: jest.Mock };
const methodsByRow = new Map<string, Methods>();
const openRows = new Set<string>();
const callbacksByRow = new Map<string, Record<string, unknown>>();

/** The drawers' translation shared value is a stable object, because the row hands it up through an effect. */
export const leadingTranslation = { value: 0, get: () => leadingTranslation.value, set: (next: number) => void (leadingTranslation.value = next) };
const trailingTranslation = { value: 0, get: () => 0, set: () => {} };
const progress = { value: 0, get: () => 0, set: () => {} };

export function swipeMethods(rowTestID: string): Methods {
  const methods = methodsByRow.get(rowTestID);
  if (methods === undefined) throw new Error(`no swipeable rendered for ${rowTestID}`);
  return methods;
}

export function swipeableCallbacks(rowTestID: string): Record<string, unknown> {
  const callbacks = callbacksByRow.get(rowTestID);
  if (callbacks === undefined) throw new Error(`no swipeable rendered for ${rowTestID}`);
  return callbacks;
}

export function resetSwipeableMock(): void {
  methodsByRow.clear();
  openRows.clear();
  callbacksByRow.clear();
  leadingTranslation.value = 0;
}

type MockProps = {
  children: ReactNode;
  ref?: Ref<unknown>;
  renderLeftActions?(progress: unknown, translation: unknown, methods: unknown): ReactNode;
  renderRightActions?(progress: unknown, translation: unknown, methods: unknown): ReactNode;
  [prop: string]: unknown;
};

const EVENT_PROPS = ['onSwipeableOpen', 'onSwipeableClose', 'onSwipeableWillOpen', 'onSwipeableWillClose', 'onSwipeableOpenStartDrag', 'onSwipeableCloseStartDrag'] as const;

export default function ReanimatedSwipeable(props: MockProps): ReactElement {
  const { children, ref } = props;
  const child = Children.toArray(children).find((c): c is ReactElement<{ testID?: string }> => isValidElement(c));
  const rowTestID = child?.props.testID ?? 'row';
  if (!methodsByRow.has(rowTestID)) {
    methodsByRow.set(rowTestID, { close: jest.fn(), openLeft: jest.fn(), openRight: jest.fn(), reset: jest.fn() });
  }
  const methods = methodsByRow.get(rowTestID) as Methods;
  useImperativeHandle(ref, () => methods, [methods]);
  callbacksByRow.set(rowTestID, Object.fromEntries(EVENT_PROPS.map((name) => [name, props[name]])));
  const events = Object.fromEntries(
    EVENT_PROPS.map((name) => [
      name,
      (...args: unknown[]) => {
        const isOpen = openRows.has(rowTestID);
        if (name === 'onSwipeableOpenStartDrag' && isOpen) throw new Error(`${rowTestID}: the library fires open-start-drag only on a closed row`);
        if (name === 'onSwipeableCloseStartDrag' && !isOpen) throw new Error(`${rowTestID}: the library fires close-start-drag only on an open row`);
        if (name === 'onSwipeableOpen') openRows.add(rowTestID);
        if (name === 'onSwipeableClose') openRows.delete(rowTestID);
        (props[name] as ((...a: unknown[]) => void) | undefined)?.(...args);
      },
    ]),
  );
  return (
    <View testID={`swipe-${rowTestID}`} {...(events as object)}>
      <View testID="swipe-leading">{props.renderLeftActions?.(progress, leadingTranslation, methods)}</View>
      <View testID="swipe-trailing">{props.renderRightActions?.(progress, trailingTranslation, methods)}</View>
      {children}
    </View>
  );
}
