// SPIKE (docs/todo/custom-checklist-list.md Phase 0): a React Native checklist list on gesture-handler + reorderable-list, rendered only when
// the Event-screen toggle says Custom. It exists to settle whether a long-press drag and a swipe can share one row; plain coloured drawers, no final look.
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import ReanimatedSwipeable, { SwipeDirection, type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useAnimatedReaction, useSharedValue, type SharedValue } from 'react-native-reanimated';
import ReorderableList, { useReorderableDrag, type ReorderableListReorderEvent } from 'react-native-reorderable-list';
import { scheduleOnRN } from 'react-native-worklets';
import type { ItemView, ListView } from '../../domain/eventDoc';
import { ROW_MIN_HEIGHT, useTheme } from '../../ui/theme';
import {
  LEADING_DRAWER_WIDTH,
  TRAILING_DRAWER_WIDTH,
  displayId,
  mapReorder,
  rowAccessibilityLabel,
  swipeOutcome,
  visibleActive,
  type Move,
} from './checklistActions';
import type { ChecklistListHandle } from './ChecklistList';
import type { ItemRowHandlers } from './ItemRow';

// Spike knobs (todo 0.5): the row's long press starts the drag, the list pan only wakes a little after it so a swipe's horizontal
// movement in the first moments is the swipeable's alone.
const LONG_PRESS_MS = 400;
const LIST_PAN_AFTER_MS = 450;
// iOS emits a press when a swipe ends, so a press this soon after a drag started is the swipe's, not a tap (learnX uses 500 ms after release).
const TAP_GUARD_MS = 800;
// Tuning round 1 (todo 0.4): at the default 10 pt, a 10 pt sideways wobble during the long press woke the swipeable's pan, which cancelled the
// press and let the list scroll instead of drag. A swipe needs this much horizontal travel before it starts.
const SWIPE_START_OFFSET = 24;

/** Mounts content only for the accessibility tree while the drawer is actually pulled out, so a closed drawer's labels are not reachable. */
function Drawer(props: {
  translation: SharedValue<number>;
  side: 'leading' | 'trailing';
  onTranslation?: (translation: SharedValue<number>) => void;
  children: ReactNode;
  style: object;
}): ReactElement {
  const { translation, side, onTranslation } = props;
  useEffect(() => onTranslation?.(translation), [translation, onTranslation]);
  const [shown, setShown] = useState(false);
  useAnimatedReaction(
    () => (side === 'leading' ? translation.get() > 1 : translation.get() < -1),
    (isShown, wasShown) => {
      if (isShown !== wasShown) scheduleOnRN(setShown, isShown);
    },
  );
  return (
    <View accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} style={props.style}>
      {props.children}
    </View>
  );
}

function SpikeRow(props: {
  item: ItemView;
  section: 'active' | 'waiting';
  handlers: ItemRowHandlers;
  onLongPress?: () => void;
}): ReactElement {
  const { item, section, handlers, onLongPress } = props;
  const { t } = useTheme();
  const { width } = useWindowDimensions();
  // State rather than a ref, because the release callback below is handed to a worklet scheduler and the React Compiler lint rejects a ref there.
  const [swipe, setSwipe] = useState<SwipeableMethods | null>(null);
  // 0 = closed, otherwise a drawer is open; a shared value so the release observer (a worklet) can read it.
  const drawerOpen = useSharedValue(false);
  // Stable on purpose: ReanimatedSwipeable rebuilds its pan gesture when a callback prop changes, which kills a swipe in progress.
  const onOpen = useCallback(() => drawerOpen.set(true), [drawerOpen]);
  const onClose = useCallback(() => drawerOpen.set(false), [drawerOpen]);
  const lastDragStart = useRef(0);
  const onDragStart = useCallback(() => {
    lastDragStart.current = Date.now();
  }, []);
  const done = item.status === 'done';
  const shortId = displayId(item);

  // Stable for the life of the row (see onDragStart); the latest props reach it through this ref.
  const latest = useRef({ handlers, item, section, width, swipe, translation: null as SharedValue<number> | null });
  const [leading, setLeading] = useState<SharedValue<number> | null>(null);
  useEffect(() => {
    latest.current = { handlers, item, section, width, swipe, translation: leading };
  });
  // The swipeable's open callbacks carry only a direction, not where the finger let go, so a leading swipe is judged here: onSwipeableWillOpen
  // fires at release, and the drawer's translation shared value still sits near the release point (the spring has just started).
  const onWillOpen = useCallback((direction: SwipeDirection) => {
    if (direction !== SwipeDirection.RIGHT) return;
    const current = latest.current;
    const released = current.translation?.get() ?? 0;
    if (swipeOutcome(released, current.width) !== 'full') return;
    if (current.section === 'waiting') current.handlers.onRestore(current.item);
    else current.handlers.onLater(current.item);
    current.swipe?.close();
  }, []);

  return (
    <View style={[styles.row, { borderBottomColor: t.hairline }]}>
      <View>
        <View>
          <ReanimatedSwipeable
            ref={setSwipe}
            overshootLeft
            overshootRight={false}
            friction={1}
            dragOffsetFromLeftEdge={SWIPE_START_OFFSET}
            dragOffsetFromRightEdge={SWIPE_START_OFFSET}
            onSwipeableOpenStartDrag={onDragStart}
            onSwipeableCloseStartDrag={onDragStart}
            onSwipeableOpen={onOpen}
            onSwipeableClose={onClose}
            onSwipeableWillOpen={onWillOpen}
            renderLeftActions={(_progress, translation) => (
              <Drawer translation={translation} side="leading" onTranslation={setLeading} style={[styles.leadingDrawer, { backgroundColor: t.later }]}>
                <Pressable
                  testID={`drawer-${section === 'waiting' ? 'restore' : 'later'}-${item.id}`}
                  accessibilityRole="button"
                  onPress={() => {
                    if (section === 'waiting') handlers.onRestore(item);
                    else handlers.onLater(item);
                    swipe?.close();
                  }}
                  style={styles.drawerButton}>
                  <Text style={styles.drawerLabelDark}>{section === 'waiting' ? 'Restore' : 'Later'}</Text>
                </Pressable>
              </Drawer>
            )}
            renderRightActions={(_progress, translation) => (
              <Drawer translation={translation} side="trailing" style={styles.trailingDrawer}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    handlers.onEdit(item);
                    swipe?.close();
                  }}
                  style={[styles.drawerColumn, { backgroundColor: t.line }]}>
                  <Text style={[styles.drawerLabel, { color: t.text }]}>Edit</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    handlers.onDelete(item);
                    swipe?.close();
                  }}
                  style={[styles.drawerColumn, { backgroundColor: t.danger }]}>
                  <Text style={styles.drawerLabelDark}>Delete</Text>
                </Pressable>
              </Drawer>
            )}>
            <Pressable
              testID={`row-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel={rowAccessibilityLabel(item, section)}
              delayLongPress={LONG_PRESS_MS}
              onPress={() => {
                if (Date.now() - lastDragStart.current < TAP_GUARD_MS) return;
                if (drawerOpen.get()) swipe?.close();
                else handlers.onTap(item);
              }}
              onLongPress={onLongPress}
              style={[styles.content, { backgroundColor: t.bg }]}>
              <View style={[styles.ring, { borderColor: done ? t.accent : item.status === 'later' ? t.later : t.ringIdle, backgroundColor: done ? t.accent : t.bg }]} />
              <Text style={[styles.label, { color: done ? t.textMuted : t.text }, done && styles.struck]} numberOfLines={2}>
                {shortId === null ? item.label : `${shortId}  ${item.label}`}
              </Text>
            </Pressable>
          </ReanimatedSwipeable>
        </View>
      </View>
    </View>
  );
}

function ActiveRow(props: { item: ItemView; handlers: ItemRowHandlers }): ReactElement {
  const drag = useReorderableDrag();
  return <SpikeRow item={props.item} section="active" handlers={props.handlers} onLongPress={drag} />;
}

export function CustomChecklistList(props: {
  list: ListView;
  hideDone: boolean;
  handlers: ItemRowHandlers & { onMove(move: Move): void };
  onWaitingHeaderVisible?(visible: boolean): void;
  ref?: Ref<ChecklistListHandle>;
}): ReactElement {
  const { list, hideDone, handlers, ref } = props;
  const { t } = useTheme();
  const listRef = useRef<FlatList<ItemView>>(null);
  const visible = visibleActive(list, hideDone);
  // Spike only: counts Later/Restore executions so the flow can prove a full swipe runs exactly once (setStatus is idempotent, so the
  // state alone cannot show a double run).
  const [executions, setExecutions] = useState(0);
  const counted = useMemo(
    () => ({
      ...handlers,
      onLater: (item: ItemView) => {
        setExecutions((n) => n + 1);
        handlers.onLater(item);
      },
      onRestore: (item: ItemView) => {
        setExecutions((n) => n + 1);
        handlers.onRestore(item);
      },
    }),
    [handlers],
  );

  useImperativeHandle(ref, () => ({ jumpToWaiting: () => listRef.current?.scrollToEnd({ animated: true }) }), []);

  const listPan = useMemo(() => Gesture.Pan().activateAfterLongPress(LIST_PAN_AFTER_MS), []);

  if (visible.length === 0 && list.waiting.length === 0) {
    return (
      <View testID="list-empty" style={styles.empty}>
        <Text style={[styles.emptyText, { color: t.textMuted }]}>
          {list.total === 0 ? 'No shots yet. Tap Add shot.' : 'All done. Turn off Hide done to see them.'}
        </Text>
      </View>
    );
  }

  const onReorder = ({ from, to }: ReorderableListReorderEvent): void => {
    const move = mapReorder(list, visible.map((item) => item.id), from, to);
    if (move !== null) handlers.onMove(move);
  };

  return (
    <View testID="custom-list" style={styles.list}>
      <Text testID="spike-executions" style={[styles.spikeCount, { color: t.textMuted }]}>{`exec:${executions}`}</Text>
      <ReorderableList
        ref={listRef}
        data={visible}
        keyExtractor={(item: ItemView) => item.id}
        renderItem={({ item }: { item: ItemView }) => <ActiveRow item={item} handlers={counted} />}
        onReorder={onReorder}
        panGesture={listPan}
        ListFooterComponent={
          list.waiting.length > 0 ? (
            <View>
              <View testID="waiting-header" style={styles.waitingHeader}>
                <Text style={[styles.waitingText, { color: t.later }]}>{`WAITING · ${list.waiting.length}`}</Text>
              </View>
              {list.waiting.map((item) => (
                <SpikeRow key={item.id} item={item} section="waiting" handlers={counted} />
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
  spikeCount: { fontSize: 11, paddingHorizontal: 20 },
  row: { borderBottomWidth: 1, backgroundColor: 'transparent' },
  content: { minHeight: ROW_MIN_HEIGHT, paddingVertical: 10, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: { width: 30, height: 30, borderRadius: 15, borderWidth: 2 },
  label: { flex: 1, fontSize: 17, fontWeight: '600' },
  struck: { textDecorationLine: 'line-through' },
  leadingDrawer: { width: LEADING_DRAWER_WIDTH, justifyContent: 'center' },
  trailingDrawer: { width: TRAILING_DRAWER_WIDTH, flexDirection: 'row' },
  drawerButton: { flex: 1, justifyContent: 'center', paddingLeft: 20 },
  drawerColumn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  drawerLabel: { fontSize: 15, fontWeight: '700' },
  drawerLabelDark: { fontSize: 15, fontWeight: '700', color: '#0B1A2E' },
  waitingHeader: { paddingTop: 18, paddingHorizontal: 20, paddingBottom: 8 },
  waitingText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6 },
  empty: { flex: 1, alignItems: 'center', paddingTop: 48, paddingHorizontal: 32 },
  emptyText: { fontSize: 15, textAlign: 'center' },
});
