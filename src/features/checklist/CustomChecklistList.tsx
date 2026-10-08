// SPIKE (docs/todo/custom-checklist-list.md Phase 0): a React Native checklist list on gesture-handler + reorderable-list, rendered only when
// the Event-screen toggle says Custom. It exists to settle whether a long-press drag and a swipe can share one row; plain coloured drawers, no final look.
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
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
// Experiment switches (temporary).
const USE_OBSERVER = true;

/** Mounts content only for the accessibility tree while the drawer is actually pulled out, so a closed drawer's labels are not reachable. */
function Drawer(props: { translation: SharedValue<number>; side: 'leading' | 'trailing'; children: ReactNode; style: object }): ReactElement {
  const { translation, side } = props;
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

// Temporary trace for the observer experiment.
let traceSink: ((text: string) => void) | null = null;

function ObserverWrap(props: { gesture: ReturnType<typeof Gesture.Pan> | null; children: ReactElement }): ReactElement {
  return props.gesture === null ? props.children : <GestureDetector gesture={props.gesture}>{props.children}</GestureDetector>;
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

  // The release callback and the observer pan must keep one identity for the life of the row: the observer is a relation prop of the swipeable,
  // so a new one rebuilds the swipeable's pan and kills a swipe in progress. The latest props reach it through this ref.
  const latest = useRef({ handlers, item, section, width, swipe });
  useEffect(() => {
    latest.current = { handlers, item, section, width, swipe };
  });
  // Executes a full leading swipe from the finger's translation at release (the swipeable's own callbacks carry only a direction).
  const onRelease = useCallback((translationX: number) => {
    const current = latest.current;
    traceSink?.(`rel ${Math.round(translationX)}`);
    if (swipeOutcome(translationX, current.width) !== 'full') return;
    if (current.section === 'waiting') current.handlers.onRestore(current.item);
    else current.handlers.onLater(current.item);
    current.swipe?.close();
  }, []);
  // The swipeable offers only a direction when it opens, not where the finger let go, so a second pan watches the same touch.
  const releaseObserver = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        // eslint-disable-next-line react-hooks/refs -- `onRelease` reads the ref when it runs on release, never during render.
        .onEnd((event) => {
          if (!drawerOpen.get()) scheduleOnRN(onRelease, event.translationX);
        }),
    [onRelease, drawerOpen],
  );

  return (
    <View style={[styles.row, { borderBottomColor: t.hairline }]}>
      <ObserverWrap gesture={USE_OBSERVER ? releaseObserver : null}>
        <View>
          <ReanimatedSwipeable
            ref={setSwipe}
            overshootLeft
            overshootRight={false}
            friction={1}
            onSwipeableOpenStartDrag={onDragStart}
            onSwipeableCloseStartDrag={onDragStart}
            onSwipeableOpen={onOpen}
            onSwipeableClose={onClose}
            simultaneousWithExternalGesture={USE_OBSERVER ? releaseObserver : undefined}
            renderLeftActions={(_progress, translation) => (
              <Drawer translation={translation} side="leading" style={[styles.leadingDrawer, { backgroundColor: t.later }]}>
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
      </ObserverWrap>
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
  const [trace, setTrace] = useState('');
  useEffect(() => {
    traceSink = setTrace;
    return () => {
      traceSink = null;
    };
  }, []);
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
      <Text testID="spike-executions" style={[styles.spikeCount, { color: t.textMuted }]}>{`exec:${executions} ${trace}`}</Text>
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
