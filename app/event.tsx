// Event screen (Event.dc.html + D8/D11/D12/D14/D22): event summary, sync line, this phone's facts and the whole-event resets.
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ActionSheetIOS, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEVICE_NAME_MAX,
  appBuildLabel,
  formatBuiltAt,
  normalizeDeviceName,
  packStats,
  pairedDevice,
  poseCount,
  resetCopy,
  summaryLine,
  usedInPackCount,
} from '../src/features/event/eventModel';
import { orderedIds } from '../src/domain/poseOrder';
import { getEventSeed, pack } from '../src/pack';
import { useAppearanceMode, type AppearanceMode } from '../src/storage/appearanceMode';
import { useChecklistListMode, type ChecklistListMode } from '../src/storage/checklistListMode';
import { usePoseDragMode } from '../src/storage/poseDragMode';
import { usePoseOrder } from '../src/storage/poseOrderStore';
import { useDocs, useUiState } from '../src/storage/useDocs';
import { formatSyncLine, useSyncStatus } from '../src/sync/syncStatus';
import { Card, CardButtonRow, CardRow, CardSwitchRow } from '../src/ui/Card';
import { ErrorBanner } from '../src/ui/ErrorBanner';
import { SectionLabel } from '../src/ui/SectionLabel';
import { Segmented, type SegmentOption } from '../src/ui/Segmented';
import { setStorageBannerPreview, useStorageBannerPreview } from '../src/ui/storageBannerPreview';
import { WhoDisc } from '../src/ui/WhoDisc';
import { MIN_TARGET, type Tokens, useTheme } from '../src/ui/theme';
import { UndoToast, useUndoToast } from '../src/ui/UndoToast';

// "Last synced" shows minutes, so a 30 s re-render keeps "14 min ago" honest without a per-second timer.
const CLOCK_TICK_MS = 30_000;
// Read on every render on purpose (a render after a sync event must see the current time); the wrapper keeps the
// react-hooks purity rule from reading that as an accident.
const nowMs = (): number => Date.now();

const APPEARANCE_OPTIONS: readonly SegmentOption<AppearanceMode>[] = [
  { value: 'system', label: 'System', testID: 'appearance-system' },
  { value: 'light', label: 'Light', testID: 'appearance-light' },
  { value: 'dark', label: 'Dark', testID: 'appearance-dark' },
];
const LIST_MODE_OPTIONS: readonly SegmentOption<ChecklistListMode>[] = [
  { value: 'custom', label: 'Custom', testID: 'checklist-list-custom' },
  { value: 'native', label: 'Native', testID: 'checklist-list-native' },
];

function Section(props: { title: string; children: ReactNode }): ReactElement {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <SectionLabel header>{props.title}</SectionLabel>
      </View>
      {props.children}
    </View>
  );
}

function Caption(props: { t: Tokens; testID?: string; color?: string; children: ReactNode }): ReactElement {
  return (
    <Text testID={props.testID} style={[styles.caption, { color: props.color ?? props.t.textMuted }]}>
      {props.children}
    </Text>
  );
}

export default function EventScreen(): ReactElement {
  const insets = useSafeAreaInsets();
  const { t, scheme } = useTheme();
  const { deviceId, eventId, eventDoc, posesDoc, event, health, actions } = useDocs();
  const syncStatus = useSyncStatus();
  const [listMode, setListMode] = useChecklistListMode();
  const [poseDrag, setPoseDrag] = usePoseDragMode();
  const [poseOrder, setPoseOrder] = usePoseOrder();
  const [appearance, setAppearance] = useAppearanceMode();
  const [ui, updateUi] = useUiState();
  const previewBanner = useStorageBannerPreview();
  const toast = useUndoToast();
  const seed = getEventSeed(eventId);

  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  const syncLine = formatSyncLine(syncStatus, nowMs());

  const partner = pairedDevice(eventDoc, event, deviceId);
  const stats = packStats(pack, posesDoc);
  const ownName = event.deviceNames[deviceId]?.trim() ?? '';
  const named = ownName !== '';
  // Version only: expo.version is the visible counter (0.0.N), and showing ios.buildNumber too would be a second, confusing number.
  const appBuild = appBuildLabel(Constants.expoConfig?.version);

  // null = not editing, so the field shows the stored name and a remote or undo change shows through.
  const [draft, setDraft] = useState<string | null>(null);
  const saveName = (): void => {
    if (draft === null) return;
    setDraft(null);
    const name = normalizeDeviceName(draft);
    if (name === null || name === ownName) return;
    const undo = actions.setDeviceName(name);
    if (undo !== null) toast.show({ text: 'Name saved', onUndo: () => actions.undo(undo) });
  };

  // D11: a native sheet is accessible and Maestro-tappable; the destructive label is system red, not the danger token.
  const confirm = (copy: { title: string; message: string; action: string }, onConfirm: () => void): void => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: copy.title,
        message: copy.message,
        options: [copy.action, 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
        tintColor: t.accent,
        userInterfaceStyle: scheme,
      },
      (index) => {
        if (index === 0) onConfirm();
      },
    );
  };

  const askClearUsed = (): void => {
    const n = usedInPackCount(event.usedPoseIds, pack.manifest);
    if (n === 0) {
      toast.show({ text: 'No used poses to clear' });
      return;
    }
    confirm(resetCopy('used', n), () => {
      const undo = actions.clearUsedPoses();
      if (undo !== null) toast.show({ text: `Cleared used marks on ${poseCount(n)}`, onUndo: () => actions.undo(undo) });
    });
  };

  // The order is this phone's own (never synced), so Undo restores the order store and the shuffle seed directly, not through the docs undo stack.
  const askResetPoseOrder = (): void => {
    // A stored order equal to the pack order (e.g. dragged back) is also the original.
    const manifestIds = pack.manifest.images.map((image) => image.id);
    const isOriginal = orderedIds(manifestIds, poseOrder).every((id, i) => id === manifestIds[i]);
    if (isOriginal && ui.shuffleSeed === 0) {
      toast.show({ text: 'Pose order is already the original' });
      return;
    }
    confirm(resetCopy('poseOrder', 0), () => {
      const previousOrder = poseOrder;
      const previousSeed = ui.shuffleSeed;
      setPoseOrder([]);
      updateUi({ shuffleSeed: 0 });
      toast.show({
        text: 'Pose order reset',
        onUndo: () => {
          setPoseOrder(previousOrder);
          updateUi({ shuffleSeed: previousSeed });
        },
      });
    });
  };

  const askResetChecklist = (): void => {
    confirm(resetCopy('checklist', seed.items.length), () => {
      const undo = actions.resetChecklist();
      if (undo !== null) toast.show({ text: 'Checklist reset', onUndo: () => actions.undo(undo) });
    });
  };

  return (
    <View testID="screen-event" style={[styles.screen, { backgroundColor: t.bg }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Event',
          headerBackTitle: 'Back',
          headerTintColor: t.accent,
          headerStyle: { backgroundColor: t.bg },
          headerTitleStyle: { color: t.text },
          headerShadowVisible: false,
        }}
      />
      <ScrollView
        style={styles.scroll}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        <ErrorBanner />
        <View style={styles.sections}>
          <Section title="Event">
            <Card padded>
              <Text style={[styles.eventName, { color: t.text }]}>{seed.name}</Text>
              <Text testID="event-summary" style={[styles.eventSummary, { color: t.textMuted }]}>
                {summaryLine(seed, event, usedInPackCount(event.usedPoseIds, pack.manifest))}
              </Text>
            </Card>
          </Section>

          <Section title="Sync">
            <Card>
              <CardRow label="Shared with">
                {partner === null ? (
                  <Text testID="event-shared-with" style={[styles.value, { color: t.textMuted }]}>
                    No other phone yet
                  </Text>
                ) : (
                  <>
                    <WhoDisc letter={partner.initial} self={false} testID="event-shared-with-disc" />
                    <Text testID="event-shared-with" style={[styles.value, { color: t.text }]}>
                      {partner.name}
                    </Text>
                  </>
                )}
              </CardRow>
              <CardRow label="Last synced" last>
                <Text
                  testID="event-last-synced"
                  style={[styles.value, styles.valueRight, styles.tabular, { color: syncLine.tone === 'danger' ? t.danger : t.text }]}>
                  {syncLine.text}
                </Text>
              </CardRow>
            </Card>
            <Caption t={t}>Syncs on its own whenever this phone has signal. Nothing to press.</Caption>
          </Section>

          <Section title="Display">
            <Card>
              <CardRow label="Appearance" tall>
                <Segmented options={APPEARANCE_OPTIONS} value={appearance} onChange={setAppearance} />
              </CardRow>
              <CardSwitchRow label="Hide used poses" testID="setting-hide-used" value={ui.hideUsed} onChange={(hideUsed) => updateUi({ hideUsed })} />
              <CardSwitchRow label="Hide done shots" testID="setting-hide-done" value={ui.hideDone} onChange={(hideDone) => updateUi({ hideDone })} last />
            </Card>
            <Caption t={t}>Applies to this phone only.</Caption>
          </Section>

          <Section title="On this phone">
            <Card>
              <CardRow label="This phone">
                <WhoDisc letter={named ? ownName.charAt(0).toUpperCase() : '?'} self testID="event-device-disc" />
                <TextInput
                  testID="event-device-name"
                  accessibilityLabel="This phone’s name"
                  value={draft ?? ownName}
                  onChangeText={setDraft}
                  onSubmitEditing={saveName}
                  onBlur={saveName}
                  placeholder="e.g. Devon’s iPhone"
                  placeholderTextColor={t.textMuted}
                  maxLength={DEVICE_NAME_MAX}
                  returnKeyType="done"
                  autoCorrect={false}
                  selectionColor={t.accent}
                  style={[styles.value, styles.nameInput, { color: t.text }]}
                />
              </CardRow>
              <CardRow label="Pose pack">
                <Text testID="event-pack" style={[styles.value, { color: t.text }]}>
                  {`${stats.poses} poses · ${stats.tagged} tagged`}
                </Text>
              </CardRow>
              <CardRow label="Pack built">
                <Text testID="event-pack-built" style={[styles.value, { color: t.text }]}>
                  {formatBuiltAt(pack.manifest.builtAt)}
                </Text>
              </CardRow>
              <CardRow label="Saving">
                <Text
                  testID="event-saving"
                  style={[styles.value, health.ok ? { color: t.text } : { color: t.danger, fontWeight: '600' }]}>
                  {health.ok ? 'OK' : 'Failing'}
                </Text>
              </CardRow>
              <CardRow label="App build" last>
                <Text testID="event-app-build" style={[styles.value, styles.tabular, { color: t.text }]}>
                  {appBuild}
                </Text>
              </CardRow>
            </Card>
            {named ? null : (
              <Caption t={t} testID="event-name-hint" color={t.accentText}>
                Name this phone so the other phone sees who checked.
              </Caption>
            )}
            <Caption t={t} testID="event-device-id">{`Device ${deviceId}`}</Caption>
            {health.failures.map((failure) => (
              <Caption key={`${failure.kind}:${failure.key}`} t={t} testID="event-failure" color={t.danger}>
                {`${failure.kind} · ${failure.key}`}
              </Caption>
            ))}
          </Section>

          <Section title="Reset">
            <Card>
              <CardButtonRow label="Clear used poses" testID="btn-clear-used" tone="danger" onPress={askClearUsed} />
              <CardButtonRow label="Reset pose order to original" testID="btn-reset-pose-order" tone="danger" onPress={askResetPoseOrder} />
              <CardButtonRow label="Reset checklist to original" testID="btn-reset-checklist" tone="danger" onPress={askResetChecklist} last />
            </Card>
          </Section>

          <Section title="Experimental">
            <Card>
              <CardRow label="Checklist list" tall>
                <Segmented options={LIST_MODE_OPTIONS} value={listMode} onChange={setListMode} />
              </CardRow>
              <CardSwitchRow label="Drag to reorder poses" testID="setting-pose-drag" value={poseDrag} onChange={setPoseDrag} />
              <CardSwitchRow label="Preview storage banner" testID="setting-preview-banner" value={previewBanner} onChange={setStorageBannerPreview} last />
            </Card>
          </Section>
        </View>
      </ScrollView>
      <UndoToast toast={toast.toast} onDismiss={toast.clear} bottom={insets.bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  sections: { paddingHorizontal: 16, paddingTop: 8, gap: 24 },
  section: { gap: 8 },
  sectionHead: { marginHorizontal: 4 },
  eventName: { fontSize: 17, lineHeight: 22, fontWeight: '600', paddingTop: 8 },
  eventSummary: { fontSize: 15, lineHeight: 20, paddingBottom: 8 },
  value: { fontSize: 15 },
  valueRight: { flexShrink: 1, textAlign: 'right' },
  tabular: { fontVariant: ['tabular-nums'] },
  nameInput: { flex: 1, minHeight: MIN_TARGET, textAlign: 'right' },
  caption: { marginHorizontal: 4, fontSize: 13, lineHeight: 18 },
});
