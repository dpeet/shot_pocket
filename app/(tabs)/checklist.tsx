// Checklist tab: overview cards (A11), the focused list (G1–G5), switcher, Waiting pill, Undo toast, add/edit sheets.
// Every change goes through useDocs().actions, so each one is a CRDT write with an Undo.
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Undo } from '../../src/domain/crdt';
import type { ItemPatch } from '../../src/domain/eventDoc';
import {
  ALL_LISTS,
  defaultAddListId,
  focusMode,
  moveStep,
  toastText,
  type Move,
} from '../../src/features/checklist/checklistActions';
import { ChecklistList, type ChecklistListHandle } from '../../src/features/checklist/ChecklistList';
import { CustomChecklistList } from '../../src/features/checklist/CustomChecklistList';
import type { ItemRowHandlers } from '../../src/features/checklist/ItemRow';
import { ItemEditSheet, type ItemDraft } from '../../src/features/checklist/ItemEditSheet';
import { ListEditSheet, type ListDraft } from '../../src/features/checklist/ListEditSheet';
import { ListMetaHeader, REORDER_FALLBACK } from '../../src/features/checklist/ListMetaHeader';
import { ListSwitcher } from '../../src/features/checklist/ListSwitcher';
import { OverviewCards } from '../../src/features/checklist/OverviewCards';
import { WaitingPill } from '../../src/features/checklist/WaitingPill';
import { useChecklistListMode } from '../../src/storage/checklistListMode';
import { useDocs, useDocsStore } from '../../src/storage/useDocs';
import { ErrorBanner } from '../../src/ui/ErrorBanner';
import { FilterPanel } from '../../src/ui/FilterPanel';
import { useFilterPanelCollapsed } from '../../src/ui/FilterPanelStore';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { MIN_TARGET, radii, space, useTheme } from '../../src/ui/theme';
import { stackOffsets } from '../../src/ui/toastLayout';
import { UndoToast, useUndoToast } from '../../src/ui/UndoToast';

// The canvas shows the short event name; the event doc carries only the long one.
const EVENT_SHORT_NAME = 'the couple';
// Measured panel height is the toast's anchor; this is the expanded height (1 border + 44 grabber row + 60 switcher + 8 padding = 113) until onLayout reports.
const DEFAULT_PANEL_HEIGHT = 113;

const isSeedListId = (listId: string): boolean => /^[A-Z]+$/.test(listId);

function lightHaptic(): void {
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {
    // No haptic engine (simulator, tests): the tap still works.
  }
}

/** A20: Move up / Move down swipe buttons exist only while VoiceOver is on (D10). */
function useScreenReader(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((value) => {
        if (alive) setEnabled(value);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

export default function ChecklistScreen(): ReactElement {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const store = useDocsStore();
  const { event, ui, actions } = useDocs();
  const { updateUi } = store;
  const toast = useUndoToast();
  const { clear: clearToast, show: showToast } = toast;
  const screenReader = useScreenReader();
  const [listMode] = useChecklistListMode();
  const listRef = useRef<ChecklistListHandle>(null);
  const [panelCollapsed, setPanelCollapsed] = useFilterPanelCollapsed('checklist');

  const [panelHeight, setPanelHeight] = useState(DEFAULT_PANEL_HEIGHT);
  const offsets = stackOffsets(panelHeight);
  const [waitingHeaderVisible, setWaitingHeaderVisible] = useState(false);
  const [reorderActive, setReorderActive] = useState(false);
  const [itemSheet, setItemSheet] = useState<{ open: boolean; itemId: string | null }>({ open: false, itemId: null });
  const [listSheet, setListSheet] = useState<{ open: boolean; listId: string | null }>({ open: false, listId: null });

  // D26: the tab writes itself on focus; leaving the tab drops its toast, like a list switch does.
  useFocusEffect(
    useCallback(() => {
      updateUi({ tab: 'checklist' });
      return () => clearToast();
    }, [updateUi, clearToast]),
  );

  const mode = focusMode(ui.focusListId, event);
  const focusedList = mode.kind === 'list' ? (event.lists.find((list) => list.id === mode.listId) ?? null) : null;
  const selectedKey = focusedList === null ? ALL_LISTS : focusedList.id;

  const announce = (undo: Undo | null, text: string): void => {
    if (undo !== null) showToast({ text, onUndo: () => actions.undo(undo) });
  };

  const selectList = (key: string): void => {
    if (key === selectedKey && ui.focusListId !== null) return;
    clearToast();
    setWaitingHeaderVisible(false);
    setReorderActive(false);
    updateUi({ focusListId: key, checklistAnchorItemId: null });
  };

  // Stable, because ChecklistList builds its scroll debouncer from it.
  const saveAnchor = useCallback((itemId: string | null) => updateUi({ checklistAnchorItemId: itemId }), [updateUi]);

  const handlers: ItemRowHandlers & { onMove(move: Move): void } = {
    onTap: (item) => {
      lightHaptic();
      announce(actions.toggleDone(item.id), toastText(item.status === 'done' ? 'reopened' : 'done', item));
    },
    onLater: (item) => {
      lightHaptic();
      announce(actions.setStatus(item.id, 'later'), toastText('later', item));
    },
    onRestore: (item) => announce(actions.setStatus(item.id, 'open'), toastText('restored', item)),
    onEdit: (item) => setItemSheet({ open: true, itemId: item.id }),
    onDelete: (item) => announce(actions.deleteItem(item.id), toastText('deleted', item)),
    onMoveStep: (item, dir) => {
      if (focusedList === null) return;
      const move = moveStep(focusedList, item.id, dir, ui.hideDone);
      if (move !== null) handlers.onMove(move);
    },
    onMove: (move) => {
      const item = event.itemsById[move.itemId];
      if (item !== undefined) announce(actions.moveItem(move.itemId, move.toIndex), toastText('moved', item));
    },
  };

  // --- item sheet ---
  const editingItem = itemSheet.itemId === null ? null : (event.itemsById[itemSheet.itemId] ?? null);
  const closeItemSheet = (): void => setItemSheet((s) => ({ ...s, open: false }));
  const saveItem = (draft: ItemDraft): void => {
    closeItemSheet();
    if (editingItem === null) {
      const { itemId, undo } = actions.addItem({ listId: draft.listId, label: draft.label, people: draft.people });
      // Prototype: the new row must be visible, so focus its list and turn Hide done off.
      if (ui.focusListId !== draft.listId) clearToast();
      updateUi({
        focusListId: draft.listId,
        hideDone: false,
        ...(ui.focusListId === draft.listId ? {} : { checklistAnchorItemId: null }),
      });
      const added = store.getSnapshot().event.itemsById[itemId];
      announce(undo, added === undefined ? `Added ${draft.label}` : toastText('added', added));
      return;
    }
    const patch: ItemPatch = {};
    if (draft.label !== editingItem.label) patch.label = draft.label;
    if (draft.people !== editingItem.people) patch.people = draft.people;
    if (draft.listId !== editingItem.listId) patch.listId = draft.listId;
    if (Object.keys(patch).length > 0) announce(actions.editItem(editingItem.id, patch), toastText('saved', editingItem));
  };
  const deleteEditingItem = (): void => {
    closeItemSheet();
    if (editingItem !== null) announce(actions.deleteItem(editingItem.id), toastText('deleted', editingItem));
  };

  // --- list sheet (D15) ---
  const editingList = listSheet.listId === null ? null : (event.lists.find((list) => list.id === listSheet.listId) ?? null);
  const closeListSheet = (): void => setListSheet((s) => ({ ...s, open: false }));
  const saveList = (draft: ListDraft): void => {
    closeListSheet();
    if (editingList === null) {
      const { undo } = actions.addList(draft);
      announce(undo, `Added list ${draft.title}`);
      return;
    }
    announce(actions.editList(editingList.id, draft), `Saved list ${draft.title}`);
  };
  const deleteEditingList = (): void => {
    closeListSheet();
    if (editingList !== null) announce(actions.deleteList(editingList.id), `Deleted list ${editingList.title}`);
  };

  // --- header ---
  let title = 'Checklist';
  let subtitle = `${event.done}/${event.total} done · ${EVENT_SHORT_NAME}`;
  if (focusedList !== null) {
    const seed = isSeedListId(focusedList.id);
    title = seed ? `List ${focusedList.id}` : focusedList.title;
    subtitle = seed ? focusedList.title : `${EVENT_SHORT_NAME} · custom list`;
  }

  const waitingCount = focusedList === null ? 0 : focusedList.waiting.length;
  const showPill = waitingCount > 0 && !waitingHeaderVisible;
  const onPanelLayout = (e: LayoutChangeEvent): void => setPanelHeight(Math.round(e.nativeEvent.layout.height));

  const addShot = (
    <Pressable
      testID="btn-add-shot"
      accessibilityRole="button"
      accessibilityLabel="Add shot"
      onPress={() => setItemSheet({ open: true, itemId: null })}
      style={[styles.addShot, { backgroundColor: t.accent }]}>
      <SymbolView name="plus" tintColor={t.accentInk} size={18} />
      <Text style={[styles.addShotText, { color: t.accentInk }]}>Add shot</Text>
    </Pressable>
  );

  return (
    <View testID="screen-checklist" style={[styles.screen, { backgroundColor: t.bg, paddingTop: insets.top }]}>
      <ScreenHeader title={title} subtitle={subtitle} right={addShot} titleTestID="checklist-title" subtitleTestID="checklist-subtitle" />
      <ErrorBanner />

      {focusedList === null ? (
        <OverviewCards
          event={event}
          onOpen={selectList}
          onEditList={(listId) => setListSheet({ open: true, listId })}
          onNewList={() => setListSheet({ open: true, listId: null })}
        />
      ) : (
        <View style={styles.listArea}>
          <ListMetaHeader list={focusedList} reorderActive={reorderActive} onToggleReorder={() => setReorderActive((on) => !on)} />
          {listMode === 'custom' ? (
            <CustomChecklistList
              key={focusedList.id}
              ref={listRef}
              list={focusedList}
              hideDone={ui.hideDone}
              handlers={handlers}
              onWaitingHeaderVisible={setWaitingHeaderVisible}
            />
          ) : (
            <ChecklistList
              key={focusedList.id}
              ref={listRef}
              list={focusedList}
              hideDone={ui.hideDone}
              screenReader={screenReader}
              storedAnchorId={ui.checklistAnchorItemId}
              reorderActive={REORDER_FALLBACK && reorderActive}
              handlers={handlers}
              onAnchorChange={saveAnchor}
              onWaitingHeaderVisible={setWaitingHeaderVisible}
            />
          )}
        </View>
      )}

      {/* Measured from outside, so the toast and pill anchors follow the panel as it collapses (onLayout fires on every height change). */}
      <View onLayout={onPanelLayout}>
        <FilterPanel label="Lists" collapsed={panelCollapsed} onCollapsedChange={setPanelCollapsed}>
          <View style={styles.panelBody}>
            {mode.kind === 'first-visit' ? (
              <View style={styles.hintRow}>
                <Text testID="overview-hint" style={[styles.hint, { color: t.textMuted }]}>
                  Tap a list to focus it
                </Text>
              </View>
            ) : (
              <ListSwitcher event={event} selected={selectedKey} onSelect={selectList} />
            )}
          </View>
        </FilterPanel>
      </View>

      <WaitingPill
        count={waitingCount}
        visible={showPill}
        bottom={offsets.pillBottom}
        lift={toast.toast === null ? 0 : offsets.pillLift}
        onPress={() => listRef.current?.jumpToWaiting()}
      />
      <UndoToast toast={toast.toast} onDismiss={clearToast} bottom={offsets.toastBottom} />

      <ItemEditSheet
        visible={itemSheet.open && (itemSheet.itemId === null || editingItem !== null)}
        item={editingItem}
        event={event}
        defaultListId={defaultAddListId(mode, event)}
        onCancel={closeItemSheet}
        onSave={saveItem}
        onDelete={deleteEditingItem}
      />
      <ListEditSheet
        visible={listSheet.open && (listSheet.listId === null || editingList !== null)}
        list={editingList}
        onCancel={closeListSheet}
        onSave={saveList}
        onDelete={deleteEditingList}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  listArea: { flex: 1 },
  panelBody: { paddingHorizontal: space.m },
  hintRow: { minHeight: MIN_TARGET, justifyContent: 'center', paddingLeft: space.xs },
  hint: { fontSize: 15 },
  addShot: {
    minHeight: MIN_TARGET,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: radii.chip,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addShotText: { fontSize: 15, fontWeight: '700' },
});
