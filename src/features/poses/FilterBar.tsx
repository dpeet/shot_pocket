// Moment and look chip rows from Main.dc.html (thumb zone, A2). They sit inside the shared FilterPanel; Hide used moved to the Event screen and Shuffle to a floating button.
import type { ReactElement } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Chip } from '../../ui/Chip';
import { space } from '../../ui/theme';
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
  return (
    <ScrollView testID={`chips-${props.kind}`} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {props.chips.map((chip) => (
        <Chip
          key={chip.slug}
          testID={`chip-${props.kind}-${chip.slug}`}
          label={chip.label}
          selected={chip.selected}
          strong={props.bold}
          onPress={() => props.onPick(chip.value)}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chipRow: { gap: space.s, paddingHorizontal: space.l },
});
