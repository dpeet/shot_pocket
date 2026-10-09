// Full-screen pose viewer (PoseViewer.dc.html): header, progress bar, paging image, edge zones, chips, cue and the 68 pt used button.
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { projectPoses, type PoseView } from '../../src/domain/poses';
import { TagEditSheet } from '../../src/features/poses/TagEditSheet';
import { ZoomableImage } from '../../src/features/poses/ZoomableImage';
import { sentenceCase, tileLabel, viewerMeta, viewerPageIds, viewerPosition } from '../../src/features/poses/posesModel';
import { pack } from '../../src/pack';
import { usePoseOrder } from '../../src/storage/poseOrderStore';
import { useDocs, useUiState } from '../../src/storage/useDocs';
import { ErrorBanner } from '../../src/ui/ErrorBanner';
import { lightHaptic } from '../../src/ui/haptics';
import { postPendingToast } from '../../src/ui/pendingToast';
import { UndoToast, useUndoToast } from '../../src/ui/UndoToast';
import { MIN_TARGET, VIEWER_CHECK_SIZE, darkTokens, type as typeScale } from '../../src/ui/theme';

// The viewer is a photo ground, black in both schemes, so it always uses the dark tokens.
const t = darkTokens;
const VIEWER_BG = '#000000';
const EDGE_ZONE = 72;
const EDGE_ICON = 'rgba(242,240,234,0.55)';
const NO_FILTER = { moment: null, look: null, hideUsed: false } as const;

export default function PoseViewerScreen() {
  const { id: openId = '' } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { event, posesDoc, actions } = useDocs();
  const [ui, updateUi] = useUiState();
  const [order] = usePoseOrder();
  const toast = useUndoToast();
  const listRef = useRef<FlatList<PoseView>>(null);
  const [blockHeight, setBlockHeight] = useState(104);
  const [editing, setEditing] = useState(false);
  // True while the current page is pinched in; it locks the pager so a one-finger drag pans the picture instead of paging.
  const [zoomed, setZoomed] = useState(false);

  const allPoses = useMemo(
    () => projectPoses(pack.manifest, pack.tags, posesDoc, event.usedPoseIds, NO_FILTER, 0, order).poses,
    [posesDoc, event.usedPoseIds, order],
  );
  const byId = useMemo(() => new Map(allPoses.map((pose) => [pose.id, pose])), [allPoses]);

  // D4: page over the ids that matched the grid's filter when the viewer opened, so marking a pose used under Hide used
  // does not pull the page out from under the photographer.
  const [pageIds] = useState(() => {
    const filtered = projectPoses(
      pack.manifest,
      pack.tags,
      posesDoc,
      event.usedPoseIds,
      { moment: ui.poseFilter.moment, look: ui.poseFilter.look, hideUsed: ui.hideUsed },
      ui.shuffleSeed,
      order,
    ).poses.map((pose) => pose.id);
    return viewerPageIds(filtered, allPoses.map((pose) => pose.id), openId);
  });
  const known = byId.has(openId);
  const [startIndex] = useState(() => Math.max(0, pageIds.indexOf(openId)));
  const [index, setIndex] = useState(startIndex);

  const pages = useMemo(() => pageIds.flatMap((pageId) => byId.get(pageId) ?? []), [pageIds, byId]);
  const current = pages[index] ?? null;
  const currentId = current?.id ?? null;

  const closeViewer = useCallback(() => {
    updateUi({ viewerPoseId: null });
    if (router.canGoBack()) router.back();
    else router.replace('/poses');
  }, [updateUi]);

  useEffect(() => {
    if (known && currentId !== null) updateUi({ viewerPoseId: currentId });
  }, [known, currentId, updateUi]);

  // A restored id that left the pack (re-built with other images) has nothing to show.
  useEffect(() => {
    if (!known) closeViewer();
  }, [known, closeViewer]);

  function goTo(next: number, animated: boolean): void {
    const target = Math.min(Math.max(next, 0), pages.length - 1);
    if (animated) listRef.current?.scrollToIndex({ index: target, animated: true });
    if (target === index) return;
    setIndex(target);
    setZoomed(false);
    toast.clear();
  }

  function onPagerSettled(event: NativeSyntheticEvent<NativeScrollEvent>): void {
    goTo(Math.round(event.nativeEvent.contentOffset.x / width), false);
  }

  function onToggleUsed(): void {
    if (current === null) return;
    const nowUsed = !current.used;
    const undo = actions.setPoseUsed(current.id, nowUsed);
    lightHaptic();
    // The check returns to the grid, so the toast goes there: this screen is about to unmount, and the grid is where the tile
    // changes (see src/ui/pendingToast.ts for why it is a mailbox and not route params).
    if (undo !== null) postPendingToast({ text: nowUsed ? 'Marked used' : 'Marked unused', onUndo: () => actions.undo(undo) });
    closeViewer();
  }

  if (current === null) return <View testID="screen-viewer" style={styles.screen} />;

  // fullScreenModal is presented natively on iOS, outside the app root's GestureHandlerRootView, so the zoom gestures need their own root here.
  return (
    <GestureHandlerRootView testID="screen-viewer" style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable testID="viewer-close" accessibilityRole="button" accessibilityLabel="Close viewer" onPress={closeViewer} style={styles.headerButton}>
          <SymbolView name="xmark" tintColor={t.text} size={20} weight="semibold" />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text testID="viewer-position" style={styles.position}>
            {viewerPosition(index, pages.length)}
          </Text>
          <Text testID="viewer-meta" style={styles.meta}>
            {viewerMeta(current)}
          </Text>
        </View>
        <Pressable
          testID="viewer-edit-tags"
          accessibilityRole="button"
          accessibilityLabel="Edit tags"
          onPress={() => setEditing(true)}
          style={styles.headerButton}>
          <SymbolView name="tag" tintColor={t.text} size={20} />
        </Pressable>
      </View>
      <View style={styles.progressTrack}>
        <View testID="viewer-progress" style={[styles.progressFill, { width: `${((index + 1) / pages.length) * 100}%` }]} />
      </View>
      <ErrorBanner />
      <View style={styles.pagerArea}>
        <FlatList
          ref={listRef}
          testID="viewer-pager"
          data={pages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(pose) => pose.id}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          initialScrollIndex={startIndex}
          initialNumToRender={3}
          windowSize={3}
          scrollEnabled={!zoomed}
          onMomentumScrollEnd={onPagerSettled}
          extraData={`${index}:${zoomed}`}
          renderItem={({ item, index: page }) => (
            // The edge zones live inside each page, because as overlays outside the pager they swallowed any swipe that
            // started within 72 pt of an edge (C3 simulator run); inside, the pager still claims a horizontal drag.
            <View style={{ width }}>
              <ZoomableImage
                source={pack.images[item.id]?.full}
                accessibilityLabel={tileLabel(item.tag)}
                opacity={item.used ? 0.5 : 1}
                active={page === index}
                zoomed={zoomed && page === index}
                onZoomedChange={setZoomed}
                testID={page === index ? 'viewer' : undefined}
              />
              {zoomed && page === index ? null : (
                <>
                  <Pressable
                    testID={page === index ? 'viewer-prev-zone' : undefined}
                    accessibilityRole="button"
                    accessibilityLabel="Previous pose"
                    onPress={() => goTo(page - 1, true)}
                    style={[styles.zone, styles.zoneLeft]}>
                    <SymbolView name="chevron.left" tintColor={EDGE_ICON} size={24} weight="semibold" />
                  </Pressable>
                  <Pressable
                    testID={page === index ? 'viewer-next-zone' : undefined}
                    accessibilityRole="button"
                    accessibilityLabel="Next pose"
                    onPress={() => goTo(page + 1, true)}
                    style={[styles.zone, styles.zoneRight]}>
                    <SymbolView name="chevron.right" tintColor={EDGE_ICON} size={24} weight="semibold" />
                  </Pressable>
                </>
              )}
            </View>
          )}
        />
      </View>
      <View
        style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}
        onLayout={(e) => setBlockHeight(e.nativeEvent.layout.height)}>
        <View style={styles.bottomText}>
          <View style={styles.tagChips}>
            {current.tag.moment !== null ? <Text style={styles.momentChip}>{sentenceCase(current.tag.moment)}</Text> : null}
            {current.tag.looks.map((look) => (
              <Text key={look} style={styles.lookChip}>
                {sentenceCase(look)}
              </Text>
            ))}
          </View>
          {current.tag.cue !== null ? (
            <Text testID="viewer-cue" style={styles.cue}>
              {current.tag.cue}
            </Text>
          ) : null}
        </View>
        <Pressable
          testID="viewer-check"
          accessibilityRole="button"
          accessibilityState={{ selected: current.used }}
          accessibilityLabel={current.used ? 'Used. Tap to unmark' : 'Mark used'}
          onPress={onToggleUsed}
          style={[styles.check, { backgroundColor: current.used ? t.accent : t.surface }]}>
          <SymbolView name="checkmark" tintColor={current.used ? t.accentInk : t.accentText} size={30} weight="heavy" />
        </Pressable>
      </View>
      <UndoToast toast={toast.toast} onDismiss={toast.clear} bottom={blockHeight + 12} />
      {editing ? (
        <TagEditSheet
          pose={current}
          moments={pack.tags.vocab.moments}
          looks={pack.tags.vocab.looks}
          onCancel={() => setEditing(false)}
          onSave={(patch) => {
            setEditing(false);
            if (Object.keys(patch).length === 0) return;
            const undo = actions.setTagOverride(current.id, patch);
            if (undo !== null) toast.show({ text: 'Tags saved', onUndo: () => actions.undo(undo) });
          }}
        />
      ) : null}
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: VIEWER_BG },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  headerButton: { width: MIN_TARGET, height: MIN_TARGET, borderRadius: MIN_TARGET / 2, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { alignItems: 'center', gap: 2 },
  position: { color: t.text, fontSize: 17, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  meta: { color: t.textMuted, fontSize: typeScale.meta.fontSize, lineHeight: 16 },
  progressTrack: { height: 3, marginTop: 4, marginHorizontal: 16, borderRadius: 2, backgroundColor: t.raised, overflow: 'hidden' },
  progressFill: { height: 3, backgroundColor: t.text },
  pagerArea: { flex: 1, paddingVertical: 12 },
  zone: { position: 'absolute', top: 0, bottom: 0, width: EDGE_ZONE, justifyContent: 'center' },
  zoneLeft: { left: 0, alignItems: 'flex-start', paddingLeft: 8 },
  zoneRight: { right: 0, alignItems: 'flex-end', paddingRight: 8 },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, paddingLeft: 20, paddingRight: 16 },
  bottomText: { flex: 1, minWidth: 0, gap: 10, paddingBottom: 4 },
  tagChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  momentChip: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: t.raised, color: t.text, fontSize: typeScale.meta.fontSize, lineHeight: 18 },
  lookChip: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: 12, borderWidth: 1, borderColor: t.line, color: t.textMuted, fontSize: typeScale.meta.fontSize, lineHeight: 16 },
  cue: { color: t.text, fontSize: typeScale.viewerCue.fontSize, lineHeight: 27, fontWeight: typeScale.viewerCue.fontWeight },
  check: { width: VIEWER_CHECK_SIZE, height: VIEWER_CHECK_SIZE, borderRadius: VIEWER_CHECK_SIZE / 2, borderWidth: 2, borderColor: t.accent, alignItems: 'center', justifyContent: 'center' },
});
