// Shared tab header: large title + wrapping subtitle on the left, `right` then the gear on the right, centred against the title block (A2/A13).
// The caller owns the safe-area top inset, because the screen root already pads for it.
import { router, type Href } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { IconCircleButton } from './IconCircleButton';
import { type as typeScale, useTheme } from './theme';

export function ScreenHeader(props: {
  title: string;
  subtitle: string;
  right?: ReactNode;
  onGear?: () => void;
  titleTestID?: string;
  subtitleTestID?: string;
}): ReactElement {
  const { t } = useTheme();
  // The Event screen is P9's route; the cast keeps tsc green until typed routes know about it (D17).
  const onGear = props.onGear ?? (() => router.push('/event' as Href));
  return (
    <View style={styles.row}>
      <View style={styles.titleBlock}>
        <Text accessibilityRole="header" testID={props.titleTestID} style={[styles.title, { color: t.text }]}>
          {props.title}
        </Text>
        <Text testID={props.subtitleTestID} style={[styles.subtitle, { color: t.textMuted }]}>
          {props.subtitle}
        </Text>
      </View>
      <View style={styles.right}>
        {props.right}
        <IconCircleButton testID="btn-gear" symbol="gearshape" label="Event settings" onPress={onGear} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingRight: 16,
    paddingBottom: 12,
    paddingLeft: 20,
    gap: 12,
  },
  titleBlock: { flex: 1, gap: 2 },
  title: { fontSize: typeScale.largeTitle.fontSize, fontWeight: typeScale.largeTitle.fontWeight, lineHeight: 40, letterSpacing: -0.4 },
  subtitle: { fontSize: 15, lineHeight: 20 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
