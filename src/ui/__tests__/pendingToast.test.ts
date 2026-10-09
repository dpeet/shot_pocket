import { postPendingToast, takePendingToast } from '../pendingToast';

describe('pending toast handoff', () => {
  it('hands a posted toast to the first taker only', () => {
    const onUndo = jest.fn();
    postPendingToast({ text: 'Marked used', onUndo });
    expect(takePendingToast()).toEqual({ text: 'Marked used', onUndo });
    expect(takePendingToast()).toBeNull();
  });

  it('keeps only the latest toast when two are posted', () => {
    postPendingToast({ text: 'first' });
    postPendingToast({ text: 'second' });
    expect(takePendingToast()?.text).toBe('second');
  });

  it('is empty when nothing was posted', () => {
    expect(takePendingToast()).toBeNull();
  });
});
