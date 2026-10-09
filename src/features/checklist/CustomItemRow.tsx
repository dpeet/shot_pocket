// One row of the custom checklist list (canvas v13 `Checklist.dc.html`): a ReanimatedSwipeable whose content slides over a
// Later/Restore drawer on the leading edge and an Edit + Delete drawer on the trailing edge. The separator belongs to the
// outer container, so it runs under the check icon and stays put while the content slides.
// Part of CustomChecklistList.tsx; the native-list twin is ItemRow.tsx.
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type AccessibilityActionEvent } from 'react-native';
import ReanimatedSwipeable, { SwipeDirection, type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useAnimatedReaction, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { ItemView } from '../../domain/eventDoc';
import { ROW_MIN_HEIGHT, useTheme, type Tokens } from '../../ui/theme';
import {
  LEADING_DRAWER_WIDTH,
  TRAILING_DRAWER_WIDTH,
  displayId,
  rowAccessibilityActions,
  rowAccessibilityLabel,
  swipeOutcome,
} from './checklistActions';
import type { ItemRowHandlers } from './ItemRow';
import type { OpenRowController } from './openRowController';

// iOS emits a press when a swipe ends, so a press this soon after a swipe started or ended is the swipe's, not a tap (learnX uses 500 ms
// after release). Both the drag start and the release (will-open / will-close) are stamped, because a swipe held longer than this would
// otherwise let its own end-of-swipe press through.
const TAP_GUARD_MS = 800;
// A swipe needs this much horizontal travel before it starts. At the default 10 pt a held finger that drifts sideways while the long press
// is arming woke the swipeable's pan, which cancelled the press and let the list scroll (todo 0.4, tuning round 1).
const SWIPE_START_OFFSET = 24;
export const LONG_PRESS_MS = 400;

const RING = 30;
const WHO = 22;
const SEPARATOR = 1;
// Canvas: min-height 64 with the 1 px separator inside it, which is also the native list's row height.
const CONTENT_MIN_HEIGHT = ROW_MIN_HEIGHT - SEPARATOR;
// The leading fill is painted this much wider than its 140 pt drawer so a full swipe (overshoot) never shows a gap behind the row.
const FILL_EXTENT = 1200;

// Waiting rows never drag, but without a long-press handler Pressability fires onPress when a held finger lifts, which would mark the
// row done after any hold. A handler that does nothing makes it swallow that press.
function holdDoesNothing(): void {}

function crossingHaptic(): void {
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {
    // No haptic engine (simulator, tests): the swipe still works.
  }
}

/**
 * A drawer. While it is pulled out (translation past 1 pt) its content is in the accessibility tree; closed, it is hidden, so
 * VoiceOver and Maestro only see Later/Edit/Delete on an open row. The leading drawer also ticks once when the swipe crosses
 * the full-swipe threshold, so the finger feels that letting go now executes Later.
 */
function Drawer(props: {
  translation: SharedValue<number>;
  side: 'leading' | 'trailing';
  rowWidth: number;
  style: object;
  children: ReactNode;
}): ReactElement {
  const { translation, side, rowWidth } = props;
  const [shown, setShown] = useState(false);
  useAnimatedReaction(
    () => (side === 'leading' ? translation.get() > 1 : translation.get() < -1),
    (isShown, wasShown) => {
      if (isShown !== wasShown) scheduleOnRN(setShown, isShown);
    },
  );
  useAnimatedReaction(
    () => side === 'leading' && swipeOutcome(translation.get(), rowWidth) === 'full',
    (isFull, wasFull) => {
      if (isFull && !wasFull) scheduleOnRN(crossingHaptic);
    },
  );
  return (
    <View accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} style={props.style}>
      {props.children}
    </View>
  );
}

// Not named `Symbol`: that would shadow the global the compiled module code calls (`Symbol.iterator`), and Release crashed with "undefined is not a function".
function Glyph(props: { name: string; color: string; size: number }): ReactElement {
  return <SymbolView name={props.name as never} tintColor={props.color} size={props.size} />;
}

function StatusMark({ item, t }: { item: ItemView; t: Tokens }): ReactElement {
  if (item.status === 'done') {
    return (
      <View style={[styles.mark, { backgroundColor: t.accent }]}>
        <Glyph name="checkmark" color={t.accentInk} size={15} />
      </View>
    );
  }
  const ring = item.status === 'later' ? t.later : t.ringIdle;
  return (
    <View style={[styles.mark, styles.ring, { borderColor: ring, backgroundColor: t.bg }]}>
      {item.status === 'later' ? <Glyph name="clock" color={t.later} size={15} /> : null}
    </View>
  );
}

/**
 * A10: this phone is a hollow ring with a muted letter; the other phone is a filled disc with a bright letter.
 * D23b: no disc at all while the checker is unnamed (the row's accessibility label already says which phone checked it).
 */
function WhoDisc({ item, t }: { item: ItemView; t: Tokens }): ReactElement | null {
  if (item.status === 'open' || item.statusInitial === null) return null;
  if (item.statusBySelf) {
    return (
      <View style={[styles.who, styles.whoRing, { borderColor: t.ringIdle, backgroundColor: t.bg }]}>
        <Text style={[styles.whoLetter, { color: t.textMuted }]}>{item.statusInitial}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.who, { backgroundColor: t.line }]}>
      <Text style={[styles.whoLetter, { color: t.text }]}>{item.statusInitial}</Text>
    </View>
  );
}

export function CustomItemRow(props: {
  item: ItemView;
  section: 'active' | 'waiting';
  handlers: ItemRowHandlers;
  controller: OpenRowController;
  /** The drag-start hook of the list cell; undefined for Waiting rows, which sit in the list footer and never drag. */
  onLongPress?: () => void;
}): ReactElement {
  const { item, section, handlers, controller, onLongPress } = props;
  const { t } = useTheme();
  const { width } = useWindowDimensions();
  // State rather than a ref, because the drawers' press handlers below read it during a gesture callback.
  const [swipe, setSwipe] = useState<SwipeableMethods | null>(null);
  const [leading, setLeading] = useState<SharedValue<number> | null>(null);
  const drawerOpen = useSharedValue(false);
  const lastSwipeAt = useRef(0);

  // Every callback handed to ReanimatedSwipeable must keep its identity: it rebuilds its pan gesture whenever one changes, which kills
  // a swipe in progress (a swipe was read as a press before this). The latest props reach them through this ref.
  const latest = useRef({ handlers, item, section, width, swipe, leading });
  useEffect(() => {
    latest.current = { handlers, item, section, width, swipe, leading };
  });
  const closeRow = useCallback(() => latest.current.swipe?.close(), []);
  const onOpen = useCallback(() => {
    drawerOpen.set(true);
    controller.opened(closeRow);
  }, [controller, closeRow, drawerOpen]);
  const onClose = useCallback(() => {
    drawerOpen.set(false);
    controller.closed(closeRow);
  }, [controller, closeRow, drawerOpen]);
  // The library fires open-start-drag only while THIS row is closed, so closeAll() here closes the drawer left open on another row and
  // cannot hit this one. Close-start-drag fires only while this row is open (a drag to close it), so closeAll() there would close the
  // row under the finger; it only stamps the press guard.
  const onOpenStartDrag = useCallback(() => {
    lastSwipeAt.current = Date.now();
    controller.closeAll();
  }, [controller]);
  const onCloseStartDrag = useCallback(() => {
    lastSwipeAt.current = Date.now();
  }, []);
  // The swipeable's open callbacks carry only a direction, not where the finger let go, so a leading swipe is judged here:
  // onSwipeableWillOpen fires at release and the drawer's translation still sits near the release point (todo 0.3 (c)).
  const onWillOpen = useCallback((direction: SwipeDirection) => {
    lastSwipeAt.current = Date.now();
    if (direction !== SwipeDirection.RIGHT) return;
    const current = latest.current;
    if (swipeOutcome(current.leading?.get() ?? 0, current.width) !== 'full') return;
    if (current.section === 'waiting') current.handlers.onRestore(current.item);
    else current.handlers.onLater(current.item);
    current.swipe?.close();
  }, []);

  const onWillClose = useCallback(() => {
    lastSwipeAt.current = Date.now();
  }, []);

  const done = item.status === 'done';
  const shortId = displayId(item);
  const hasPeople = item.people !== null && item.people !== '';
  const accessibilityActions = useMemo(() => rowAccessibilityActions(section), [section]);

  const closeAfter = (run: () => void) => () => {
    run();
    swipe?.close();
  };
  const onAccessibilityAction = (event: AccessibilityActionEvent): void => {
    switch (event.nativeEvent.actionName) {
      case 'later':
        return handlers.onLater(item);
      case 'restore':
        return handlers.onRestore(item);
      case 'edit':
        return handlers.onEdit(item);
      case 'delete':
        return handlers.onDelete(item);
      case 'moveUp':
        return handlers.onMoveStep(item, 'up');
      case 'moveDown':
        return handlers.onMoveStep(item, 'down');
    }
  };

  const leadingKind = section === 'waiting' ? 'restore' : 'later';
  return (
    <View style={[styles.row, { borderBottomColor: t.hairline }]}>
      <ReanimatedSwipeable
        ref={setSwipe}
        overshootLeft
        overshootRight={false}
        friction={1}
        dragOffsetFromLeftEdge={SWIPE_START_OFFSET}
        dragOffsetFromRightEdge={SWIPE_START_OFFSET}
        onSwipeableOpenStartDrag={onOpenStartDrag}
        onSwipeableCloseStartDrag={onCloseStartDrag}
        onSwipeableOpen={onOpen}
        onSwipeableClose={onClose}
        onSwipeableWillOpen={onWillOpen}
        onSwipeableWillClose={onWillClose}
        renderLeftActions={(_progress, translation) => (
          <Drawer translation={translation} side="leading" rowWidth={width} style={[styles.leadingDrawer, { backgroundColor: t.later }]}>
            <LeadingTranslation translation={translation} onTranslation={setLeading} />
            <View pointerEvents="none" style={[styles.fillExtension, { backgroundColor: t.later }]} />
            <Pressable
              testID={`drawer-${leadingKind}-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel={section === 'waiting' ? 'Restore' : 'Later'}
              onPress={closeAfter(() => (section === 'waiting' ? handlers.onRestore(item) : handlers.onLater(item)))}
              style={styles.leadingButton}>
              <Glyph name={section === 'waiting' ? 'arrow.uturn.backward' : 'clock'} color={t.laterInk} size={18} />
              <Text style={[styles.leadingLabel, { color: t.laterInk }]}>{section === 'waiting' ? 'Restore' : 'Later'}</Text>
            </Pressable>
          </Drawer>
        )}
        renderRightActions={(_progress, translation) => (
          <Drawer translation={translation} side="trailing" rowWidth={width} style={styles.trailingDrawer}>
            <Pressable
              testID={`drawer-edit-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel="Edit"
              onPress={closeAfter(() => handlers.onEdit(item))}
              style={[styles.trailingColumn, { backgroundColor: t.editFill }]}>
              <Glyph name="pencil" color={t.editInk} size={20} />
              <Text style={[styles.trailingLabel, { color: t.editInk }]}>Edit</Text>
            </Pressable>
            <Pressable
              testID={`drawer-delete-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel="Delete"
              onPress={closeAfter(() => handlers.onDelete(item))}
              style={[styles.trailingColumn, { backgroundColor: t.danger }]}>
              <Glyph name="trash" color={t.dangerInk} size={20} />
              <Text style={[styles.trailingLabel, { color: t.dangerInk }]}>Delete</Text>
            </Pressable>
          </Drawer>
        )}>
        <Pressable
          testID={`row-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={rowAccessibilityLabel(item, section)}
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={onAccessibilityAction}
          delayLongPress={LONG_PRESS_MS}
          onPress={() => {
            if (Date.now() - lastSwipeAt.current < TAP_GUARD_MS) return;
            if (drawerOpen.get()) swipe?.close();
            else handlers.onTap(item);
          }}
          onLongPress={onLongPress ?? holdDoesNothing}
          style={[styles.content, { backgroundColor: t.bg }]}>
          <StatusMark item={item} t={t} />
          <View style={styles.labelColumn}>
            <Text style={[styles.label, { color: done ? t.textMuted : t.text }, done && styles.struck]} numberOfLines={2}>
              {shortId === null ? null : <Text style={[styles.idPrefix, { color: t.textMuted }]}>{`${shortId}  `}</Text>}
              {item.label}
            </Text>
            {hasPeople ? (
              <Text style={[styles.people, { color: t.textMuted }]} numberOfLines={1}>
                {item.people}
              </Text>
            ) : null}
          </View>
          <WhoDisc item={item} t={t} />
        </Pressable>
      </ReanimatedSwipeable>
    </View>
  );
}

/** Hands the leading drawer's translation shared value up to the row, because the release check in `onWillOpen` reads it on JS. */
function LeadingTranslation(props: { translation: SharedValue<number>; onTranslation(translation: SharedValue<number>): void }): null {
  const { translation, onTranslation } = props;
  useEffect(() => onTranslation(translation), [translation, onTranslation]);
  return null;
}

const styles = StyleSheet.create({
  row: { borderBottomWidth: SEPARATOR },
  content: { minHeight: CONTENT_MIN_HEIGHT, paddingTop: 10, paddingBottom: 10, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  mark: { width: RING, height: RING, borderRadius: RING / 2, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2 },
  who: { width: WHO, height: WHO, borderRadius: WHO / 2, alignItems: 'center', justifyContent: 'center' },
  whoRing: { borderWidth: 1 },
  whoLetter: { fontSize: 11, fontWeight: '700' },
  labelColumn: { flex: 1, gap: 2 },
  label: { fontSize: 17, fontWeight: '600' },
  idPrefix: { fontWeight: '500' },
  people: { fontSize: 15 },
  struck: { textDecorationLine: 'line-through' },
  leadingDrawer: { width: LEADING_DRAWER_WIDTH, justifyContent: 'center' },
  fillExtension: { position: 'absolute', left: 0, top: 0, bottom: 0, width: FILL_EXTENT },
  leadingButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20 },
  leadingLabel: { fontSize: 15, fontWeight: '700' },
  trailingDrawer: { width: TRAILING_DRAWER_WIDTH, flexDirection: 'row' },
  trailingColumn: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  trailingLabel: { fontSize: 13, fontWeight: '700' },
});
