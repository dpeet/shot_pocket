// The Event screen's segmented control (Appearance, Checklist list). Each segment is a button so Maestro and VoiceOver reach it, with `selected` carrying the state.
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TARGET, radii, type Tokens } from '../../ui/theme';

export type SegmentOption<T extends string> = { value: T; label: string; testID: string };

export function SegmentedControl<T extends string>(props: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange(value: T): void;
  t: Tokens;
}): ReactElement {
  const { options, value, onChange, t } = props;
  // Three labels do not fit the row's value slot at the two-segment minWidth of 80 pt each, hence the tighter segments.
  const tight = options.length > 2;
  return (
    <View style={[styles.segments, { backgroundColor: t.raised }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, tight ? styles.segmentTight : null, selected ? { backgroundColor: t.accent } : null]}>
            <Text style={[styles.segmentText, { color: selected ? t.accentInk : t.text }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', borderRadius: radii.chip, padding: 2 },
  segment: { minHeight: MIN_TARGET, minWidth: 80, paddingHorizontal: 14, borderRadius: radii.chip - 2, alignItems: 'center', justifyContent: 'center' },
  segmentTight: { minWidth: 0, paddingHorizontal: 10 },
  segmentText: { fontSize: 15, fontWeight: '600' },
});
