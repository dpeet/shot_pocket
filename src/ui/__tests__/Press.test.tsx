import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { Press, PRESS_MS, pressedLook } from '../Press';
import { darkTokens, lightTokens } from '../theme';

// Memory kv so the default appearance store never opens sqlite.
jest.mock('../../storage/kv', () => {
  const actual = jest.requireActual('../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

describe('pressedLook (F9: surfaces go to fill, gold dims, Reduce Motion is opacity only)', () => {
  it('a transparent surface presses to fill', () => {
    expect(pressedLook('surface', undefined, darkTokens, false)).toMatchObject({ rest: darkTokens.fill + '00', pressed: darkTokens.fill, restOpacity: 1, pressedOpacity: 1 });
  });

  it('a surface already on fill presses to the pressed step, because fill on fill would not move (and line is only 1.11:1 from fill on dark)', () => {
    expect(pressedLook('surface', darkTokens.fill, darkTokens, false)).toMatchObject({ rest: darkTokens.fill, pressed: darkTokens.pressed });
  });

  it('a white light surface presses to fill', () => {
    expect(pressedLook('surface', lightTokens.floating, lightTokens, false)).toMatchObject({ rest: lightTokens.floating, pressed: lightTokens.fill });
  });

  it('gold dims to 0.85 and keeps its colour', () => {
    expect(pressedLook('gold', darkTokens.accent, darkTokens, false)).toMatchObject({ rest: darkTokens.accent, pressed: darkTokens.accent, pressedOpacity: 0.85 });
  });

  it('dim (text buttons) goes to 0.6', () => {
    expect(pressedLook('dim', undefined, darkTokens, false).pressedOpacity).toBe(0.6);
  });

  it('Reduce Motion presses a surface by opacity only, with no colour change', () => {
    const look = pressedLook('surface', darkTokens.fill, darkTokens, true);
    expect(look.pressed).toBe(look.rest);
    expect(look.pressedOpacity).toBeLessThan(1);
  });
});

describe('Press', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const style = () => StyleSheet.flatten(screen.getByTestId('p').props.style);

  it('animates opacity to the gold pressed value over the 100 ms press time and back on release', async () => {
    await render(
      <Press testID="p" feedback="gold" rest={darkTokens.accent} onPress={() => {}}>
        <Text>go</Text>
      </Press>,
    );
    expect(style().opacity).toBe(1);
    await fireEvent(screen.getByTestId('p'), 'pressIn');
    await act(async () => jest.advanceTimersByTime(PRESS_MS + 50));
    expect(style().opacity).toBeCloseTo(0.85, 2);
    await fireEvent(screen.getByTestId('p'), 'pressOut');
    await act(async () => jest.advanceTimersByTime(PRESS_MS + 50));
    expect(style().opacity).toBeCloseTo(1, 2);
  });

  it('forwards onPress and the testID, and a disabled Press rests at 0.4', async () => {
    const onPress = jest.fn();
    await render(
      <Press testID="p" feedback="gold" rest={darkTokens.accent} disabled onPress={onPress}>
        <Text>go</Text>
      </Press>,
    );
    expect(style().opacity).toBeCloseTo(0.4, 2);
    await fireEvent.press(screen.getByTestId('p'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('adds the level shadow as boxShadow when asked for an elevation', async () => {
    await render(
      <Press testID="p" feedback="gold" rest={darkTokens.accent} elevation="fab" onPress={() => {}}>
        <Text>go</Text>
      </Press>,
    );
    // Jest resolves the OS scheme to light.
    expect(style().boxShadow).toBe(lightTokens.shadowFab);
  });
});
