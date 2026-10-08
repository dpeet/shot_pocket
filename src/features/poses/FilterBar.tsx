// Bottom filter bar from Main.dc.html (thumb zone, A2): moment chips, look chips, then Hide used and Shuffle.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { MIN_TARGET, radii, space, useTheme } from '../../ui/theme';
import { lookChips, momentChips, type FilterChip } from './posesModel';

export function FilterBar(props: {
  moments: readonly string[];
  looks: readonly string[];
  hasUntagged: boolean;
  moment: string | null;
  look: string | null;
  hideUsed: boolean;
  shuffled: boolean;
  onMoment(value: string | null): void;
  onLook(value: string | null): void;
  onHideUsed(value: boolean): void;
  onShuffle(): void;
}): ReactElement {
  const { t } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: t.surface, borderTopColor: t.hairline }]}>
      <ChipRow kind="moment" chips={momentChips(props.moments, props.hasUntagged, props.moment)} onPick={props.onMoment} bold />
      <ChipRow kind="look" chips={lookChips(props.looks, props.look)} onPick={props.onLook} />
      <View style={styles.controls}>
        <View style={styles.hideUsed}>
          <Switch
            testID="toggle-hide-used"
            accessibilityLabel="Hide used"
            value={props.hideUsed}
            onValueChange={props.onHideUsed}
            trackColor={{ true: t.accent, false: t.line }}
            ios_backgroundColor={t.line}
            style={styles.switch}
          />
          <Text style={[styles.hideUsedLabel, { color: t.text }]}>Hide used</Text>
        </View>
        <Pressable
          testID="btn-shuffle"
          accessibilityRole="button"
          accessibilityLabel="Shuffle"
          accessibilityState={{ selected: props.shuffled }}
          onPress={props.onShuffle}
          style={[styles.shuffle, { backgroundColor: t.raised, borderColor: props.shuffled ? t.accent : t.raised }]}>
          <SymbolView name="shuffle" tintColor={t.text} size={18} />
          <Text style={[styles.shuffleLabel, { color: t.text }]}>Shuffle</Text>
        </Pressable>
      </View>
    </View>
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
  bar: { borderTopWidth: 1, paddingTop: 10, paddingBottom: space.s, gap: space.s },
  chipRow: { gap: space.s, paddingHorizontal: space.m },
  chip: { minHeight: MIN_TARGET, borderRadius: radii.chip, borderWidth: 1, justifyContent: 'center' },
  momentChip: { paddingHorizontal: 16 },
  lookChip: { paddingHorizontal: 14 },
  chipLabel: { fontSize: 15 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.m },
  hideUsed: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: 10 },
  // RN's iOS Switch defaults to alignSelf flex-start, which overrides the row's alignItems and pins it to the row top.
  switch: { alignSelf: 'center' },
  hideUsedLabel: { fontSize: 15 },
  shuffle: {
    minHeight: MIN_TARGET,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderRadius: radii.chip,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  shuffleLabel: { fontSize: 15, fontWeight: '600' },
});
