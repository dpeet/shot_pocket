// Poses tab: count line, thumbnail grid, bottom filter bar (Main.dc.html). Filter and Hide used (set on the Event screen) live in per-device UI state; the filter panel's collapsed state has its own kv key.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { orderedIds, slotFill, stepVisible } from '../../src/domain/poseOrder';
import { UNTAGGED, projectPoses, seededShuffle } from '../../src/domain/poses';
import { FilterBar } from '../../src/features/poses/FilterBar';
import { SHUFFLE_FAB_SIZE, ShuffleFab } from '../../src/features/poses/ShuffleFab';
import { PoseGrid } from '../../src/features/poses/PoseGrid';
import { SortablePoseGrid } from '../../src/features/poses/SortablePoseGrid';
import { countLine, movedAnnouncement, newShuffleSeed } from '../../src/features/poses/posesModel';
import { pack } from '../../src/pack';
import { usePoseDragMode } from '../../src/storage/poseDragMode';
import { usePoseOrder } from '../../src/storage/poseOrderStore';
import { useDocs, useUiState } from '../../src/storage/useDocs';
import { ErrorBanner } from '../../src/ui/ErrorBanner';
import { FLOATING_GAP, FilterPanel } from '../../src/ui/FilterPanel';
import { useFilterPanelCollapsed } from '../../src/ui/FilterPanelStore';
import { takePendingToast } from '../../src/ui/pendingToast';
import { PillButton } from '../../src/ui/PillButton';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { type as typeScale, useTheme } from '../../src/ui/theme';
import { PILL_GAP } from '../../src/ui/toastLayout';
import { UndoToast, useUndoToast } from '../../src/ui/UndoToast';

export default function PosesScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const { event, posesDoc } = useDocs();
  const [ui, updateUi] = useUiState();
  const [order, setOrder] = usePoseOrder();
  const [dragMode] = usePoseDragMode();
  const [panelCollapsed, setPanelCollapsed] = useFilterPanelCollapsed('poses');
  const { moment, look } = ui.poseFilter;
  const toast = useUndoToast();
  const { clear: clearToast, show: showToast } = toast;
  const [panelHeight, setPanelHeight] = useState(0);

  // D26: each tab records itself on focus, so P9 can restore it on cold start.
  useFocusEffect(
    useCallback(() => {
      updateUi({ tab: 'poses' });
      // The viewer's check mark posts its "Marked used" toast for this screen to show once it is back in front.
      const handedOver = takePendingToast();
      if (handedOver !== null) showToast(handedOver);
      return () => clearToast();
    }, [updateUi, showToast, clearToast]),
  );

  const emptyPack = pack.manifest.images.length === 0;

  // Cold-start viewer restore: reopen the viewer once, for the pose that was open when the app died.
  const restoreViewerId = useRef(ui.viewerPoseId);
  useEffect(() => {
    const id = restoreViewerId.current;
    restoreViewerId.current = null;
    if (id === null) return;
    if (pack.manifest.images.some((image) => image.id === id)) {
      router.push({ pathname: '/pose/[id]', params: { id } });
    } else {
      updateUi({ viewerPoseId: null });
    }
  }, [updateUi]);

  const view = useMemo(
    () => projectPoses(pack.manifest, pack.tags, posesDoc, event.usedPoseIds, { moment, look, hideUsed: ui.hideUsed }, order),
    [posesDoc, event.usedPoseIds, moment, look, ui.hideUsed, order],
  );

  // Tagging the last untagged pose away would leave the Untagged filter selected with no chip to show it.
  const staleUntagged = moment === UNTAGGED && !view.hasUntagged;
  useEffect(() => {
    if (staleUntagged) updateUi({ poseFilter: { moment: null, look } });
  }, [staleUntagged, look, updateUi]);

  // Distinguishes "everything here is used" from "nothing matches this moment and look".
  const allUsed = useMemo(() => {
    if (view.poses.length > 0 || !ui.hideUsed) return false;
    return projectPoses(pack.manifest, pack.tags, posesDoc, event.usedPoseIds, { moment, look, hideUsed: false }, order).poses.length > 0;
  }, [view.poses.length, ui.hideUsed, posesDoc, event.usedPoseIds, moment, look, order]);

  // The grid remounts when the app comes back to the foreground, because a long background can leave the sortable grid's tiles overlapped (sortables #592) or a drag stuck.
  // Only background -> active counts: #592 is a long-background bug, and an inactive -> active pull (Control Center, a notification) remounted every tile for nothing.
  const [generation, setGeneration] = useState(0);
  // iOS can deliver background -> inactive -> active on the way back, so remember that the app was in the background instead of comparing with the previous state.
  const wasInBackground = useRef(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') wasInBackground.current = true;
      else if (state === 'active' && wasInBackground.current) {
        wasInBackground.current = false;
        setGeneration((value) => value + 1);
      }
    });
    return () => subscription.remove();
  }, []);

  const openPose = (id: string) => router.push({ pathname: '/pose/[id]', params: { id } });

  // The whole pack in this phone's order (no filter, no shuffle): the sequence a drop is written into.
  const packIds = () => pack.manifest.images.map((image) => image.id);
  const fullIds = () => orderedIds(packIds(), order);

  // Saves a new full order with an Undo toast; false when the visible sequence did not change ("unchanged" = the new visible sequence equals the shown one).
  const commitOrder = (shown: string[], next: string[], text: string): boolean => {
    const shownSet = new Set(shown);
    const nextShown = next.filter((id) => shownSet.has(id));
    if (nextShown.every((id, i) => id === shown[i])) return false;
    const previousOrder = order;
    // A result equal to the pack order stores [] (the same state as never reordered), so Event's Reset sees "already the original".
    const original = packIds();
    setOrder(next.every((id, i) => id === original[i]) ? [] : next);
    showToast({ text, onUndo: () => setOrder(previousOrder) });
    return true;
  };

  // D1: Shuffle is a one-time action, not a mode. It permutes the visible poses among their own slots (hidden poses stay put) and saves the result as the order.
  const onShuffle = () => {
    const shown = view.poses.map((pose) => pose.id);
    if (shown.length <= 1) return;
    const next = slotFill(fullIds(), shown, seededShuffle(shown, newShuffleSeed()));
    if (next !== null) commitOrder(shown, next, 'Shuffled');
  };

  const onDrop = (indexToKey: string[]) => {
    const shown = view.poses.map((pose) => pose.id);
    const next = slotFill(fullIds(), shown, indexToKey);
    if (next === null) {
      console.warn('pose drop ignored: the grid changed during the drag');
      return;
    }
    commitOrder(shown, next, 'Pose moved');
  };

  const onStep = (id: string, dir: 'earlier' | 'later') => {
    const visible = view.poses.map((pose) => pose.id);
    const next = stepVisible(fullIds(), visible, id, dir);
    if (next === null || !commitOrder(visible, next, 'Pose moved')) return;
    const newPosition = visible.indexOf(id) + (dir === 'earlier' ? 0 : 2); // 1-based
    AccessibilityInfo.announceForAccessibility(movedAnnouncement(newPosition, visible.length));
  };

  return (
    <View testID="screen-poses" style={[styles.screen, { backgroundColor: t.bg, paddingTop: insets.top }]}>
      <ScreenHeader
        title="Poses"
        subtitle={emptyPack ? '' : countLine(view.unusedTotal, view.total)}
        subtitleTestID={emptyPack ? undefined : 'poses-count'}
      />
      <ErrorBanner />
      <View style={styles.body}>
        {emptyPack ? (
          <View testID="poses-empty-pack" style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: t.text }]}>No pose photos yet</Text>
            <Text style={[styles.emptyBody, { color: t.textMuted }]}>
              Add photos to source_images/ and run uv run scripts/pack_build.py to build your pose pack.
            </Text>
          </View>
        ) : view.poses.length > 0 ? (
          dragMode ? (
            <SortablePoseGrid showCaptions={moment === null} poses={view.poses} images={pack.images} generation={generation} onOpen={openPose} onStep={onStep} onDrop={onDrop} />
          ) : (
            <PoseGrid showCaptions={moment === null} poses={view.poses} images={pack.images} onOpen={openPose} />
          )
        ) : allUsed ? (
          <View testID="poses-empty" style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: t.text }]}>No unused poses here</Text>
            <Text style={[styles.emptyBody, { color: t.textMuted }]}>Every pose for this filter is marked used.</Text>
            <PillButton testID="btn-show-used" label="Show used" variant="secondary" onPress={() => updateUi({ hideUsed: false })} />
          </View>
        ) : (
          <View testID="poses-empty-filter" style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: t.text }]}>No poses match</Text>
            <Text style={[styles.emptyBody, { color: t.textMuted }]}>Try another moment or look.</Text>
          </View>
        )}
      </View>
      {/* Measured from outside, like the Checklist, so the toast follows the panel as it collapses. */}
      {emptyPack ? null : (
        <View onLayout={(e) => setPanelHeight(e.nativeEvent.layout.height)}>
          <FilterPanel
            label="Filters"
            collapsed={panelCollapsed}
            onCollapsedChange={setPanelCollapsed}
            // Shuffle reorders in place and never opens the viewer; tapping again reshuffles (A17).
            floating={<ShuffleFab onPress={onShuffle} />}>
            <FilterBar
              moments={view.moments}
              looks={view.looks}
              hasUntagged={view.hasUntagged}
              moment={moment}
              look={look}
              onMoment={(value) => updateUi({ poseFilter: { moment: value, look } })}
              onLook={(value) => updateUi({ poseFilter: { moment, look: value } })}
            />
          </FilterPanel>
        </View>
      )}
      {/* Above the panel and the Shuffle button that floats over its right end, so the toast never covers either. */}
      <UndoToast toast={toast.toast} onDismiss={clearToast} bottom={emptyPack ? PILL_GAP : panelHeight + FLOATING_GAP + SHUFFLE_FAB_SIZE + PILL_GAP} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  empty: { alignItems: 'center', gap: 16, paddingTop: 96, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 20, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
  emptyBody: { fontSize: typeScale.body.fontSize, lineHeight: 20, textAlign: 'center' },
});
