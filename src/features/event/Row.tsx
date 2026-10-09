// A label-and-value row of an Event screen card; the value slot is right-aligned.
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Tokens } from '../../ui/theme';

export function Row(props: { label: string; t: Tokens; last?: boolean; children: ReactNode }): ReactElement {
  return (
    <View style={[styles.row, props.last ? null : { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: props.t.hairline }]}>
      <Text style={[styles.rowLabel, { color: props.t.textMuted }]}>{props.label}</Text>
      <View style={styles.rowValue}>{props.children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 12 },
  rowLabel: { fontSize: 15 },
  rowValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
});
