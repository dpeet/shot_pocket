// The Event screen's grouped card: an L1 surface (radius 14, no border, the surface shadow) holding rows of four kinds:
// value (label left, content right), segmented (a value row at 56 pt to make room for the segmented control), switch and button.
// Dividers are an inset hairline under every row but the last.
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Switch, Text, View, type ViewProps } from 'react-native';
import { Press } from './Press';
import { radii, useTheme } from './theme';

const ROW_HEIGHT = 52;
const TALL_ROW_HEIGHT = 56;
const ROW_INSET = 16;

export function Card(props: ViewProps & { padded?: boolean; children: ReactNode }): ReactElement {
  const { t } = useTheme();
  const { padded = false, style, ...rest } = props;
  return <View {...rest} style={[styles.card, padded ? styles.padded : null, { backgroundColor: t.surface, boxShadow: t.shadowSurface }, style]} />;
}

function Divider(): ReactElement {
  const { t } = useTheme();
  return <View style={[styles.divider, { backgroundColor: t.hairline }]} />;
}

/** A label-and-content row; the content slot is right-aligned. `tall` is for a row that holds a segmented control. */
export function CardRow(props: { label: string; last?: boolean; tall?: boolean; testID?: string; children: ReactNode }): ReactElement {
  const { t } = useTheme();
  return (
    <>
      <View testID={props.testID} style={[styles.row, { minHeight: props.tall === true ? TALL_ROW_HEIGHT : ROW_HEIGHT }]}>
        <Text style={[styles.label, { color: t.textMuted }]}>{props.label}</Text>
        <View style={styles.slot}>{props.children}</View>
      </View>
      {props.last === true ? null : <Divider />}
    </>
  );
}

/** The tab screens read `hideUsed` / `hideDone` from the same UiState, so flipping one here takes effect on that tab at once. */
export function CardSwitchRow(props: { label: string; testID: string; value: boolean; onChange(value: boolean): void; last?: boolean }): ReactElement {
  const { t } = useTheme();
  return (
    <CardRow label={props.label} last={props.last}>
      <Switch
        testID={props.testID}
        accessibilityLabel={props.label}
        value={props.value}
        onValueChange={props.onChange}
        // iOS paints the off track from `ios_backgroundColor` (RN's `trackColor.false` only tints the switch's border), so both take `line`, the step
        // that reads against the card on light; `fill` (the first design-pass value) sat too close to the card.
        trackColor={{ true: t.accent, false: t.line }}
        ios_backgroundColor={t.line}
        // RN's iOS Switch defaults to alignSelf flex-start, which overrides the row's alignItems.
        style={styles.switch}
      />
    </CardRow>
  );
}

/** A full-width tappable row whose label is the action (the Reset rows). */
export function CardButtonRow(props: { label: string; testID: string; tone: 'danger' | 'accent'; onPress(): void; last?: boolean }): ReactElement {
  const { t } = useTheme();
  return (
    <>
      <Press testID={props.testID} accessibilityRole="button" onPress={props.onPress} feedback="surface" style={[styles.row, styles.buttonRow, { minHeight: ROW_HEIGHT }]}>
        <Text style={[styles.buttonLabel, { color: props.tone === 'danger' ? t.danger : t.accentText }]}>{props.label}</Text>
      </Press>
      {props.last === true ? null : <Divider />}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.card, overflow: 'hidden' },
  padded: { paddingHorizontal: 16, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: ROW_INSET, gap: 12 },
  buttonRow: { justifyContent: 'flex-start' },
  label: { fontSize: 15 },
  slot: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  switch: { alignSelf: 'center' },
  divider: { height: StyleSheet.hairlineWidth * 2, marginLeft: ROW_INSET },
  buttonLabel: { fontSize: 17 },
});
