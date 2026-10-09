// The one segmented control (S1): Event's Appearance and Checklist-list rows, the item sheet's list picker and, as the `tall` variant with a count line, the list switcher.
// Standard: a 36 pt `fill` track drawn behind 32 pt segments, each segment's Pressable a transparent 44 pt target, because the row's 56 pt is the only space
// for a 44 pt target around a 36 pt track. The target is a laid-out child that overflows the track (a child that overflows its parent still receives touches on
// Fabric; `hitSlop` does not), so the track is a separate absolute layer behind it. Pressed state is instant here (the pill is a child of the target).
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { radii, useTheme } from './theme';

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  testID: string;
  /** Tall variant only: the second line (a done count). */
  count?: string;
  accessibilityLabel?: string;
};

export const TRACK_HEIGHT = 36;
export const SEGMENT_VISIBLE_HEIGHT = 32;
export const SEGMENT_HIT_HEIGHT = 44;
const TRACK_RADIUS = 11;
const SEGMENT_RADIUS = 9;
const TRACK_INSET = (SEGMENT_HIT_HEIGHT - TRACK_HEIGHT) / 2;
const TRACK_PADDING = 2;

export function Segmented<T extends string>(props: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange(value: T): void;
  /** Two-line segments (label over count) in a taller track, for the list switcher. */
  tall?: boolean;
  /** Stretch the segments across the available width instead of sizing them to their labels. */
  fill?: boolean;
  accessibilityLabel?: string;
}): ReactElement {
  const { t } = useTheme();
  const { options, value, onChange, tall = false, fill = false } = props;
  return (
    <View
      accessibilityRole={tall ? 'tablist' : 'radiogroup'}
      accessibilityLabel={props.accessibilityLabel}
      style={tall ? [styles.tallTrack, { backgroundColor: t.fill }] : [styles.row, fill ? styles.rowFill : null]}>
      {tall ? null : <View style={[styles.track, { backgroundColor: t.fill }]} />}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            accessibilityRole={tall ? 'tab' : 'radio'}
            accessibilityState={tall ? { selected } : { checked: selected, selected }}
            accessibilityLabel={option.accessibilityLabel}
            onPress={() => onChange(option.value)}
            style={tall ? styles.tallTarget : [styles.target, fill ? styles.targetFill : null]}>
            {({ pressed }) => (
              <View
                style={[
                  tall ? styles.tallPill : styles.pill,
                  { backgroundColor: selected ? t.accent : pressed ? t.pressed : 'transparent', opacity: selected && pressed ? 0.85 : 1 },
                ]}>
                <Text style={[tall ? styles.tallLabel : styles.label, { color: selected ? t.accentInk : t.text }]}>{option.label}</Text>
                {tall && option.count !== undefined ? (
                  <Text style={[styles.count, { color: selected ? t.accentInk : t.text }]}>{option.count}</Text>
                ) : null}
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', height: SEGMENT_HIT_HEIGHT, paddingHorizontal: TRACK_PADDING },
  rowFill: { alignSelf: 'stretch' },
  track: { position: 'absolute', top: TRACK_INSET, bottom: TRACK_INSET, left: 0, right: 0, borderRadius: TRACK_RADIUS },
  target: { height: SEGMENT_HIT_HEIGHT, justifyContent: 'center' },
  targetFill: { flex: 1 },
  pill: { height: SEGMENT_VISIBLE_HEIGHT, paddingHorizontal: 12, borderRadius: SEGMENT_RADIUS, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 14, fontWeight: '600' },
  tallTrack: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radii.card },
  tallTarget: { flex: 1, height: 52 },
  tallPill: { flex: 1, borderRadius: radii.tile, alignItems: 'center', justifyContent: 'center', gap: 1 },
  tallLabel: { fontSize: 17, lineHeight: 20, fontWeight: '700' },
  count: { fontSize: 12, lineHeight: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
