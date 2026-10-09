// Shared sheet pattern from ChecklistEdit.dc.html: grabber, Cancel · title · Save header, scrolling body. Used by the tag, item and list sheets.
import type { ReactElement, ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Grabber } from './SheetFrameGrabber';
import { TextButton } from './TextButton';
import { radii, useTheme } from './theme';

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
      <View testID={props.testID} style={[styles.sheet, { backgroundColor: t.chrome }]}>
        <View style={styles.grabberRow}>
          <Grabber />
        </View>
        <View style={styles.header}>
          <TextButton testID="sheet-cancel" label="Cancel" tone="muted" onPress={props.onCancel} />
          <Text accessibilityRole="header" style={[styles.title, { color: t.text }]}>
            {props.title}
          </Text>
          <TextButton
            testID="sheet-save"
            label="Save"
            tone="accent"
            disabled={saveDisabled}
            accessibilityState={{ disabled: saveDisabled }}
            onPress={props.onSave}
          />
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4, paddingHorizontal: 8, paddingBottom: 8 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  body: { gap: 20, paddingTop: 8, paddingHorizontal: 16, paddingBottom: 24 },
});
