// The one small-caps section/field label: 13/600 uppercase, +0.6 tracking, muted.
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from './theme';

export function SectionLabel(props: { children: ReactNode; header?: boolean; testID?: string; /** Rendered after the label in normal case ("up to 3"), because the uppercase transform would turn a hint into caps. */ hint?: string }): ReactElement {
  const { t } = useTheme();
  return (
    <Text testID={props.testID} accessibilityRole={props.header === true ? 'header' : undefined} style={[styles.label, { color: t.textMuted }]}>
      {props.hint === undefined ? (
        props.children
      ) : (
        <>
          {props.children}
          <Text style={styles.hint}>{` · ${props.hint}`}</Text>
        </>
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  hint: { textTransform: 'none', letterSpacing: 0, fontWeight: '500' },
});
