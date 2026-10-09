// Poses tab: count line, thumbnail grid, bottom filter bar (Main.dc.html). Filter, Hide used (set on the Event screen) and shuffle seed live in per-device UI state; the filter panel's collapsed state has its own kv key.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UNTAGGED, projectPoses } from '../../src/domain/poses';
import { FilterBar } from '../../src/features/poses/FilterBar';
import { SHUFFLE_FAB_SIZE, ShuffleFab } from '../../src/features/poses/ShuffleFab';
import { PoseGrid } from '../../src/features/poses/PoseGrid';
import { countLine, newShuffleSeed } from '../../src/features/poses/posesModel';
import { pack } from '../../src/pack';
import { useDocs, useUiState } from '../../src/storage/useDocs';
import { ErrorBanner } from '../../src/ui/ErrorBanner';
import { FLOATING_GAP, FilterPanel } from '../../src/ui/FilterPanel';
import { useFilterPanelCollapsed } from '../../src/ui/FilterPanelStore';
import { takePendingToast } from '../../src/ui/pendingToast';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { radii, type as typeScale, useTheme } from '../../src/ui/theme';
import { PILL_GAP } from '../../src/ui/toastLayout';
import { UndoToast, useUndoToast } from '../../src/ui/UndoToast';

export default function PosesScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const { event, posesDoc } = useDocs();
  const [ui, updateUi] = useUiState();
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

  // Cold-start viewer restore: reopen the viewer once, for the pose that was open when the app died.
  const restoreViewerId = useRef(ui.viewerPoseId);
  useEffect(() => {
    const id = restoreViewerId.current;
    if (id !== null) router.push({ pathname: '/pose/[id]', params: { id } });
  }, []);

  const view = useMemo(
    () => projectPoses(pack.manifest, pack.tags, posesDoc, event.usedPoseIds, { moment, look, hideUsed: ui.hideUsed }, ui.shuffleSeed, []),
    [posesDoc, event.usedPoseIds, moment, look, ui.hideUsed, ui.shuffleSeed],
  );

  // Tagging the last untagged pose away would leave the Untagged filter selected with no chip to show it.
  const staleUntagged = moment === UNTAGGED && !view.hasUntagged;
  useEffect(() => {
    if (staleUntagged) updateUi({ poseFilter: { moment: null, look } });
  }, [staleUntagged, look, updateUi]);

  // Distinguishes "everything here is used" from "nothing matches this moment and look".
  const allUsed = useMemo(() => {
    if (view.poses.length > 0 || !ui.hideUsed) return false;
    return projectPoses(pack.manifest, pack.tags, posesDoc, event.usedPoseIds, { moment, look, hideUsed: false }, 0, []).poses.length > 0;
  }, [view.poses.length, ui.hideUsed, posesDoc, event.usedPoseIds, moment, look]);

  return (
    <View testID="screen-poses" style={[styles.screen, { backgroundColor: t.bg, paddingTop: insets.top }]}>
      <ScreenHeader
        title="Poses"
        subtitle={countLine(view.unusedTotal, view.total)}
        subtitleTestID="poses-count"
      />
      <ErrorBanner />
      <View style={styles.body}>
        {view.poses.length > 0 ? (
          <PoseGrid poses={view.poses} images={pack.images} onOpen={(id) => router.push({ pathname: '/pose/[id]', params: { id } })} />
        ) : allUsed ? (
          <View testID="poses-empty" style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: t.text }]}>No unused poses here</Text>
            <Text style={[styles.emptyBody, { color: t.textMuted }]}>Every pose for this filter is marked used.</Text>
            <Pressable
              testID="btn-show-used"
              accessibilityRole="button"
              onPress={() => updateUi({ hideUsed: false })}
              style={[styles.emptyButton, { backgroundColor: t.surface, borderColor: t.line }]}>
              <Text style={[styles.emptyButtonLabel, { color: t.text }]}>Show used</Text>
            </Pressable>
          </View>
        ) : (
          <View testID="poses-empty-filter" style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: t.text }]}>No poses match</Text>
            <Text style={[styles.emptyBody, { color: t.textMuted }]}>Try another moment or look.</Text>
          </View>
        )}
      </View>
      {/* Measured from outside, like the Checklist, so the toast follows the panel as it collapses. */}
      <View onLayout={(e) => setPanelHeight(e.nativeEvent.layout.height)}>
        <FilterPanel
          label="Filters"
          collapsed={panelCollapsed}
          onCollapsedChange={setPanelCollapsed}
          // Shuffle reorders in place and never opens the viewer; tapping again reshuffles (A17).
          floating={<ShuffleFab shuffled={ui.shuffleSeed !== 0} onPress={() => updateUi({ shuffleSeed: newShuffleSeed() })} />}>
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
      {/* Above the panel and the Shuffle button that floats over its right end, so the toast never covers either. */}
      <UndoToast toast={toast.toast} onDismiss={clearToast} bottom={panelHeight + FLOATING_GAP + SHUFFLE_FAB_SIZE + PILL_GAP} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  empty: { alignItems: 'center', gap: 16, paddingTop: 96, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 20, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
  emptyBody: { fontSize: typeScale.body.fontSize, lineHeight: 20, textAlign: 'center' },
  emptyButton: { minHeight: 48, paddingHorizontal: 20, borderWidth: 1, borderRadius: radii.chip + 2, justifyContent: 'center' },
  emptyButtonLabel: { fontSize: 17, fontWeight: '600' },
});
