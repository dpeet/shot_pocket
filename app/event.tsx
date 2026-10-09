// Event screen (Event.dc.html + D8/D11/D12/D14/D22): event summary, sync line, this phone's facts and the whole-event resets.
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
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
import { getEventSeed, pack } from '../src/pack';
import { useAppearanceMode, type AppearanceMode } from '../src/storage/appearanceMode';
import { useChecklistListMode, type ChecklistListMode } from '../src/storage/checklistListMode';
import { useDocs, useUiState } from '../src/storage/useDocs';
import { formatSyncLine, useSyncStatus } from '../src/sync/syncStatus';
import { ErrorBanner } from '../src/ui/ErrorBanner';
import { setStorageBannerPreview, useStorageBannerPreview } from '../src/ui/storageBannerPreview';
import { MIN_TARGET, radii, type Tokens, useTheme } from '../src/ui/theme';
import { UndoToast, useUndoToast } from '../src/ui/UndoToast';

// "Last synced" shows minutes, so a 30 s re-render keeps "14 min ago" honest without a per-second timer.
const CLOCK_TICK_MS = 30_000;
// Read on every render on purpose (a render after a sync event must see the current time); the wrapper keeps the
// react-hooks purity rule from reading that as an accident.
const nowMs = (): number => Date.now();

function Section(props: { title: string; t: Tokens; children: ReactNode }): ReactElement {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionHead, { color: props.t.textMuted }]}>
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

function Card(props: { t: Tokens; children: ReactNode; padded?: boolean }): ReactElement {
  return (
    <View style={[styles.card, props.padded === false ? null : styles.cardPadded, { backgroundColor: props.t.surface }]}>
      {props.children}
    </View>
  );
}

function Row(props: { label: string; t: Tokens; last?: boolean; children: ReactNode }): ReactElement {
  return (
    <View style={[styles.row, props.last ? null : { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: props.t.hairline }]}>
      <Text style={[styles.rowLabel, { color: props.t.textMuted }]}>{props.label}</Text>
      <View style={styles.rowValue}>{props.children}</View>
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

/** A10: this phone is a hollow ring with a muted letter; the other phone is a filled disc with a bright letter. */
function Disc(props: { letter: string; self: boolean; t: Tokens; testID: string }): ReactElement {
  const { t } = props;
  return (
    <View
      testID={props.testID}
      style={[styles.disc, props.self ? { borderWidth: 1, borderColor: t.ringIdle } : { backgroundColor: t.line }]}>
      <Text style={[styles.discLetter, { color: props.self ? t.textMuted : t.text }]}>{props.letter}</Text>
    </View>
  );
}

/** Two-segment control; each segment is a button so Maestro and VoiceOver reach it, with `selected` carrying the state. */
function ListModeToggle(props: { mode: ChecklistListMode; onChange(mode: ChecklistListMode): void; t: Tokens }): ReactElement {
  const { mode, onChange, t } = props;
  const segment = (value: ChecklistListMode, label: string): ReactElement => {
    const selected = mode === value;
    return (
      <Pressable
        testID={`checklist-list-${value}`}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => onChange(value)}
        style={[styles.segment, selected ? { backgroundColor: t.accent } : null]}>
        <Text style={[styles.segmentText, { color: selected ? t.accentInk : t.text }]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.segments, { backgroundColor: t.raised }]}>
      {segment('custom', 'Custom')}
      {segment('native', 'Native')}
    </View>
  );
}

/** Three-segment control with the same look as ListModeToggle; three labels are wider than the row's value slot allows at 80 pt each, hence the tighter minWidth. */
function AppearanceToggle(props: { mode: AppearanceMode; onChange(mode: AppearanceMode): void; t: Tokens }): ReactElement {
  const { mode, onChange, t } = props;
  const segment = (value: AppearanceMode, label: string): ReactElement => {
    const selected = mode === value;
    return (
      <Pressable
        testID={`appearance-${value}`}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => onChange(value)}
        style={[styles.segment, styles.segmentThree, selected ? { backgroundColor: t.accent } : null]}>
        <Text style={[styles.segmentText, { color: selected ? t.accentInk : t.text }]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.segments, { backgroundColor: t.raised }]}>
      {segment('system', 'System')}
      {segment('light', 'Light')}
      {segment('dark', 'Dark')}
    </View>
  );
}

/** The tab screens read `hideUsed` / `hideDone` from the same UiState, so flipping one here takes effect on that tab at once. */
function SwitchRow(props: { label: string; testID: string; value: boolean; onChange(value: boolean): void; t: Tokens; last?: boolean }): ReactElement {
  const { t } = props;
  return (
    <Row label={props.label} t={t} last={props.last}>
      <Switch
        testID={props.testID}
        accessibilityLabel={props.label}
        value={props.value}
        onValueChange={props.onChange}
        trackColor={{ true: t.accent, false: t.line }}
        ios_backgroundColor={t.line}
        // RN's iOS Switch defaults to alignSelf flex-start, which overrides the row's alignItems.
        style={styles.switch}
      />
    </Row>
  );
}

export default function EventScreen(): ReactElement {
  const insets = useSafeAreaInsets();
  const { t, scheme } = useTheme();
  const { deviceId, eventId, eventDoc, posesDoc, event, health, actions } = useDocs();
  const syncStatus = useSyncStatus();
  const [listMode, setListMode] = useChecklistListMode();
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
          <Section title="Event" t={t}>
            <Card t={t}>
              <Text style={[styles.eventName, { color: t.text }]}>{seed.name}</Text>
              <Text testID="event-summary" style={[styles.eventSummary, { color: t.textMuted }]}>
                {summaryLine(seed, event, usedInPackCount(event.usedPoseIds, pack.manifest))}
              </Text>
            </Card>
          </Section>

          <Section title="Sync" t={t}>
            <Card t={t}>
              <Row label="Shared with" t={t}>
                {partner === null ? (
                  <Text testID="event-shared-with" style={[styles.value, { color: t.textMuted }]}>
                    No other phone yet
                  </Text>
                ) : (
                  <>
                    <Disc letter={partner.initial} self={false} t={t} testID="event-shared-with-disc" />
                    <Text testID="event-shared-with" style={[styles.value, { color: t.text }]}>
                      {partner.name}
                    </Text>
                  </>
                )}
              </Row>
              <Row label="Last synced" t={t} last>
                <Text
                  testID="event-last-synced"
                  style={[styles.value, styles.valueRight, styles.tabular, { color: syncLine.tone === 'danger' ? t.danger : t.text }]}>
                  {syncLine.text}
                </Text>
              </Row>
            </Card>
            <Caption t={t}>Syncs on its own whenever this phone has signal. Nothing to press.</Caption>
          </Section>

          <Section title="Display" t={t}>
            <Card t={t}>
              <Row label="Appearance" t={t}>
                <AppearanceToggle mode={appearance} onChange={setAppearance} t={t} />
              </Row>
              <SwitchRow label="Hide used poses" testID="setting-hide-used" value={ui.hideUsed} onChange={(hideUsed) => updateUi({ hideUsed })} t={t} />
              <SwitchRow label="Hide done shots" testID="setting-hide-done" value={ui.hideDone} onChange={(hideDone) => updateUi({ hideDone })} t={t} last />
            </Card>
            <Caption t={t}>Applies to this phone only.</Caption>
          </Section>

          <Section title="On this phone" t={t}>
            <Card t={t}>
              <Row label="This phone" t={t}>
                <Disc letter={named ? ownName.charAt(0).toUpperCase() : '?'} self t={t} testID="event-device-disc" />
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
              </Row>
              <Row label="Pose pack" t={t}>
                <Text testID="event-pack" style={[styles.value, { color: t.text }]}>
                  {`${stats.poses} poses · ${stats.tagged} tagged`}
                </Text>
              </Row>
              <Row label="Pack built" t={t}>
                <Text testID="event-pack-built" style={[styles.value, { color: t.text }]}>
                  {formatBuiltAt(pack.manifest.builtAt)}
                </Text>
              </Row>
              <Row label="Saving" t={t}>
                <Text
                  testID="event-saving"
                  style={[styles.value, health.ok ? { color: t.text } : { color: t.danger, fontWeight: '600' }]}>
                  {health.ok ? 'OK' : 'Failing'}
                </Text>
              </Row>
              <Row label="App build" t={t} last>
                <Text testID="event-app-build" style={[styles.value, styles.tabular, { color: t.text }]}>
                  {appBuild}
                </Text>
              </Row>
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

          <Section title="Reset" t={t}>
            <Card t={t} padded={false}>
              <Pressable
                testID="btn-clear-used"
                accessibilityRole="button"
                onPress={askClearUsed}
                style={[styles.resetRow, { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: t.hairline }]}>
                <Text style={[styles.resetLabel, { color: t.danger }]}>Clear used poses</Text>
              </Pressable>
              <Pressable testID="btn-reset-checklist" accessibilityRole="button" onPress={askResetChecklist} style={styles.resetRow}>
                <Text style={[styles.resetLabel, { color: t.danger }]}>Reset checklist to original</Text>
              </Pressable>
            </Card>
          </Section>

          {/* Below Reset, not in "On this phone", because a row there pushes the Reset rows under the fold and the Event flows tap them unscrolled. */}
          <Section title="Experimental" t={t}>
            <Card t={t}>
              <Row label="Checklist list" t={t}>
                <ListModeToggle mode={listMode} onChange={setListMode} t={t} />
              </Row>
              <SwitchRow label="Preview storage banner" testID="setting-preview-banner" value={previewBanner} onChange={setStorageBannerPreview} t={t} last />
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
  sectionHead: { marginHorizontal: 4, fontSize: 13, lineHeight: 16, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { borderRadius: radii.card, overflow: 'hidden' },
  cardPadded: { paddingHorizontal: 16, paddingVertical: 4 },
  eventName: { fontSize: 17, lineHeight: 22, fontWeight: '600', paddingTop: 8 },
  eventSummary: { fontSize: 15, lineHeight: 20, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 12 },
  rowLabel: { fontSize: 15 },
  rowValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  value: { fontSize: 15 },
  valueRight: { flexShrink: 1, textAlign: 'right' },
  tabular: { fontVariant: ['tabular-nums'] },
  switch: { alignSelf: 'center' },
  nameInput: { flex: 1, minHeight: MIN_TARGET, textAlign: 'right' },
  disc: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  discLetter: { fontSize: 11, fontWeight: '700' },
  segments: { flexDirection: 'row', borderRadius: radii.chip, padding: 2 },
  segment: { minHeight: MIN_TARGET, minWidth: 80, paddingHorizontal: 14, borderRadius: radii.chip - 2, alignItems: 'center', justifyContent: 'center' },
  segmentThree: { minWidth: 0, paddingHorizontal: 10 },
  segmentText: { fontSize: 15, fontWeight: '600' },
  caption: { marginHorizontal: 4, fontSize: 13, lineHeight: 18 },
  resetRow: { minHeight: 52, paddingHorizontal: 16, justifyContent: 'center' },
  resetLabel: { fontSize: 17 },
});
