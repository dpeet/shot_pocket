// Tag edit sheet (Spec "Not shown in the mocks"): Moment single-select, up to 3 Looks, Cue. Mounted by the viewer only while editing, so its draft starts fresh from the pose on every open.
import { useState, type ReactElement } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { PoseView, TagOverride } from '../../domain/poses';
import { Chip } from '../../ui/Chip';
import { SectionLabel } from '../../ui/SectionLabel';
import { SheetFrame } from '../../ui/SheetFrame';
import { radii, useTheme } from '../../ui/theme';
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
        <SectionLabel>MOMENT</SectionLabel>
        <View style={styles.chips}>
          {props.moments.map((moment) => {
            const selected = draft.moment === moment;
            return (
              <Chip
                key={moment}
                testID={`tag-moment-${slugify(moment)}`}
                label={sentenceCase(moment)}
                selected={selected}
                strong
                onPress={() => setDraft({ ...draft, moment })}
              />
            );
          })}
        </View>
      </View>
      <View style={styles.field}>
        <SectionLabel hint={`up to ${MAX_LOOKS}`}>LOOKS</SectionLabel>
        <View style={styles.chips}>
          {props.looks.map((look) => {
            const selected = draft.looks.includes(look);
            return (
              <Chip
                key={look}
                testID={`tag-look-${slugify(look)}`}
                label={sentenceCase(look)}
                selected={selected}
                strong
                onPress={() => setDraft({ ...draft, looks: toggleLook(draft.looks, look) })}
              />
            );
          })}
        </View>
      </View>
      <View style={styles.field}>
        <SectionLabel>CUE</SectionLabel>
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 96, borderWidth: 1, borderRadius: radii.input, padding: 14, fontSize: 17, textAlignVertical: 'top' },
});
