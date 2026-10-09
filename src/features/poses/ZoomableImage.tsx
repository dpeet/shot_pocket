// The viewer's pose image with pinch zoom (1x-4x), one-finger pan while zoomed, and double tap to toggle 1x <-> 2.5x.
// How it coexists with the viewer's swipe between poses: the pager is a native ScrollView, and while `zoomed` the viewer sets its
// scrollEnabled to false and this component's Pan turns on, so a one-finger drag moves the picture instead of paging. At 1x the Pan
// is disabled and only Pinch and the double Tap listen, so the pager sees every swipe exactly as before.
import { Image, type ImageSource } from 'expo-image';
import { useEffect, type ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReduceMotion } from '../../ui/usePresence';
import { ZOOMED_ABOVE, clampScale, clampTranslate, doubleTapTarget, zoomAbout } from './zoomMath';

// 220 ms sits in the 200-300 ms "entering" band; in-out because the picture changes state in place. Reduce Motion jumps instead.
const DOUBLE_TAP_MS = 220;

type Props = {
  source: ImageSource | number | undefined;
  accessibilityLabel: string;
  opacity: number;
  /** Only the page on screen is interactive; other pages stay at 1x. */
  active: boolean;
  /** Parent's view of "this page is zoomed" (it locks the pager with it); the callback reports changes the gestures make. */
  zoomed: boolean;
  onZoomedChange(zoomed: boolean): void;
  /** Set on the active page only, and used to name its gestures for tests. */
  testID?: string;
};

export function ZoomableImage(props: Props): ReactElement {
  const { active, zoomed, onZoomedChange, testID } = props;
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const viewWidth = useSharedValue(0);
  const viewHeight = useSharedValue(0);
  // Where the current pinch or pan began, because RNGH events report totals since the gesture started.
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  // Moving to another pose (or the viewer closing under a zoom) starts the page over at 1x.
  useEffect(() => {
    if (active) return;
    scale.set(1);
    translateX.set(0);
    translateY.set(0);
  }, [active, scale, translateX, translateY]);

  const named = <G extends { withTestId(id: string): unknown }>(gesture: G, name: string): G => (testID ? (gesture.withTestId(`${testID}-${name}`) as G) : gesture);

  const pinch = named(
    Gesture.Pinch()
      .enabled(active)
      .onStart(() => {
        startScale.set(scale.get());
        startX.set(translateX.get());
        startY.set(translateY.get());
      })
      .onUpdate((e) => {
        const next = clampScale(startScale.get() * e.scale);
        const focal = { x: e.focalX - viewWidth.get() / 2, y: e.focalY - viewHeight.get() / 2 };
        const moved = zoomAbout({ x: startX.get(), y: startY.get() }, startScale.get(), next, focal);
        const fitted = clampTranslate(moved, next, viewWidth.get(), viewHeight.get());
        scale.set(next);
        translateX.set(fitted.x);
        translateY.set(fitted.y);
        const nowZoomed = next > ZOOMED_ABOVE;
        if (nowZoomed !== zoomed) scheduleOnRN(onZoomedChange, nowZoomed);
      })
      .onEnd(() => {
        // The last update can land on 1.004; snap so the picture and the pager lock agree.
        if (scale.get() <= ZOOMED_ABOVE) {
          scale.set(1);
          translateX.set(0);
          translateY.set(0);
          if (zoomed) scheduleOnRN(onZoomedChange, false);
        }
      }),
    'pinch',
  );

  // Disabled at 1x so a swipe is the pager's, not this gesture's; maxPointers 1 so a two-finger pinch moves the picture once, not twice.
  const pan = named(
    Gesture.Pan()
      .enabled(active && zoomed)
      .maxPointers(1)
      .onStart(() => {
        startX.set(translateX.get());
        startY.set(translateY.get());
      })
      .onUpdate((e) => {
        const fitted = clampTranslate({ x: startX.get() + e.translationX, y: startY.get() + e.translationY }, scale.get(), viewWidth.get(), viewHeight.get());
        translateX.set(fitted.x);
        translateY.set(fitted.y);
      }),
    'pan',
  );

  const doubleTap = named(
    Gesture.Tap()
      .enabled(active)
      .numberOfTaps(2)
      // 2 s between taps, not RNGH's 500 ms, because Maestro's doubleTapOn lands its taps further apart than that and the flow could not
      // verify the gesture; a lone tap on the image does nothing, so the longer window costs a person no stray zooms.
      .maxDelay(2000)
      .onEnd((e, success) => {
        if (!success) return;
        const target = doubleTapTarget(scale.get(), { x: translateX.get(), y: translateY.get() }, { x: e.x, y: e.y }, viewWidth.get(), viewHeight.get());
        if (reduceMotion) {
          scale.set(target.scale);
          translateX.set(target.translate.x);
          translateY.set(target.translate.y);
        } else {
          const timing = { duration: DOUBLE_TAP_MS, easing: Easing.inOut(Easing.cubic) };
          scale.set(withTiming(target.scale, timing));
          translateX.set(withTiming(target.translate.x, timing));
          translateY.set(withTiming(target.translate.y, timing));
        }
        const nowZoomed = target.scale > ZOOMED_ABOVE;
        if (nowZoomed !== zoomed) scheduleOnRN(onZoomedChange, nowZoomed);
      }),
    'double-tap',
  );

  // Pinch and Pan run together (a pinch can drag); the double tap races them, so a drag or pinch cancels a pending second tap.
  const gesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }, { translateY: translateY.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={testID ? `${testID}-area` : undefined}
        onLayout={(e) => {
          viewWidth.set(e.nativeEvent.layout.width);
          viewHeight.set(e.nativeEvent.layout.height);
        }}
        style={[styles.fill, animatedStyle]}>
        <Image
          source={props.source}
          contentFit="contain"
          transition={0}
          accessibilityLabel={props.accessibilityLabel}
          accessibilityIgnoresInvertColors
          style={[styles.fill, { opacity: props.opacity }]}
        />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
