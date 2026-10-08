// Moment and look chip rows from Main.dc.html (thumb zone, A2). They sit inside the shared FilterPanel; Hide used moved to the Event screen and Shuffle to a floating button.
import type { ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { MIN_TARGET, radii, space, useTheme } from '../../ui/theme';
import { lookChips, momentChips, type FilterChip } from './posesModel';

export function FilterBar(props: {
  moments: readonly string[];
  looks: readonly string[];
  hasUntagged: boolean;
  moment: string | null;
  look: string | null;
  onMoment(value: string | null): void;
  onLook(value: string | null): void;
}): ReactElement {
  return (
    <>
      <ChipRow kind="moment" chips={momentChips(props.moments, props.hasUntagged, props.moment)} onPick={props.onMoment} bold />
      <ChipRow kind="look" chips={lookChips(props.looks, props.look)} onPick={props.onLook} />
    </>
  );
}

function ChipRow(props: { kind: 'moment' | 'look'; chips: FilterChip[]; onPick(value: string | null): void; bold?: boolean }): ReactElement {
  const { t } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {props.chips.map((chip) => (
        <Pressable
          key={chip.slug}
          testID={`chip-${props.kind}-${chip.slug}`}
          accessibilityRole="button"
          accessibilityState={{ selected: chip.selected }}
          onPress={() => props.onPick(chip.value)}
          style={[
            styles.chip,
            props.bold ? styles.momentChip : styles.lookChip,
            chip.selected ? { backgroundColor: t.accent, borderColor: t.accent } : { backgroundColor: t.bg, borderColor: t.line },
          ]}>
          <Text style={[styles.chipLabel, { fontWeight: props.bold ? '600' : '500', color: chip.selected ? t.accentInk : t.text }]}>
            {chip.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chipRow: { gap: space.s, paddingHorizontal: space.m },
  chip: { minHeight: MIN_TARGET, borderRadius: radii.chip, borderWidth: 1, justifyContent: 'center' },
  momentChip: { paddingHorizontal: 16 },
  lookChip: { paddingHorizontal: 14 },
  chipLabel: { fontSize: 15 },
});
