// The focused list as a React Native list (todo docs/todo/custom-checklist-list.md): react-native-reorderable-list for the active
// rows (long-press drag) and, in its footer, the Waiting header and Waiting rows, which can therefore never be dragged into.
// Rows are CustomItemRow. Same props and handle as the native ChecklistList, so the Checklist screen picks one by the Event-screen toggle.
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type ReactElement, type Ref } from 'react';
import { StyleSheet, Text, View, type FlatList, type LayoutChangeEvent } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedReaction, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import ReorderableList, { useReorderableDrag, type ReorderableListReorderEvent } from 'react-native-reorderable-list';
import { scheduleOnRN } from 'react-native-worklets';
import type { ItemView, ListView } from '../../domain/eventDoc';
import { mediumHaptic } from '../../ui/haptics';
import { useTheme } from '../../ui/theme';
import { useReduceMotion } from '../../ui/usePresence';
import { mapReorder, visibleActive, waitingHeaderVisible, waitingScrollTarget, type Move } from './checklistActions';
import type { ChecklistListHandle } from './ChecklistList';
import { CustomItemRow } from './CustomItemRow';
import type { ItemRowHandlers } from './ItemRow';
import { createOpenRowController } from './openRowController';

// The list pan wakes a little after the row's long press (400 ms), so a swipe's horizontal movement in the first moments is the
// swipeable's alone.
export const LIST_PAN_AFTER_MS = 450;
// Until the header reports its real height (canvas: 18 + 16 + 8 padding and text).
const WAITING_HEADER_HEIGHT = 44;

function ActiveRow(props: { item: ItemView; handlers: ItemRowHandlers; controller: ReturnType<typeof createOpenRowController> }): ReactElement {
  // Throws outside a list cell, which is why Waiting rows (in the footer) use CustomItemRow without it.
  const drag = useReorderableDrag();
  return <CustomItemRow item={props.item} section="active" handlers={props.handlers} controller={props.controller} onLongPress={drag} />;
}

export function CustomChecklistList(props: {
  list: ListView;
  hideDone: boolean;
  handlers: ItemRowHandlers & { onMove(move: Move): void };
  onWaitingHeaderVisible?(visible: boolean): void;
  ref?: Ref<ChecklistListHandle>;
}): ReactElement {
  const { list, hideDone, handlers, onWaitingHeaderVisible, ref } = props;
  const { t } = useTheme();
  const reduceMotion = useReduceMotion();
  const listRef = useRef<FlatList<ItemView>>(null);
  const controller = useMemo(() => createOpenRowController(), []);
  const visible = visibleActive(list, hideDone);
  const waitingCount = list.waiting.length;

  // Layout of the list, as plain numbers for the pill's jump and as shared values for the UI-thread visibility check below.
  const layout = useRef({ content: 0, footer: 0, viewport: 0 });
  const scrollY = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const footerHeight = useSharedValue(0);
  const headerHeight = useSharedValue(WAITING_HEADER_HEIGHT);

  // Hide done changes which rows exist, so an open drawer goes (a list switch remounts this component, which does the same).
  useEffect(() => controller.closeAll(), [hideDone, controller]);

  // The footer's own layout y is relative to its wrapper cell and reads 0, so the Waiting header sits at `content - footer`.
  useEffect(() => {
    if (waitingCount === 0) {
      layout.current.footer = 0;
      footerHeight.set(0);
    }
  }, [waitingCount, footerHeight]);

  const reportVisible = useRef(onWaitingHeaderVisible);
  useEffect(() => {
    reportVisible.current = onWaitingHeaderVisible;
  });
  const notifyVisible = useCallback((isVisible: boolean) => reportVisible.current?.(isVisible), []);
  // Evaluated on the UI thread on every scroll or layout change; crosses to JS only when the answer flips, so scrolling does not
  // re-render the screen every frame.
  useAnimatedReaction(
    () =>
      footerHeight.get() > 0 &&
      waitingHeaderVisible(scrollY.get(), viewportHeight.get(), contentHeight.get() - footerHeight.get(), headerHeight.get()),
    (isVisible, wasVisible) => {
      if (isVisible !== wasVisible) scheduleOnRN(notifyVisible, isVisible);
    },
  );
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });

  useImperativeHandle(
    ref,
    () => ({
      jumpToWaiting: () => {
        controller.closeAll(); // an open drawer would otherwise stay open under the jump
        const { content, footer, viewport } = layout.current;
        listRef.current?.scrollToOffset({ offset: waitingScrollTarget(content, footer, viewport), animated: !reduceMotion });
      },
    }),
    [reduceMotion, controller],
  );

  const closeOpenRow = useCallback(() => controller.closeAll(), [controller]);
  const onDragStartJs = useCallback(() => {
    controller.closeAll();
    mediumHaptic();
  }, [controller]);
  const onDragStart = useCallback((): void => {
    'worklet';
    scheduleOnRN(onDragStartJs);
  }, [onDragStartJs]);

  // Vertical-only list pan (tuning round 2, todo 0.4). The offsets look like the tuning but are inert: with activateAfterLongPress set,
  // RNGH's RNPanHandler.m fails the pan at more than 10 pt of drift before failOffset/activeOffset are tested, and RN's Pressability cancels
  // the long press at 10 pt too (DEFAULT_LONG_PRESS_DEACTIVATION_DISTANCE). The real limit is that shared 10 pt rule. Kept because the
  // simulator run that verified drag behaviour used exactly this config and behaviour is identical.
  const listPan = useMemo(() => Gesture.Pan().activateAfterLongPress(LIST_PAN_AFTER_MS).activeOffsetY([-10, 10]).failOffsetX([-20, 20]), []);

  if (visible.length === 0 && waitingCount === 0) {
    return (
      <View testID="list-empty" style={styles.empty}>
        <Text style={[styles.emptyText, { color: t.textMuted }]}>
          {list.total === 0 ? 'No shots yet. Tap Add shot.' : 'All done. Turn off Hide done shots on the Event screen (gear) to see them.'}
        </Text>
      </View>
    );
  }

  const onReorder = ({ from, to }: ReorderableListReorderEvent): void => {
    const move = mapReorder(list, visible.map((item) => item.id), from, to);
    if (move !== null) handlers.onMove(move);
  };
  const onListLayout = (event: LayoutChangeEvent): void => {
    layout.current.viewport = event.nativeEvent.layout.height;
    viewportHeight.set(event.nativeEvent.layout.height);
  };
  const onContentSizeChange = (_width: number, height: number): void => {
    layout.current.content = height;
    contentHeight.set(height);
  };
  const onFooterLayout = (event: LayoutChangeEvent): void => {
    layout.current.footer = event.nativeEvent.layout.height;
    footerHeight.set(event.nativeEvent.layout.height);
  };

  return (
    <View testID="custom-list" style={styles.list}>
      <ReorderableList
        ref={listRef}
        data={visible}
        keyExtractor={(item: ItemView) => item.id}
        renderItem={({ item }: { item: ItemView }) => <ActiveRow item={item} handlers={handlers} controller={controller} />}
        onReorder={onReorder}
        onDragStart={onDragStart}
        onScroll={onScroll}
        onScrollBeginDrag={closeOpenRow}
        onLayout={onListLayout}
        onContentSizeChange={onContentSizeChange}
        panGesture={listPan}
        ListFooterComponent={
          waitingCount > 0 ? (
            <View testID="waiting-footer" onLayout={onFooterLayout}>
              <View
                testID="waiting-header"
                accessibilityRole="header"
                onLayout={(event) => headerHeight.set(event.nativeEvent.layout.height)}
                style={[styles.waitingHeader, { borderBottomColor: t.hairline }]}>
                <SymbolView name="clock" tintColor={t.later} size={16} />
                <Text style={[styles.waitingText, { color: t.later }]}>{`WAITING · ${waitingCount}`}</Text>
              </View>
              {list.waiting.map((item) => (
                <CustomItemRow key={item.id} item={item} section="waiting" handlers={handlers} controller={controller} />
              ))}
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  waitingHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 8, borderBottomWidth: 1 },
  waitingText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6 },
  empty: { flex: 1, alignItems: 'center', paddingTop: 48, paddingHorizontal: 32 },
  emptyText: { fontSize: 15, textAlign: 'center' },
});
