// Tracks the one open swipe drawer of the custom checklist list, so a second open, a scroll, a drag start, a list switch or
// Hide done can close it. Plain functions (no React), so the rule is testable without a gesture runtime.
export type OpenRowController = {
  /** A row's drawer finished opening; closes any other open row. */
  opened(close: () => void): void;
  /** A row's drawer closed by itself (tap, swipe back); forget it. */
  closed(close: () => void): void;
  /** Close whichever row is open. */
  closeAll(): void;
};

export function createOpenRowController(): OpenRowController {
  let current: (() => void) | null = null;
  return {
    opened(close) {
      const previous = current;
      current = close;
      if (previous !== null && previous !== close) previous();
    },
    closed(close) {
      if (current === close) current = null;
    },
    closeAll() {
      const previous = current;
      current = null;
      previous?.();
    },
  };
}
