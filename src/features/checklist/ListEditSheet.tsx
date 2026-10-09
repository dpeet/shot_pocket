// D15: add, rename and delete (empty lists only, C2 D12) a user list. Same sheet pattern as ItemEditSheet.
import { useState, type ReactElement } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { ListView } from '../../domain/eventDoc';
import { SectionLabel } from '../../ui/SectionLabel';
import { SheetFrame } from '../../ui/SheetFrame';
import { TextButton } from '../../ui/TextButton';
import { radii, useTheme } from '../../ui/theme';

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
      <SectionLabel>{heading}</SectionLabel>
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
        <View style={styles.delete}>
          <TextButton testID="list-delete" label="Delete list" tone="danger" icon="trash" onPress={props.onDelete} />
        </View>
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  input: { height: 52, borderRadius: radii.input, borderWidth: 1, paddingHorizontal: 14, fontSize: 17 },
  multiline: { height: undefined, minHeight: 52, paddingVertical: 14 },
  // -12 cancels TextButton's own 12 pt horizontal padding, so the Delete ink lines up with the fields above it.
  delete: { alignSelf: 'flex-start', marginLeft: -12 },
});
