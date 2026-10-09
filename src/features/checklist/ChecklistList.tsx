// The focused list: a native SwiftUI List (via @expo/ui) with the active section, then the Waiting section.
// Reorder is `List.ForEach onMove` (G4, long-press drag); Waiting has no onMove so a drag cannot cross into it.
import { Host, Image, List, Section, Text, HStack, useNativeState } from '@expo/ui/swift-ui';
import {
  accessibilityIdentifier,
  background,
  environment,
  font,
  foregroundStyle,
  id,
  listStyle,
  onAppear,
  onDisappear,
  padding,
  scrollContentBackground,
  scrollPosition,
  scrollTargetLayout,
} from '@expo/ui/swift-ui/modifiers';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type Ref } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import type { ListView } from '../../domain/eventDoc';
import { useTheme } from '../../ui/theme';
import { mapMove, visibleActive, type Move } from './checklistActions';
import { ItemRow, type ItemRowHandlers } from './ItemRow';

export const WAITING_HEADER_ID = 'waiting-header';
/** D13/R2: the debounce keeps scroll chatter from writing the kv on every frame. */
const ANCHOR_DEBOUNCE_MS = 300;

/** Trailing-edge debounce of the scroll position; the waiting header is a jump target, not a row to restore to. */
function createDebouncer(write: (itemId: string | null) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const push = (itemId: string | null): void => {
    if (itemId === WAITING_HEADER_ID) return;
    cancel();
    timer = setTimeout(() => {
      timer = null;
      write(itemId);
    }, ms);
  };
  return { push, cancel };
}

export type ChecklistListHandle = { jumpToWaiting(): void };

export function ChecklistList(props: {
  list: ListView;
  hideDone: boolean;
  screenReader: boolean;
  /** The persisted `checklistAnchorItemId`; honoured on mount only if that row is rendered (G6). */
  storedAnchorId: string | null;
  /** The G4 Reorder fallback (editMode); always false unless REORDER_FALLBACK is on. */
  reorderActive: boolean;
  handlers: ItemRowHandlers & { onMove(move: Move): void };
  onAnchorChange(itemId: string | null): void;
  onWaitingHeaderVisible(visible: boolean): void;
  ref?: Ref<ChecklistListHandle>;
}): ReactElement {
  const { list, hideDone, screenReader, storedAnchorId, reorderActive, handlers, onAnchorChange, onWaitingHeaderVisible, ref } = props;
  const { t, scheme } = useTheme();
  const visible = visibleActive(list, hideDone);

  // G6: a stored anchor that is tombstoned, moved to another list or hidden by Hide done starts at the top and is cleared.
  const [initialAnchor] = useState<string | null>(() =>
    storedAnchorId !== null && [...visible, ...list.waiting].some((item) => item.id === storedAnchorId) ? storedAnchorId : null,
  );
  const anchorState = useNativeState<string | null>(initialAnchor);
  const checkedStored = useRef(false);
  useEffect(() => {
    if (checkedStored.current) return;
    checkedStored.current = true;
    if (storedAnchorId !== null && initialAnchor === null) onAnchorChange(null);
  }, [storedAnchorId, initialAnchor, onAnchorChange]);

  useImperativeHandle(ref, () => ({ jumpToWaiting: () => anchorState.set(WAITING_HEADER_ID) }), [anchorState]);

  const debouncer = useMemo(() => createDebouncer(onAnchorChange, ANCHOR_DEBOUNCE_MS), [onAnchorChange]);
  useEffect(() => () => debouncer.cancel(), [debouncer]);

  if (visible.length === 0 && list.waiting.length === 0) {
    return (
      <View testID="list-empty" style={styles.empty}>
        <RNText style={[styles.emptyText, { color: t.textMuted }]}>
          {list.total === 0 ? 'No shots yet. Tap Add shot.' : 'All done. Turn off Hide done shots on the Event screen (gear) to see them.'}
        </RNText>
      </View>
    );
  }

  const onMove = (sourceIndices: number[], destination: number): void => {
    const move = mapMove(list, visible.map((item) => item.id), sourceIndices, destination);
    if (move !== null) handlers.onMove(move);
  };

  return (
    <Host style={styles.host} colorScheme={scheme}>
      <List
        modifiers={[
          listStyle('plain'),
          scrollContentBackground('hidden'),
          background(t.bg),
          scrollPosition(anchorState, { anchor: 'top', onChange: debouncer.push }),
          ...(reorderActive ? [environment({ key: 'editMode', value: 'active' })] : []),
        ]}>
        <Section>
          <List.ForEach onMove={onMove} modifiers={[scrollTargetLayout()]}>
            {visible.map((item) => (
              <ItemRow key={item.id} item={item} section="active" screenReader={screenReader} handlers={handlers} />
            ))}
          </List.ForEach>
        </Section>
        {list.waiting.length > 0 ? (
          <Section
            header={
              <HStack
                spacing={8}
                alignment="center"
                modifiers={[
                  padding({ top: 10, bottom: 8, leading: 4 }),
                  accessibilityIdentifier(WAITING_HEADER_ID),
                  id(WAITING_HEADER_ID),
                  onAppear(() => onWaitingHeaderVisible(true)),
                  onDisappear(() => onWaitingHeaderVisible(false)),
                ]}>
                <Image systemName="clock" size={14} color={t.later} />
                <Text modifiers={[font({ textStyle: 'footnote', weight: 'bold' }), foregroundStyle(t.later)]}>
                  {`WAITING · ${list.waiting.length}`}
                </Text>
              </HStack>
            }>
            <List.ForEach modifiers={[scrollTargetLayout()]}>
              {list.waiting.map((item) => (
                <ItemRow key={item.id} item={item} section="waiting" screenReader={screenReader} handlers={handlers} />
              ))}
            </List.ForEach>
          </Section>
        ) : null}
      </List>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', paddingTop: 48, paddingHorizontal: 32 },
  emptyText: { fontSize: 15, textAlign: 'center' },
});
