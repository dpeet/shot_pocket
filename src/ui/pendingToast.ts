// A one-slot mailbox for an Undo toast that the screen about to appear should show. The pose viewer posts "Marked used" here and
// closes; the Poses grid takes it on focus. Because the spec carries an `onUndo` closure, it cannot ride in route params (strings
// only), and a module variable is simpler than a store or context for one producer and one consumer.
import type { ToastSpec } from './UndoToast';

let pending: ToastSpec | null = null;

/** Replaces any toast not yet taken: only the latest action is worth undoing from the next screen. */
export function postPendingToast(spec: ToastSpec): void {
  pending = spec;
}

export function takePendingToast(): ToastSpec | null {
  const spec = pending;
  pending = null;
  return spec;
}
