// Jest stand-in for `react-native-sortables` (the real grid needs the Reanimated and gesture runtimes). Registered globally in jest.setup.js,
// because app/(tabs)/poses.tsx imports the library through SortablePoseGrid. Lives outside `__tests__` because jest-expo runs every file there as a suite.
//
// What the tests can rely on:
// - `Sortable.Grid` renders every `data` item through `renderItem({ item, index })` inside a View with `testID="sortable-pose-grid-inner"`;
//   its callbacks are events on that View: `fireEvent(grid, 'activeItemDropped', { indexToKey })`, `'dragStart'`, `'dragEnd'` (also with `{ indexToKey }`; the screen applies the order released at dragEnd, not the one the drop event carries);
// - `Sortable.Touchable` is a View carrying every prop it was given (testID, accessibility props, `onTap`, `onTouchesDown`), so a test fires
//   `touchesDown`, moves `Date.now`, then fires `tap` to model a held touch; `press` fires touchesDown then tap at once (a quick tap).
import { Fragment, useEffect, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';

type GridProps = {
  data: unknown[];
  keyExtractor(item: never): string;
  renderItem(info: { item: never; index: number }): ReactElement | null;
  onActiveItemDropped?: unknown;
  onDragStart?: unknown;
  onDragEnd?: unknown;
};

/** How many times a Grid has mounted; a test reads it to see whether the screen remounted the grid (its `key` changed). */
export const gridMounts = { count: 0 };

function Grid(props: GridProps): ReactElement {
  const { data, keyExtractor, renderItem, onActiveItemDropped, onDragStart, onDragEnd } = props;
  useEffect(() => {
    gridMounts.count += 1;
  }, []);
  return (
    <View testID="sortable-pose-grid-inner" {...({ onActiveItemDropped, onDragStart, onDragEnd } as object)}>
      {data.map((item, index) => (
        <Fragment key={keyExtractor(item as never)}>{renderItem({ item: item as never, index })}</Fragment>
      ))}
    </View>
  );
}

type TouchableProps = { children?: ReactNode; onTap?: () => void; onTouchesDown?: () => void; [prop: string]: unknown };

function Touchable({ children, onTap, onTouchesDown, ...viewProps }: TouchableProps): ReactElement {
  const press = () => {
    onTouchesDown?.();
    onTap?.();
  };
  return (
    <View {...viewProps} {...({ onTap, onTouchesDown, onPress: press } as object)}>
      {children}
    </View>
  );
}

/** The real hook returns the item's shared values; the lift progress is a plain `{ value }` at rest. */
export const useItemContext = () => ({ activationAnimationProgress: { value: 0 } });

const Sortable = { Grid, Touchable };

export default Sortable;
