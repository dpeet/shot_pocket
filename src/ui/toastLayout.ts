// Vertical stacking of the Undo toast and the Waiting pill above a bottom panel; pure so the offsets are testable.
export const PILL_GAP = 8; // gap below the toast, and between the toast and the pill above it
export const TOAST_HEIGHT = 52; // matches UndoToast minHeight

/** `toastBottom`/`pillBottom` are `bottom` styles; the pill animates `translateY` by -`pillLift` while a toast shows (native driver can't animate `bottom`). */
export function stackOffsets(panelHeight: number): { toastBottom: number; pillBottom: number; pillLift: number } {
  return { toastBottom: panelHeight + PILL_GAP, pillBottom: panelHeight + PILL_GAP, pillLift: TOAST_HEIGHT + PILL_GAP };
}
