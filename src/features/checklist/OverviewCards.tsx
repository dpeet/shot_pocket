// A11: "All" is a column of list cards, not a stacked list. Tap focuses a list; long-press edits it (D15).
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { EventView } from '../../domain/eventDoc';
import { Press } from '../../ui/Press';
import { TEXT_BUTTON_INSET, TextButton } from '../../ui/TextButton';
import { radii, space, useTheme } from '../../ui/theme';
import { overviewCard } from './checklistActions';

/** Where a card's text starts, measured from the column edge. */
export const CARD_TEXT_INSET = space.l;

export function OverviewCards(props: {
  event: EventView;
  onOpen(listId: string): void;
  onEditList?(listId: string): void;
  onNewList?(): void;
}): ReactElement {
  const { t } = useTheme();
  const toneColor = { text: t.text, later: t.later, accent: t.accentText };
  return (
    <ScrollView testID="overview" contentContainerStyle={styles.column}>
      {props.event.lists.map((list) => {
        const card = overviewCard(list);
        return (
          <Press
            key={list.id}
            testID={`overview-card-${list.id}`}
            accessibilityRole="button"
            accessibilityLabel={card.aria}
            onPress={() => props.onOpen(list.id)}
            onLongPress={props.onEditList ? () => props.onEditList?.(list.id) : undefined}
            feedback="surface"
            rest={t.surface}
            style={[styles.card, { boxShadow: t.shadowSurface }]}>
            <View style={styles.headingRow}>
              <Text style={[styles.heading, { color: t.text }]}>{card.heading}</Text>
              <Text style={[styles.heading, styles.progress, { color: t.accentText }]}>{card.progress}</Text>
            </View>
            {card.meta === '' ? null : <Text style={[styles.meta, { color: t.textMuted }]}>{card.meta}</Text>}
            <View style={[styles.track, { backgroundColor: t.fill }]}>
              <View style={[styles.fill, { width: `${card.pct}%`, backgroundColor: t.accent }]} />
            </View>
            <View style={styles.nextRow}>
              <Text numberOfLines={1} style={[styles.next, { color: toneColor[card.nextTone] }]}>
                {card.next}
              </Text>
              <SymbolView name="chevron.right" tintColor={t.textMuted} size={16} />
            </View>
          </Press>
        );
      })}
      {props.onNewList ? (
        <View style={styles.newList}>
          <TextButton testID="btn-new-list" label="New list" tone="accent" onPress={props.onNewList} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  column: { paddingHorizontal: space.l, paddingBottom: space.l, gap: 10 },
  card: { borderRadius: radii.card, paddingVertical: 14, paddingHorizontal: CARD_TEXT_INSET, gap: space.s },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.m },
  heading: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  progress: { fontVariant: ['tabular-nums'] },
  meta: { fontSize: 13, lineHeight: 16 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4 },
  nextRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s },
  next: { flexShrink: 1, fontSize: 15, lineHeight: 20 },
  // The button's ink sits TEXT_BUTTON_INSET in from its box, so offsetting by the card's text inset lines it up with the card text above it.
  newList: { alignSelf: 'flex-start', marginLeft: CARD_TEXT_INSET - TEXT_BUTTON_INSET },
});
