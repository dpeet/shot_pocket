// Fire-and-forget haptics. A missing haptic engine (simulator, tests) or a rejected call must never break the tap or drag that triggered it.
import * as Haptics from 'expo-haptics';

function impact(style: Haptics.ImpactFeedbackStyle): void {
  try {
    void Haptics.impactAsync(style).catch(() => {});
  } catch {
    // No haptic engine: the gesture still works.
  }
}

export const lightHaptic = (): void => impact(Haptics.ImpactFeedbackStyle.Light);
export const mediumHaptic = (): void => impact(Haptics.ImpactFeedbackStyle.Medium);
