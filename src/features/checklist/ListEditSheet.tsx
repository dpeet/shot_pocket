// D15: add, rename and delete (empty lists only, C2 D12) a user list. Same sheet pattern as ItemEditSheet.
import { SymbolView } from 'expo-symbols';
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ListView } from '../../domain/eventDoc';
import { radii, useTheme } from '../../ui/theme';
import { SheetFrame } from '../../ui/SheetFrame';

export type ListDraft = { title: string; when: string | null; where: string | null; note: string | null };

type Draft = { title: string; when: string; where: string; note: string };

const initialDraft = (list: ListView | null): Draft => ({
  title: list?.title ?? '',
  when: list?.when ?? '',
  where: list?.where ?? '',
  note: list?.note ?? '',
});

const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export function ListEditSheet(props: {
  visible: boolean;
  /** null = new list. */
  list: ListView | null;
  onCancel(): void;
  onSave(draft: ListDraft): void;
  onDelete(): void;
}): ReactElement {
  const { t } = useTheme();
  const { list } = props;
  const [draft, setDraft] = useState<Draft>(() => initialDraft(list));
  const [wasVisible, setWasVisible] = useState(props.visible);
  if (props.visible !== wasVisible) {
    setWasVisible(props.visible);
    if (props.visible) setDraft(initialDraft(list));
  }

  const inputStyle = [styles.input, { backgroundColor: t.bg, borderColor: t.line, color: t.text }];
  const field = (key: keyof Draft, heading: string, testID: string, placeholder: string, multiline = false): ReactElement => (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: t.textMuted }]}>{heading}</Text>
      <TextInput
        testID={testID}
        value={draft[key]}
        onChangeText={(text) => setDraft((d) => ({ ...d, [key]: text }))}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        multiline={multiline}
        autoFocus={key === 'title' && list === null}
        style={[inputStyle, multiline && styles.multiline]}
      />
    </View>
  );

  return (
    <SheetFrame
      visible={props.visible}
      title={list === null ? 'New list' : 'Edit list'}
      testID="sheet-list"
      saveDisabled={draft.title.trim() === ''}
      onCancel={props.onCancel}
      onSave={() =>
        props.onSave({ title: draft.title.trim(), when: orNull(draft.when), where: orNull(draft.where), note: orNull(draft.note) })
      }>
      {field('title', 'Title', 'list-title', 'e.g. Cake cutting')}
      {field('when', 'When (optional)', 'list-when', 'e.g. 5:10')}
      {field('where', 'Where (optional)', 'list-where', 'e.g. Reception tent')}
      {field('note', 'Note (optional)', 'list-note', 'Shown under the list header', true)}
      {list !== null && list.total === 0 ? (
        <Pressable testID="list-delete" accessibilityRole="button" onPress={props.onDelete} style={styles.delete}>
          <SymbolView name="trash" tintColor={t.danger} size={20} />
          <Text style={[styles.deleteText, { color: t.danger }]}>Delete list</Text>
        </Pressable>
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  fieldLabel: { fontSize: 13, lineHeight: 16, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  input: { height: 52, borderRadius: radii.input, borderWidth: 1, paddingHorizontal: 14, fontSize: 17 },
  multiline: { height: undefined, minHeight: 52, paddingVertical: 14 },
  delete: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 4 },
  deleteText: { fontSize: 17, fontWeight: '600' },
});
