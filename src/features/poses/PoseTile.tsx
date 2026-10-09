// One grid tile's look (design pass P1): 3:4 photo, moment caption on a bottom scrim, hairline outline, gold check badge when used. Shared by the FlatList PoseGrid and the SortablePoseGrid, which each wrap it in their own touch handler.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import type { PoseView } from '../../domain/poses';
import { PRESS_MS } from '../../ui/Press';
import { radii, useTheme, type Scheme } from '../../ui/theme';
import { useReduceMotion } from '../../ui/usePresence';
import { tileCaption } from './posesModel';

export const GRID_GUTTER = 16;
export const GRID_GAP = 8;
export const GRID_COLUMNS = 3;
export const tileWidthFor = (windowWidth: number): number => Math.floor((windowWidth - GRID_GUTTER * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
const BADGE = 24;
// The caption sits over a photo, so it stays light in both schemes, on a black scrim.
const CAPTION_TEXT = '#F2F0EA';
const SCRIM_HEIGHT = '40%';
const SCRIM_COLORS = ['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)'] as const;

/** The 1 px inset outline: white on dark, black on light, because a photo edge needs a rim of the opposite tone to separate from the ground. */
export const tileOutline = (scheme: Scheme): string => (scheme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)');

/** Pressed look of a tile; Reduce Motion drops the scale and keeps the opacity so the press still shows. */
export const tilePressLook = (reduceMotion: boolean): { scale: number; opacity: number } => ({ scale: reduceMotion ? 1 : 0.97, opacity: 0.9 });

export type TilePress = { progress: Animated.Value; reduceMotion: boolean; pressIn(): void; pressOut(): void };

/** Press progress for one tile (0 resting, 1 pressed) over the shared 100 ms; the touch handler of either grid calls pressIn/pressOut. Not `ui/Press`, which animates a background colour and has no scale. */
export function useTilePress(): TilePress {
  const reduceMotion = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const animateTo = (toValue: number): void => {
    Animated.timing(progress, { toValue, duration: reduceMotion ? 0 : PRESS_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  };
  return { progress, reduceMotion, pressIn: () => animateTo(1), pressOut: () => animateTo(0) };
}

/** The FlatList grid's touch wrapper: a Pressable that drives the tile's press look. */
export function PressableTile(props: { testID: string; accessibilityLabel: string; onPress(): void; children: (press: TilePress) => ReactNode }): ReactElement {
  const press = useTilePress();
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel} onPress={props.onPress} onPressIn={press.pressIn} onPressOut={press.pressOut}>
      {props.children(press)}
    </Pressable>
  );
}

export function PoseTile(props: { pose: PoseView; source: number | undefined; tileWidth: number; press: TilePress; showCaption: boolean }): ReactElement {
  const { t, scheme } = useTheme();
  const { pose, source, tileWidth, press, showCaption } = props;
  const look = tilePressLook(press.reduceMotion);
  const restOpacity = pose.used ? 0.45 : 1;
  const animated = {
    opacity: press.progress.interpolate({ inputRange: [0, 1], outputRange: [restOpacity, restOpacity * look.opacity] }),
    transform: [{ scale: press.progress.interpolate({ inputRange: [0, 1], outputRange: [1, look.scale] }) }],
  };
  return (
    <Animated.View style={[styles.tile, { width: tileWidth, backgroundColor: pose.used ? t.surface : t.raised }, animated]}>
      <Image source={source} contentFit="cover" transition={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      {showCaption ? (
        <>
          {/* The scrim only exists to carry the caption, so it goes with it. */}
          <LinearGradient colors={SCRIM_COLORS} pointerEvents="none" style={styles.scrim} />
          <Text testID={`tile-caption-${pose.id}`} numberOfLines={1} style={styles.caption}>
            {tileCaption(pose.tag)}
          </Text>
        </>
      ) : null}
      <View pointerEvents="none" style={[styles.outline, { borderColor: tileOutline(scheme) }]} />
      {pose.used ? (
        <View style={[styles.badge, { backgroundColor: t.accent }]}>
          <SymbolView name="checkmark" tintColor={t.accentInk} size={14} weight="bold" />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: { aspectRatio: 3 / 4, borderRadius: radii.tile, overflow: 'hidden', justifyContent: 'flex-end' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: SCRIM_HEIGHT },
  caption: { paddingBottom: 8, paddingHorizontal: 8, fontSize: 12, lineHeight: 16, fontWeight: '600', color: CAPTION_TEXT },
  outline: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderRadius: radii.tile },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
