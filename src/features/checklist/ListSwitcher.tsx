// Bottom-anchored segmented control "All · A · B · C · X" with each list's done/total, and Hide done directly below it.
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { EventView } from '../../domain/eventDoc';
import { MIN_TARGET, radii, space, useTheme } from '../../ui/theme';
import { switcherSegments } from './checklistActions';

export function ListSwitcher(props: {
  event: EventView;
  /** `ALL_LISTS` or a list id. */
  selected: string;
  onSelect(key: string): void;
  /** Hide done applies to the focused list only, so the row is hidden on the overview. */
  showHideDone: boolean;
  hideDone: boolean;
  onHideDoneChange(next: boolean): void;
}): ReactElement {
  const { t } = useTheme();
  const segments = switcherSegments(props.event, props.selected);
  return (
    <View style={styles.wrap}>
      <View accessibilityRole="tablist" accessibilityLabel="Switch list" style={[styles.group, { backgroundColor: t.bg }]}>
        {segments.map((segment) => {
          const isAll = segment.label === 'All';
          return (
            <Pressable
              key={segment.key}
              testID={isAll ? 'switcher-all' : `switcher-${segment.key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: segment.selected }}
              accessibilityLabel={`${isAll ? 'All lists overview' : `List ${segment.label}`}, ${segment.count} done`}
              onPress={() => props.onSelect(segment.key)}
              style={[styles.segment, { backgroundColor: segment.selected ? t.accent : 'transparent' }]}>
              <Text style={[styles.label, { color: segment.selected ? t.accentInk : t.text }]}>{segment.label}</Text>
              <Text style={[styles.count, { color: segment.selected ? t.accentInk : t.textMuted }]}>{segment.count}</Text>
            </Pressable>
          );
        })}
      </View>
      {props.showHideDone ? (
        <View style={styles.hideRow}>
          <Switch
            testID="toggle-hide-done"
            accessibilityLabel="Hide done"
            value={props.hideDone}
            onValueChange={props.onHideDoneChange}
            trackColor={{ false: t.line, true: t.accent }}
            style={styles.switch}
          />
          <Pressable accessible={false} onPress={() => props.onHideDoneChange(!props.hideDone)} style={styles.hideLabelHit}>
            <Text style={[styles.hideLabel, { color: t.text }]}>Hide done</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  group: { flexDirection: 'row', gap: space.xs, padding: space.xs, borderRadius: radii.card },
  segment: {
    flex: 1,
    minHeight: 52,
    borderRadius: radii.tile,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  label: { fontSize: 17, lineHeight: 20, fontWeight: '700' },
  count: { fontSize: 12, lineHeight: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  hideRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: MIN_TARGET, paddingLeft: space.xs },
  // RN's iOS Switch defaults to alignSelf flex-start, which overrides the row's alignItems and pins it to the row top.
  switch: { alignSelf: 'center' },
  hideLabel: { fontSize: 15 },
  hideLabelHit: { minHeight: MIN_TARGET, justifyContent: 'center', paddingRight: space.m },
});
