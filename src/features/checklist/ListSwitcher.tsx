// Bottom-anchored segmented control "All · A · B · C · X" with each list's done/total. Hide done lives on the Event screen.
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { EventView } from '../../domain/eventDoc';
import { radii, space, useTheme } from '../../ui/theme';
import { switcherSegments } from './checklistActions';

export function ListSwitcher(props: {
  event: EventView;
  /** `ALL_LISTS` or a list id. */
  selected: string;
  onSelect(key: string): void;
}): ReactElement {
  const { t } = useTheme();
  const segments = switcherSegments(props.event, props.selected);
  return (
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
  );
}

const styles = StyleSheet.create({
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
});
