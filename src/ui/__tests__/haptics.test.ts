import * as Haptics from 'expo-haptics';
import { lightHaptic, mediumHaptic } from '../haptics';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));
const impactAsync = Haptics.impactAsync as jest.Mock;

beforeEach(() => impactAsync.mockClear());

describe('haptics', () => {
  it('lightHaptic and mediumHaptic fire the matching impact style', () => {
    lightHaptic();
    mediumHaptic();
    expect(impactAsync.mock.calls).toEqual([['light'], ['medium']]);
  });

  it('swallows a synchronous throw (no haptic engine)', () => {
    impactAsync.mockImplementationOnce(() => {
      throw new Error('no engine');
    });
    expect(() => lightHaptic()).not.toThrow();
  });

  it('swallows a rejection', async () => {
    impactAsync.mockImplementationOnce(() => Promise.reject(new Error('rejected')));
    expect(() => mediumHaptic()).not.toThrow();
    await Promise.resolve(); // an unhandled rejection would fail the run here
  });
});
