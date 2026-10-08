import { PILL_GAP, TOAST_HEIGHT, stackOffsets } from '../toastLayout';

test('toast floats one gap above the panel so it is not flush on it', () => {
  expect(stackOffsets(120).toastBottom).toBe(120 + PILL_GAP);
});

test('pill sits one gap above the panel and lifts by toast height plus gap, stacked above the toast with the same gap', () => {
  const { toastBottom, pillBottom, pillLift } = stackOffsets(120);
  expect(pillBottom).toBe(120 + PILL_GAP);
  expect(pillLift).toBe(TOAST_HEIGHT + PILL_GAP);
  expect(pillBottom + pillLift - (toastBottom + TOAST_HEIGHT)).toBe(PILL_GAP);
});
