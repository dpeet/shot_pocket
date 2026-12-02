// The focused list's meta band: "4:30 · The Garden Venue", gold done/total, the note, a 4 pt progress bar.
// It is an RN view fixed above the native list, not a scrolling row, so progress stays visible (D8).
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ListView } from '../../domain/eventDoc';
import { MIN_TARGET, space, useTheme } from '../../ui/theme';

/**
 * G4 fallback (Branch B): when long-press drag turns out to need edit mode on a device, flip this to true and the band
 * shows a Reorder / Done toggle that sets the list's editMode. Off, because the simulator spike (S1) showed drag works without it.
 */
export const REORDER_FALLBACK = false;

export function ListMetaHeader(props: {
  list: ListView;
  reorderActive: boolean;
  onToggleReorder(): void;
}): ReactElement {
  const { t } = useTheme();
  const { list } = props;
  const timePlace = [list.when, list.where].filter((part): part is string => part !== null && part !== '').join(' · ');
  const note = list.note !== null && list.note !== '' ? list.note : null;
  // A list with no time or place (X) leads with its note, as the overview card does, because an empty first line left
  // the progress count floating alone in the C3 simulator run.
  const meta = timePlace !== '' ? timePlace : (note ?? '');
  const subNote = timePlace !== '' ? note : null;
  const pct = list.total === 0 ? 0 : (list.done / list.total) * 100;
  return (
    <View testID="list-meta" style={[styles.band, { backgroundColor: t.surface, borderColor: t.hairline }]}>
      <View style={styles.row}>
        <Text style={[styles.meta, { color: t.textMuted }]}>{meta}</Text>
        {REORDER_FALLBACK ? (
          <Pressable testID="btn-reorder" accessibilityRole="button" onPress={props.onToggleReorder} style={styles.reorder}>
            <Text style={[styles.reorderText, { color: t.accentText }]}>{props.reorderActive ? 'Done' : 'Reorder'}</Text>
          </Pressable>
        ) : null}
        <Text testID="list-progress" style={[styles.progress, { color: t.accentText }]}>{`${list.done}/${list.total}`}</Text>
      </View>
      {subNote !== null ? <Text style={[styles.note, { color: t.textMuted }]}>{subNote}</Text> : null}
      <View style={[styles.track, { backgroundColor: t.fill }]}>
        <View style={[styles.fill, { width: `${pct}%`, backgroundColor: t.accent }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 10, paddingHorizontal: space.xl, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.m },
  meta: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  progress: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { fontSize: 13, lineHeight: 18 },
  reorder: { minHeight: MIN_TARGET, justifyContent: 'center', paddingHorizontal: space.s },
  reorderText: { fontSize: 15, fontWeight: '600' },
  track: { height: 4, marginTop: 6, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4 },
});
