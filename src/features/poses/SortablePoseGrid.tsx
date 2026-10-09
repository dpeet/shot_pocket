// The Poses grid with long-press drag to reorder (docs/todo/pose-grid-reorder.md), shown instead of PoseGrid while the Event screen's "Drag to reorder poses" switch is on.
// Settings and the reasons behind them are in the todo's Design section; the ones that are not obvious from the props are commented here.
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedStyle, useScrollOffset } from 'react-native-reanimated';
import Sortable, { useItemContext, type DropIndicatorComponentProps, type SortableGridRenderItem } from 'react-native-sortables';
import type { PoseView } from '../../domain/poses';
import type { PackImageSources } from '../../pack';
import { FLOATING_GAP } from '../../ui/FilterPanel';
import { mediumHaptic } from '../../ui/haptics';
import { radii, useTheme } from '../../ui/theme';
import { useReduceMotion } from '../../ui/usePresence';
import { LIFT_BLEED, LIFT_RING_WIDTH, liftLook } from './liftLook';
import { GRID_COLUMNS, GRID_GAP, GRID_GUTTER, PoseTile, tileWidthFor, useTilePress } from './PoseTile';
import { SHUFFLE_FAB_SIZE } from './ShuffleFab';
import { tileAccessibilityActions, tileAccessibilityLabel } from './posesModel';

/**
 * A touch held longer than this does not open the viewer. 350 ms is under the 400 ms drag lift, so the hold that lifts a tile never also opens it,
 * because the Touchable's tap runs alongside the drag and gesture-handler's Tap only fails after 0.5 s. A fresh tap right after a drop is a new touch and still opens.
 * The hold check is only the first guard: both Touchable callbacks run via runOnJS, so a JS stall can make a 400-500 ms hold look like a quick tap.
 * The second guard ignores a tap while a drag is active or settling (onDragStart until onActiveItemDropped).
 */
export const TAP_MAX_HOLD_MS = 350;
const OPEN_DEFER_MS = 100;
const DRAG_ACTIVATION_DELAY_MS = 400;
// The checklist's drift rule: a finger that moves more than 10 pt before the hold completes is a scroll, not a drag.
const DRAG_ACTIVATION_FAIL_OFFSET = 10;

type Step = 'earlier' | 'later';

type TileProps = {
  pose: PoseView;
  index: number;
  source: number | undefined;
  tileWidth: number;
  showCaption: boolean;
  onOpen(id: string): void;
  onStep(id: string, dir: Step): void;
  /** Registers this tile's press release with the grid, which calls it when a scroll starts; returns the unregister. */
  onScrollRelease(release: () => void): () => void;
  /** True from the drag lift until the dropped tile has settled. */
  isDragging(): boolean;
};

// The gold ring and shadow of the lifted tile, faded in by the library's own lift progress (0 resting, 1 lifted) on the UI thread. It sits over the photo, ignores touches, and its outer shadow falls outside the tile because an outset box shadow is clipped to outside the border box.
function LiftRing(): ReactElement {
  const { t } = useTheme();
  const { activationAnimationProgress } = useItemContext();
  const look = liftLook(t, false);
  const fade = useAnimatedStyle(() => ({ opacity: activationAnimationProgress.value }));
  return <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: look.ringColor, boxShadow: look.ringShadow }, fade]} />;
}

// The slot the dragged tile will land in; it fades in with the lift. No scale, unlike the library default, so it needs no Reduce Motion variant.
function DropSlot({ activeAnimationProgress, style }: DropIndicatorComponentProps): ReactElement {
  const fade = useAnimatedStyle(() => ({ opacity: activeAnimationProgress.value }));
  return <Animated.View style={[style, fade]} />;
}

// Its own component so the Touchable's callbacks keep one identity per tile: the library rebuilds the tile's gestures when they change, which kills a gesture in progress.
function SortableTile({ pose, index, source, tileWidth, showCaption, onOpen, onStep, onScrollRelease, isDragging }: TileProps): ReactElement {
  const touchDownAt = useRef(0);
  const { id } = pose;
  const press = useTilePress();
  const { pressIn, pressOut } = press;
  // The library's Touchable reports touch down and up but not a cancel, so a scroll that takes over the touch would leave the press look stuck (checked in the simulator, 2026-10-09).
  useEffect(() => onScrollRelease(pressOut), [onScrollRelease, pressOut]);
  const stampTouch = useCallback(() => {
    touchDownAt.current = Date.now();
    pressIn();
  }, [pressIn]);
  const open = useCallback(() => onOpen(id), [onOpen, id]);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (openTimer.current !== null) clearTimeout(openTimer.current);
  }, []);
  const tap = useCallback(() => {
    if (isDragging() || Date.now() - touchDownAt.current > TAP_MAX_HOLD_MS) return;
    // onDragStart reaches JS one animation frame after the lift (setAnimatedTimeout + runOnJS), so after a JS stall touchesDown and tap can both arrive first. 100 ms lets the lift land, so a lifted tile never also opens; it costs a real tap 100 ms.
    if (openTimer.current !== null) clearTimeout(openTimer.current);
    openTimer.current = setTimeout(() => {
      openTimer.current = null;
      if (!isDragging()) onOpen(id);
    }, OPEN_DEFER_MS);
  }, [onOpen, isDragging, id]);
  const accessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const { actionName } = event.nativeEvent;
      if (actionName === 'moveEarlier') onStep(id, 'earlier');
      else if (actionName === 'moveLater') onStep(id, 'later');
    },
    [onStep, id],
  );
  return (
    <Sortable.Touchable
      testID={`pose-tile-${id}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={tileAccessibilityLabel(index + 1, pose)}
      accessibilityActions={tileAccessibilityActions()}
      onAccessibilityTap={open}
      onAccessibilityAction={accessibilityAction}
      onTouchesDown={stampTouch}
      onTouchesUp={pressOut}
      onTap={tap}>
      <PoseTile pose={pose} source={source} tileWidth={tileWidth} press={press} showCaption={showCaption} />
      <LiftRing />
    </Sortable.Touchable>
  );
}

export function SortablePoseGrid(props: {
  poses: PoseView[];
  images: PackImageSources;
  showCaptions: boolean;
  /** Bumped by the screen to remount the grid (AppState active); the key goes on the grid only so the scroll offset survives. */
  generation: number;
  onOpen(id: string): void;
  onStep(id: string, dir: Step): void;
  /** The library's `indexToKey` once the dropped tile has settled. */
  onDrop(indexToKey: string[]): void;
}): ReactElement {
  const { width } = useWindowDimensions();
  const tileWidth = tileWidthFor(width);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const { t } = useTheme();
  const look = liftLook(t, useReduceMotion());
  // Hides the LIFT_BLEED strip of the ScrollView that overlaps the screen header once the grid has scrolled, and fades it out again at the top so a lifted first-row tile can grow into it.
  const scrollOffset = useScrollOffset(scrollRef);
  const bleedCover = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, scrollOffset.value / LIFT_BLEED)) }));

  // The screen's handlers change identity every render; the tiles and the library get these stable wrappers instead.
  // A layout effect, because a runOnJS drop arriving between a commit and its passive effects would otherwise read the previous render's handlers.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const onOpen = useCallback((id: string) => latest.current.onOpen(id), []);
  const onStep = useCallback((id: string, dir: Step) => latest.current.onStep(id, dir), []);
  const scrollReleases = useRef(new Set<() => void>());
  const onScrollRelease = useCallback((release: () => void) => {
    scrollReleases.current.add(release);
    return () => {
      scrollReleases.current.delete(release);
    };
  }, []);
  const releaseAllPresses = useCallback(() => {
    scrollReleases.current.forEach((release) => release());
  }, []);
  // Set on the lift, cleared once the dropped tile has settled; tiles read it to ignore a tap in between. onDragEnd does not clear it, because a drop always follows it and the settle is the part that needs guarding.
  const dragging = useRef(false);
  const isDragging = useCallback(() => dragging.current, []);
  // What the grid looked like at the lift and the order the finger released. The library reads indexToKey late (after the settle animation), by when a filter, Shuffle or a remount may have replaced the data, so the drop is applied only to the grid it started on.
  const drag = useRef<{ generation: number; startIds: string[]; released: string[] | null } | null>(null);
  const onDragStart = useCallback(() => {
    dragging.current = true;
    drag.current = { generation: latest.current.generation, startIds: latest.current.poses.map((pose) => pose.id), released: null };
    mediumHaptic();
  }, []);
  const onDragEnd = useCallback(({ indexToKey }: { indexToKey: string[] }) => {
    if (drag.current !== null) drag.current.released = indexToKey;
  }, []);
  const onActiveItemDropped = useCallback(() => {
    dragging.current = false;
    const snapshot = drag.current;
    drag.current = null;
    const { generation, poses, onDrop } = latest.current;
    const sameGrid = snapshot !== null && snapshot.generation === generation && snapshot.startIds.length === poses.length && snapshot.startIds.every((id, i) => id === poses[i]?.id);
    if (snapshot === null || !sameGrid || snapshot.released === null) {
      console.warn('pose drop ignored: the grid changed during the drag');
      return;
    }
    onDrop(snapshot.released);
  }, []);
  // The library's drop timer is module-global and survives a remount, so a drop from a replaced grid is rejected by the generation check above; this reset covers a drag the OS cancelled that never reaches onActiveItemDropped, because a stuck flag would block every tap.
  useEffect(() => {
    dragging.current = false;
  }, [props.generation]);

  const { images, showCaptions } = props;
  const renderItem = useCallback<SortableGridRenderItem<PoseView>>(
    ({ item, index }) => <SortableTile pose={item} index={index} source={images[item.id]?.thumb} tileWidth={tileWidth} showCaption={showCaptions} onOpen={onOpen} onStep={onStep} onScrollRelease={onScrollRelease} isDragging={isDragging} />,
    [images, tileWidth, showCaptions, onOpen, onStep, onScrollRelease, isDragging],
  );
  const keyExtractor = useCallback((pose: PoseView) => pose.id, []);

  return (
    <>
    <Animated.ScrollView testID="sortable-pose-grid" ref={scrollRef} style={styles.scroll} contentContainerStyle={styles.content} onScrollBeginDrag={releaseAllPresses}>
      <Sortable.Grid
        key={props.generation}
        data={props.poses}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        columns={GRID_COLUMNS}
        rowGap={GRID_GAP}
        columnGap={GRID_GAP}
        scrollableRef={scrollRef}
        dragActivationDelay={DRAG_ACTIVATION_DELAY_MS}
        dragActivationFailOffset={DRAG_ACTIVATION_FAIL_OFFSET}
        activeItemScale={look.activeItemScale}
        activeItemShadowOpacity={look.activeItemShadowOpacity}
        // Neighbours slide aside live (the default insert strategy, as on the iOS Home Screen) and a gold dashed slot marks where the tile lands, because 33 similar photos make the shift alone hard to read.
        showDropIndicator
        DropIndicatorComponent={DropSlot}
        dropIndicatorStyle={look.dropIndicatorStyle}
        // Other tiles stay fully opaque, because 0.45 opacity already means "used" on this grid.
        inactiveItemOpacity={1}
        // The FlatList has no enter/exit animation and a remount must not animate.
        itemEntering={null}
        itemExiting={null}
        // hapticsEnabled stays false and mediumHaptic runs from onDragStart, because that matches the checklist's lift haptic (one haptic on lift, none on drop). onDragStart is called on the JS thread (the library wraps a plain function with runOnJS).
        hapticsEnabled={false}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        // Filter, Shuffle, Undo and Hide-used changes jump like the FlatList instead of sliding; only a drag reorders with animation.
        itemsLayoutTransitionMode="reorder"
        // Commit on drop, not onDragEnd: changing `data` before the dropped tile settles can leave Fabric unable to reorder again.
        onActiveItemDropped={onActiveItemDropped}
      />
    </Animated.ScrollView>
    <Animated.View pointerEvents="none" style={[styles.bleedCover, { backgroundColor: t.bg }, bleedCover]} />
    </>
  );
}

const styles = StyleSheet.create({
  // Same gutter and bottom room as PoseGrid: the shuffle button floats over the last row.
  ring: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: LIFT_RING_WIDTH, borderRadius: radii.tile },
  // Pulled up by LIFT_BLEED and padded back down, so the first row stays put while a lifted top-row tile has room to grow.
  scroll: { marginTop: -LIFT_BLEED },
  // Same colour as the screen, laid over the strip the ScrollView borrows from the header's 12 pt bottom padding (exactly LIFT_BLEED), because scrolled photos otherwise show under the subtitle.
  bleedCover: { position: 'absolute', top: -LIFT_BLEED, left: 0, right: 0, height: LIFT_BLEED },
  content: { paddingTop: LIFT_BLEED, paddingHorizontal: GRID_GUTTER, paddingBottom: SHUFFLE_FAB_SIZE + FLOATING_GAP },
});
