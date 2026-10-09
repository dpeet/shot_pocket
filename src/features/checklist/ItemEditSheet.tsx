// A18 + the Add shot sheet (A13): label, people and list. No status selector, because tap, Later and the VoiceOver
// actions cover status. Presentational: the screen turns `onSave`'s draft into addItem / editItem and the toast.
import { useState, type ReactElement } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { EventView, ItemView } from '../../domain/eventDoc';
import { SectionLabel } from '../../ui/SectionLabel';
import { Segmented } from '../../ui/Segmented';
import { SheetFrame } from '../../ui/SheetFrame';
import { TextButton } from '../../ui/TextButton';
import { radii, useTheme } from '../../ui/theme';
import { displayId, switcherSegments } from './checklistActions';

export type ItemDraft = { label: string; people: string | null; listId: string };

type Draft = { label: string; people: string; listId: string };

function initialDraft(item: ItemView | null, defaultListId: string): Draft {
  return item === null
    ? { label: '', people: '', listId: defaultListId }
    : { label: item.label, people: item.people ?? '', listId: item.listId };
}

export function ItemEditSheet(props: {
  visible: boolean;
  /** null = add mode. */
  item: ItemView | null;
  event: EventView;
  /** A13: the list an added shot lands in unless the person picks another. */
  defaultListId: string;
  onCancel(): void;
  onSave(draft: ItemDraft): void;
  onDelete(): void;
}): ReactElement {
  const { t } = useTheme();
  const { item, event } = props;
  const [draft, setDraft] = useState<Draft>(() => initialDraft(item, props.defaultListId));
  const [wasVisible, setWasVisible] = useState(props.visible);
  if (props.visible !== wasVisible) {
    // Each time the sheet opens it starts from the item (or the add defaults), not from the last edit.
    setWasVisible(props.visible);
    if (props.visible) setDraft(initialDraft(item, props.defaultListId));
  }

  const segments = switcherSegments(event, draft.listId).slice(1);
  const listTitle = event.lists.find((list) => list.id === draft.listId)?.title ?? '';
  const label = draft.label.trim();
  const people = draft.people.trim();
  const inputStyle = [styles.input, { backgroundColor: t.bg, borderColor: t.line, color: t.text }];

  return (
    <SheetFrame
      visible={props.visible}
      title={item === null ? 'Add shot' : `Edit ${displayId(item) ?? 'shot'}`}
      testID="sheet-item"
      saveDisabled={label === '' || draft.listId === ''}
      onCancel={props.onCancel}
      onSave={() => props.onSave({ label, people: people === '' ? null : people, listId: draft.listId })}>
      <View style={styles.field}>
        <SectionLabel>Shot</SectionLabel>
        <TextInput
          testID="item-label"
          value={draft.label}
          onChangeText={(text) => setDraft((d) => ({ ...d, label: text }))}
          placeholder="e.g. Grandma Guest with all cousins"
          placeholderTextColor={t.textMuted}
          autoFocus={item === null}
          returnKeyType="next"
          style={inputStyle}
        />
      </View>
      <View style={styles.field}>
        <SectionLabel>People (optional)</SectionLabel>
        <TextInput
          testID="item-people"
          value={draft.people}
          onChangeText={(text) => setDraft((d) => ({ ...d, people: text }))}
          placeholder="Names, comma separated"
          placeholderTextColor={t.textMuted}
          returnKeyType="done"
          style={inputStyle}
        />
      </View>
      <View style={styles.field}>
        <View style={styles.listHeading}>
          <SectionLabel>List</SectionLabel>
          <Text testID="item-list-title" style={[styles.listTitle, { color: t.text }]}>
            {listTitle}
          </Text>
        </View>
        <Segmented
          fill
          accessibilityLabel="List"
          options={segments.map((segment) => ({
            value: segment.key,
            label: segment.label,
            testID: `item-list-${segment.key}`,
            accessibilityLabel: `List ${segment.label}`,
          }))}
          value={draft.listId}
          onChange={(listId) => setDraft((d) => ({ ...d, listId }))}
        />
      </View>
      <Text style={[styles.hint, { color: t.textMuted }]}>Reorder by holding a row in the list and dragging it.</Text>
      {item === null ? null : (
        <View style={styles.delete}>
          <TextButton testID="item-delete" label="Delete shot" tone="danger" icon="trash" onPress={props.onDelete} />
        </View>
      )}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  input: { height: 52, borderRadius: radii.input, borderWidth: 1, paddingHorizontal: 14, fontSize: 17 },
  listHeading: { gap: 2 },
  listTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  hint: { fontSize: 13, lineHeight: 18 },
  // -12 cancels TextButton's own 12 pt horizontal padding, so the Delete ink lines up with the fields above it.
  delete: { alignSelf: 'flex-start', marginLeft: -12 },
});
