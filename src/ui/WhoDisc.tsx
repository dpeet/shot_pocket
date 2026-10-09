// The checker's initial: this phone is a hollow ring with a muted letter, the other phone a filled disc with a bright letter (A10).
// The Checklist's native rows draw the same disc in SwiftUI (ItemRow.tsx) and read the colours from `whoDiscLook`, so the twins can't drift.
import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme, type Tokens } from './theme';

export const WHO_DISC_SIZE = 22;

export function whoDiscLook(t: Tokens, self: boolean): { ring: boolean; borderColor: string | undefined; backgroundColor: string; letterColor: string } {
  return self
    ? { ring: true, borderColor: t.ringIdle, backgroundColor: t.bg, letterColor: t.textMuted }
    : { ring: false, borderColor: undefined, backgroundColor: t.line, letterColor: t.text };
}

export function WhoDisc(props: { letter: string; self: boolean; testID?: string }): ReactElement {
  const { t } = useTheme();
  const look = whoDiscLook(t, props.self);
  return (
    <View
      testID={props.testID}
      style={[styles.disc, look.ring ? { borderWidth: 1, borderColor: look.borderColor } : null, { backgroundColor: look.backgroundColor }]}>
      <Text style={[styles.letter, { color: look.letterColor }]}>{props.letter}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { width: WHO_DISC_SIZE, height: WHO_DISC_SIZE, borderRadius: WHO_DISC_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 11, fontWeight: '700' },
});
