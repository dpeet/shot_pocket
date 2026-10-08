// Jest stand-in for `react-native-reorderable-list` (the real list needs the Reanimated and gesture runtimes). Lives outside `__tests__`
// because jest-expo runs every file under `__tests__` as a suite.
//
//   jest.mock('react-native-reorderable-list', () => jest.requireActual('../__fixtures__/reorderableMock'));
//
// What the tests can rely on:
// - the list renders every `data` item through `renderItem` (so `useReorderableDrag` works in a cell), then `ListFooterComponent`;
// - its props are reachable as events on `testID="reorderable-list"`: `fireEvent(list, 'reorder', { from, to })`, `'dragStart'`,
//   `'scrollBeginDrag'`, `'layout'` (viewport) and `'contentSizeChange'` (`fireEvent(list, 'contentSizeChange', 400, 2000)`);
// - `scrollToOffset` is the shared spy `listScrollToOffset`, `useReorderableDrag()` returns `dragSpy`; call `resetReorderableMock()` between tests.
import { Fragment, useImperativeHandle, type ReactElement, type ReactNode, type Ref } from 'react';
import { View } from 'react-native';

export const listScrollToOffset = jest.fn();
export const dragSpy = jest.fn();

export function resetReorderableMock(): void {
  listScrollToOffset.mockClear();
  dragSpy.mockClear();
}

type MockListProps = {
  data: unknown[];
  keyExtractor(item: never, index: number): string;
  renderItem(info: { item: never; index: number }): ReactElement | null;
  ListFooterComponent?: ReactNode;
  ref?: Ref<unknown>;
  [prop: string]: unknown;
};

const EVENT_PROPS = ['onReorder', 'onDragStart', 'onScrollBeginDrag', 'onLayout', 'onContentSizeChange'] as const;

export default function ReorderableList(props: MockListProps): ReactElement {
  const { data, keyExtractor, renderItem, ListFooterComponent, ref } = props;
  useImperativeHandle(ref, () => ({ scrollToOffset: listScrollToOffset }), []);
  const events = Object.fromEntries(EVENT_PROPS.map((name) => [name, props[name]]));
  return (
    <View testID="reorderable-list" {...(events as object)}>
      {data.map((item, index) => (
        <Fragment key={keyExtractor(item as never, index)}>{renderItem({ item: item as never, index })}</Fragment>
      ))}
      {ListFooterComponent}
    </View>
  );
}

export const useReorderableDrag = (): (() => void) => dragSpy;
