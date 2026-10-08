// Tag edit sheet (Spec "Not shown in the mocks"): Moment single-select, up to 3 Looks, Cue. Mounted by the viewer only while editing, so its draft starts fresh from the pose on every open.
import { useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { PoseView, TagOverride } from '../../domain/poses';
import { MIN_TARGET, radii, useTheme } from '../../ui/theme';
import { SheetFrame } from '../../ui/SheetFrame';
import { MAX_LOOKS, draftFromTag, sentenceCase, slugify, tagPatch, toggleLook, type TagDraft } from './posesModel';

export function TagEditSheet(props: {
  pose: PoseView;
  moments: readonly string[];
  looks: readonly string[];
  onCancel(): void;
  onSave(patch: TagOverride): void;
}): ReactElement {
  const { t } = useTheme();
  const [draft, setDraft] = useState<TagDraft>(() => draftFromTag(props.pose.tag));
  return (
    <SheetFrame visible title="Edit tags" testID="sheet-tags" onCancel={props.onCancel} onSave={() => props.onSave(tagPatch(props.pose.tag, draft))}>
      <View style={styles.field}>
        <Text style={[styles.label, { color: t.textMuted }]}>MOMENT</Text>
        <View style={styles.chips}>
          {props.moments.map((moment) => {
            const selected = draft.moment === moment;
            return (
              <Pressable
                key={moment}
                testID={`tag-moment-${slugify(moment)}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDraft({ ...draft, moment })}
                style={[styles.chip, selected ? { backgroundColor: t.accent, borderColor: t.accent } : { backgroundColor: t.bg, borderColor: t.line }]}>
                <Text style={[styles.chipLabel, { color: selected ? t.accentInk : t.text }]}>{sentenceCase(moment)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: t.textMuted }]}>{`LOOKS · up to ${MAX_LOOKS}`}</Text>
        <View style={styles.chips}>
          {props.looks.map((look) => {
            const selected = draft.looks.includes(look);
            return (
              <Pressable
                key={look}
                testID={`tag-look-${slugify(look)}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDraft({ ...draft, looks: toggleLook(draft.looks, look) })}
                style={[styles.chip, selected ? { backgroundColor: t.accent, borderColor: t.accent } : { backgroundColor: t.bg, borderColor: t.line }]}>
                <Text style={[styles.chipLabel, { color: selected ? t.accentInk : t.text }]}>{sentenceCase(look)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: t.textMuted }]}>CUE</Text>
        <TextInput
          testID="tag-cue"
          accessibilityLabel="Cue"
          multiline
          value={draft.cue}
          onChangeText={(cue) => setDraft({ ...draft, cue })}
          placeholder="What to say or do for this pose"
          placeholderTextColor={t.textMuted}
          style={[styles.input, { backgroundColor: t.bg, borderColor: t.line, color: t.text }]}
        />
      </View>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600', letterSpacing: 0.6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: MIN_TARGET, paddingHorizontal: 16, borderWidth: 1, borderRadius: radii.chip, justifyContent: 'center' },
  chipLabel: { fontSize: 15, fontWeight: '600' },
  input: { minHeight: 96, borderWidth: 1, borderRadius: radii.input, padding: 14, fontSize: 17, textAlignVertical: 'top' },
});
