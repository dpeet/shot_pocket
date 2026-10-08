// Shared sheet pattern from ChecklistEdit.dc.html: grabber, Cancel · title · Save header, scrolling body. Used by the tag, item and list sheets.
import type { ReactElement, ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MIN_TARGET, radii, useTheme } from './theme';

export function SheetFrame(props: {
  visible: boolean;
  title: string;
  onCancel(): void;
  onSave(): void;
  saveDisabled?: boolean;
  testID: string;
  children: ReactNode;
}): ReactElement {
  const { t } = useTheme();
  const saveDisabled = props.saveDisabled === true;
  return (
    <Modal visible={props.visible} presentationStyle="pageSheet" animationType="slide" onRequestClose={props.onCancel}>
      <View testID={props.testID} style={[styles.sheet, { backgroundColor: t.surface }]}>
        <View style={styles.grabberRow}>
          <View style={[styles.grabber, { backgroundColor: t.line }]} />
        </View>
        <View style={styles.header}>
          <Pressable
            testID="sheet-cancel"
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            onPress={props.onCancel}
            style={styles.headerButton}>
            <Text style={[styles.cancel, { color: t.textMuted }]}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: t.text }]}>
            {props.title}
          </Text>
          <Pressable
            testID="sheet-save"
            accessibilityRole="button"
            accessibilityLabel="Save"
            accessibilityState={{ disabled: saveDisabled }}
            disabled={saveDisabled}
            onPress={props.onSave}
            style={[styles.headerButton, saveDisabled && styles.dimmed]}>
            <Text style={[styles.save, { color: t.accentText }]}>Save</Text>
          </Pressable>
        </View>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {props.children}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1, borderTopLeftRadius: radii.sheet, borderTopRightRadius: radii.sheet, overflow: 'hidden' },
  grabberRow: { alignItems: 'center', paddingTop: 8 },
  grabber: { width: 40, height: 5, borderRadius: 3 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4, paddingHorizontal: 8, paddingBottom: 8 },
  headerButton: { minHeight: MIN_TARGET, minWidth: MIN_TARGET, paddingHorizontal: 12, justifyContent: 'center' },
  dimmed: { opacity: 0.4 },
  cancel: { fontSize: 17 },
  save: { fontSize: 17, fontWeight: '700' },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  body: { gap: 20, paddingTop: 8, paddingHorizontal: 20, paddingBottom: 24 },
});
