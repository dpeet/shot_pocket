// Jest stand-in for `@expo/ui/swift-ui` and `@expo/ui/swift-ui/modifiers` (S6: the real components render under jest-expo
// but their handlers are unreachable, and `Text` content is a native prop that getByText cannot see).
// Lives outside `__tests__` because jest-expo runs every file under `__tests__` as a suite.
//
// In a test file:
//   jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../__fixtures__/swiftUiMock').swiftUi);
//   jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../__fixtures__/swiftUiMock').modifiers);
//
// What the tests can rely on:
// - an `accessibilityIdentifier(x)` modifier becomes `testID={x}`, `accessibilityLabel(x)` becomes the label, and
//   `onTapGesture(fn)` makes the element a Pressable, so `fireEvent.press(getByTestId('row-A1'))` taps the row;
// - `strikethrough({ isActive: true })` becomes `textDecorationLine: 'line-through'` on the Text;
// - `Button` is a Pressable with `accessibilityLabel={label}` and `getByText(label)` working;
// - `SwipeActions` renders its content plus the action groups under `testID="swipe-<content identifier>"`, each group
//   under `swipe-leading` / `swipe-trailing`; use `pressSwipeAction('row-A2', 'Later')`;
// - `List.ForEach` is `foreach-active` when it has `onMove`, else `foreach-waiting`, and keeps `onMove` on its props:
//   `fireEvent(getByTestId('foreach-active'), 'move', [2], 0)`;
// - `onAppear` / `onDisappear` / `onLongPressGesture` handlers are reachable as events `mockAppear` / `mockDisappear` /
//   `mockLongPress`, and the `scrollPosition` options' `onChange` as `mockScrollChange` on the List
//   (`fireEvent(getByTestId('waiting-header'), 'mockDisappear')`), the `useNativeState` object is `props.mockScrollState` on the
//   List (read `.get()`), and every element exposes its modifiers as `props.mockModifiers`;
// - a modifier is the plain object `{ $type, args }`, e.g. `{ $type: 'moveDisabled', args: [true] }`.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { Children, isValidElement, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';

export type MockModifier = { $type: string; args: unknown[] };
type Handler = (...args: unknown[]) => void;

function modifier(name: string) {
  return (...args: unknown[]): MockModifier => ({ $type: name, args });
}

// Every modifier the checklist components use. A name that is missing fails with "is not a function", which is the cue to add it.
const MODIFIER_NAMES = [
  'accessibilityIdentifier',
  'accessibilityLabel',
  'accessibilityHint',
  'accessibilityHidden',
  'accessibilityElement',
  'accessibilityAddTraits',
  'background',
  'bold',
  'border',
  'clipShape',
  'contentShape',
  'cornerRadius',
  'deleteDisabled',
  'environment',
  'font',
  'foregroundStyle',
  'frame',
  'id',
  'layoutPriority',
  'lineLimit',
  'listRowBackground',
  'listRowInsets',
  'listRowSeparator',
  'listRowSeparatorTint',
  'listSectionSpacing',
  'listStyle',
  'moveDisabled',
  'offset',
  'onAppear',
  'onDisappear',
  'onLongPressGesture',
  'onTapGesture',
  'opacity',
  'padding',
  'scrollContentBackground',
  'scrollPosition',
  'scrollTargetLayout',
  'strikethrough',
  'tint',
  'truncationMode',
] as const;

const shape = (name: string) => () => ({ shape: name });

export const modifiers: Record<(typeof MODIFIER_NAMES)[number], (...args: unknown[]) => MockModifier> & {
  shapes: Record<'rectangle' | 'circle' | 'capsule', () => { shape: string }>;
} = {
  ...(Object.fromEntries(MODIFIER_NAMES.map((name) => [name, modifier(name)])) as Record<(typeof MODIFIER_NAMES)[number], (...args: unknown[]) => MockModifier>),
  shapes: { rectangle: shape('rectangle'), circle: shape('circle'), capsule: shape('capsule') },
};

function find(list: readonly MockModifier[] | undefined, name: string): MockModifier | undefined {
  return list?.find((m) => m.$type === name);
}

type NativeProps = {
  testID?: string;
  accessibilityLabel?: string;
  onPress?: Handler;
  onMockAppear?: Handler;
  onMockDisappear?: Handler;
  onMockLongPress?: Handler;
  onMockScrollChange?: Handler;
  mockScrollState?: { get(): unknown };
  mockModifiers?: MockModifier[];
  style?: StyleProp<TextStyle & ViewStyle>;
};

/** Turns a modifier list into the RN props the mocked element renders with. */
function nativeProps(list: readonly MockModifier[] | undefined): NativeProps {
  const props: NativeProps = {};
  if (list) props.mockModifiers = [...list];
  const id = find(list, 'accessibilityIdentifier');
  if (id) props.testID = String(id.args[0]);
  const label = find(list, 'accessibilityLabel');
  if (label) props.accessibilityLabel = String(label.args[0]);
  const tap = find(list, 'onTapGesture');
  if (tap) props.onPress = tap.args[0] as Handler;
  const appear = find(list, 'onAppear');
  if (appear) props.onMockAppear = appear.args[0] as Handler;
  const disappear = find(list, 'onDisappear');
  if (disappear) props.onMockDisappear = disappear.args[0] as Handler;
  const longPress = find(list, 'onLongPressGesture');
  if (longPress) props.onMockLongPress = longPress.args[0] as Handler;
  const scroll = find(list, 'scrollPosition');
  const onChange = (scroll?.args[1] as { onChange?: Handler } | undefined)?.onChange;
  if (onChange) props.onMockScrollChange = onChange;
  if (scroll) props.mockScrollState = scroll.args[0] as { get(): unknown };
  const strike = find(list, 'strikethrough');
  if ((strike?.args[0] as { isActive?: boolean } | undefined)?.isActive) {
    props.style = { textDecorationLine: 'line-through' };
  }
  return props;
}

type CommonProps = { modifiers?: MockModifier[]; children?: ReactNode };

function Box({ modifiers: list, children, extra }: CommonProps & { extra?: NativeProps }) {
  const { onPress, ...props } = { ...nativeProps(list), ...extra };
  return onPress ? (
    <Pressable {...props} onPress={onPress as never}>
      {children}
    </Pressable>
  ) : (
    <View {...props}>{children}</View>
  );
}

const Stack = (props: CommonProps) => <Box {...props} />;

function Text({ modifiers: list, children }: CommonProps) {
  const { onPress, style, ...props } = nativeProps(list);
  return (
    <RNText {...props} style={style} onPress={onPress as never}>
      {children}
    </RNText>
  );
}

function Image({ systemName, modifiers: list }: CommonProps & { systemName?: string }) {
  return <Text modifiers={list}>{`sf:${systemName ?? 'asset'}`}</Text>;
}

function Button({
  label,
  role,
  onPress,
  systemImage,
  modifiers: list,
  children,
}: CommonProps & { label?: string; role?: string; onPress?: () => void; systemImage?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={nativeProps(list).testID ?? (label ? `swipe-button-${label}` : undefined)}
      onPress={onPress}
      // Exposed so tests can assert the destructive role and the symbol without a native tree.
      {...({ mockRole: role, mockSystemImage: systemImage } as object)}
    >
      {label ? <RNText>{label}</RNText> : children}
    </Pressable>
  );
}

function SwipeActionsRoot({ children, modifiers: list }: CommonProps) {
  const content = Children.toArray(children).find(
    (child): child is ReactElement<CommonProps> => isValidElement(child) && child.type !== SwipeActionsGroup,
  );
  const rowId = nativeProps(content?.props.modifiers).testID;
  return (
    <Box modifiers={list} extra={{ testID: rowId ? `swipe-${rowId}` : undefined }}>
      {children}
    </Box>
  );
}

function SwipeActionsGroup({
  edge = 'trailing',
  allowsFullSwipe = true,
  children,
}: {
  edge?: 'leading' | 'trailing';
  allowsFullSwipe?: boolean;
  children: ReactNode;
}) {
  return (
    <View testID={`swipe-${edge}`} {...({ allowsFullSwipe } as object)}>
      {children}
    </View>
  );
}
const SwipeActions = Object.assign(SwipeActionsRoot, { Actions: SwipeActionsGroup });

function ListForEach({ children, onMove, onDelete }: CommonProps & { onMove?: Handler; onDelete?: Handler }) {
  return (
    <View testID={onMove ? 'foreach-active' : 'foreach-waiting'} {...({ onMove, onDelete } as object)}>
      {children}
    </View>
  );
}
function List({ children, modifiers: list }: CommonProps) {
  return (
    <Box modifiers={list} extra={{ testID: 'native-list' }}>
      {children}
    </Box>
  );
}
const ListWithForEach = Object.assign(List, { ForEach: ListForEach });

function Section({ header, children, modifiers: list }: CommonProps & { header?: ReactNode }) {
  return (
    <Box modifiers={list}>
      {header}
      {children}
    </Box>
  );
}

function Host({ children }: CommonProps & { style?: unknown; colorScheme?: string }) {
  return <View testID="native-host">{children}</View>;
}

/** The observable `useNativeState` stand-in: a plain holder whose value tests can read after a pill jump. */
export function useNativeState<T>(initial: T) {
  const [state] = useState(() => {
    let value = initial;
    return {
      get: () => value,
      set: (next: T) => {
        value = next;
      },
      get value() {
        return value;
      },
      set value(next: T) {
        value = next;
      },
      onChange: null,
    };
  });
  return state;
}

const Shape = (props: CommonProps) => <Box {...props} />;

export const swiftUi = {
  Host,
  List: ListWithForEach,
  Section,
  SwipeActions,
  Button,
  Text,
  Image,
  HStack: Stack,
  VStack: Stack,
  ZStack: Stack,
  Spacer: Shape,
  Circle: Shape,
  Rectangle: Shape,
  RoundedRectangle: Shape,
  Capsule: Shape,
  Ellipse: Shape,
  useNativeState,
};

/** Presses the swipe button labelled `label` that belongs to the row with test id `rowTestID` (e.g. `row-A2`, "Later"). */
export async function pressSwipeAction(rowTestID: string, label: string): Promise<void> {
  const swipe = screen.getByTestId(`swipe-${rowTestID}`);
  await fireEvent.press(within(swipe).getByLabelText(label));
}
