import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { Card, CardButtonRow, CardRow, CardSwitchRow } from '../Card';
import { Chip } from '../Chip';
import { Floating } from '../Floating';
import { IconCircleButton } from '../IconCircleButton';
import { PillButton } from '../PillButton';
import { SectionLabel } from '../SectionLabel';
import { SEGMENT_HIT_HEIGHT, SEGMENT_VISIBLE_HEIGHT, TRACK_HEIGHT, Segmented } from '../Segmented';
import { SHEET_HEADER_INSET, SHEET_INSET } from '../SheetFrame';
import { TEXT_BUTTON_INSET, TextButton } from '../TextButton';
import { WHO_DISC_SIZE, WhoDisc, whoDiscLook } from '../WhoDisc';
import { MIN_TARGET, darkTokens, lightTokens } from '../theme';

// Memory kv so the default appearance store never opens sqlite.
jest.mock('../../storage/kv', () => {
  const actual = jest.requireActual('../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

// Jest resolves the OS scheme to light, so the light tokens are the ones a themed component renders with.
const t = lightTokens;
const flat = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

describe('Segmented (S1)', () => {
  const options = [
    { value: 'a', label: 'System', testID: 'seg-a' },
    { value: 'b', label: 'Light', testID: 'seg-b' },
    { value: 'c', label: 'Dark', testID: 'seg-c' },
  ];

  it('is a 36 pt track around 32 pt segments, and each segment is a 44 pt target', () => {
    expect([TRACK_HEIGHT, SEGMENT_VISIBLE_HEIGHT, SEGMENT_HIT_HEIGHT]).toEqual([36, 32, 44]);
  });

  it('marks the selected option and reports a change', async () => {
    const onChange = jest.fn();
    await render(<Segmented options={options} value="b" onChange={onChange} />);
    expect(screen.getByTestId('seg-b').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('seg-a').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('seg-c'));
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('the plain control is a radiogroup of radios, with the selected one checked', async () => {
    await render(<Segmented options={options} value="b" onChange={() => {}} accessibilityLabel="Appearance" />);
    expect(screen.getByLabelText('Appearance').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByTestId('seg-b').props.accessibilityRole).toBe('radio');
    expect(screen.getByTestId('seg-b').props.accessibilityState).toMatchObject({ checked: true, selected: true });
    expect(screen.getByTestId('seg-a').props.accessibilityState).toMatchObject({ checked: false, selected: false });
  });

  it('only the tall list switcher is a tablist of tabs', async () => {
    const tall = [{ value: 'all', label: 'All', testID: 'sw-all', count: '0/45' }];
    await render(<Segmented tall options={tall} value="all" onChange={() => {}} accessibilityLabel="Switch list" />);
    expect(screen.getByLabelText('Switch list').props.accessibilityRole).toBe('tablist');
    expect(screen.getByTestId('sw-all').props.accessibilityRole).toBe('tab');
    expect(screen.getByTestId('sw-all').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('every segment target is at least 44 pt tall', async () => {
    await render(<Segmented options={options} value="a" onChange={() => {}} />);
    expect(flat('seg-a').height).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('the tall variant shows each option count line and keeps the accessibility label', async () => {
    const tall = [
      { value: 'all', label: 'All', testID: 'sw-all', count: '0/45', accessibilityLabel: 'All lists overview, 0/45 done' },
      { value: 'A', label: 'A', testID: 'sw-A', count: '0/14' },
    ];
    await render(<Segmented tall options={tall} value="all" onChange={() => {}} />);
    expect(screen.getByText('0/45')).toBeTruthy();
    // textMuted on the fill track is under the label floor on dark (Lc 57.5), so an unselected count is plain text ink.
    expect(StyleSheet.flatten(screen.getByText('0/14').props.style).color).toBe(t.text);
    expect(screen.getByTestId('sw-all').props.accessibilityLabel).toBe('All lists overview, 0/45 done');
  });
});

describe('Chip', () => {
  it('an unselected chip is a borderless 44 pt fill pill and a selected one is gold with ink', async () => {
    await render(
      <>
        <Chip testID="c1" label="Pre" selected={false} onPress={() => {}} />
        <Chip testID="c2" label="Post" selected onPress={() => {}} />
      </>,
    );
    expect(flat('c1')).toMatchObject({ minHeight: 44, borderRadius: 22 });
    expect(flat('c1').borderWidth ?? 0).toBe(0);
    expect(screen.getByTestId('c2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Post').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: t.accentInk })]));
  });

  it('forwards the press', async () => {
    const onPress = jest.fn();
    await render(<Chip testID="c1" label="Pre" selected={false} onPress={onPress} />);
    await fireEvent.press(screen.getByTestId('c1'));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('PillButton', () => {
  it('is 44 pt and fully round, gold when primary and fill when secondary', async () => {
    await render(
      <>
        <PillButton testID="p1" label="Add shot" variant="primary" onPress={() => {}} />
        <PillButton testID="p2" label="Show used" variant="secondary" onPress={() => {}} />
      </>,
    );
    expect(flat('p1')).toMatchObject({ minHeight: 44, borderRadius: 22 });
    expect(flat('p2')).toMatchObject({ minHeight: 44, borderRadius: 22 });
  });
});

describe('IconCircleButton', () => {
  it('is a 44 pt circle with the L3 shadow', async () => {
    await render(<IconCircleButton testID="gear" symbol="gearshape" label="Event settings" onPress={() => {}} />);
    expect(flat('gear')).toMatchObject({ width: 44, height: 44, borderRadius: 22, boxShadow: t.shadowFloating });
    expect(screen.getByTestId('gear').props.accessibilityLabel).toBe('Event settings');
  });

  it('can be forced to the dark tokens for the always-dark pose viewer', async () => {
    await render(<IconCircleButton testID="x" symbol="xmark" label="Close" tokens={darkTokens} onPress={() => {}} />);
    expect(flat('x').boxShadow).toBe(darkTokens.shadowFloating);
  });
});

describe('text button ink alignment', () => {
  it('the sheet header Cancel ink lands on the body inset (16), not 20', () => {
    expect(SHEET_HEADER_INSET + TEXT_BUTTON_INSET).toBe(SHEET_INSET);
    expect(SHEET_INSET).toBe(16);
  });
});

describe('TextButton', () => {
  it('is at least 44 pt tall and shows the label', async () => {
    const onPress = jest.fn();
    await render(<TextButton testID="tb" label="Undo" tone="accent" onPress={onPress} />);
    expect(flat('tb').minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(screen.getByTestId('tb'));
    expect(onPress).toHaveBeenCalled();
  });

  it('colours the label by tone: accent text, danger, muted', async () => {
    await render(
      <>
        <TextButton label="a" tone="accent" onPress={() => {}} />
        <TextButton label="d" tone="danger" onPress={() => {}} />
        <TextButton label="m" tone="muted" onPress={() => {}} />
      </>,
    );
    const colour = (label: string) => StyleSheet.flatten(screen.getByText(label).props.style).color;
    expect([colour('a'), colour('d'), colour('m')]).toEqual([t.accentText, t.danger, t.textMuted]);
  });

  it('a disabled button does not fire', async () => {
    const onPress = jest.fn();
    await render(<TextButton testID="tb" label="Save" tone="accent" disabled onPress={onPress} />);
    await fireEvent.press(screen.getByTestId('tb'));
    expect(onPress).not.toHaveBeenCalled();
    // Pressable derives the disabled accessibility state from `disabled`, so callers need not pass it.
    expect(screen.getByTestId('tb').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('Card and rows', () => {
  it('Card is an L1 surface with radius 14, no border and the surface shadow', async () => {
    await render(
      <Card testID="card">
        <Text>x</Text>
      </Card>,
    );
    const style = flat('card');
    expect(style).toMatchObject({ backgroundColor: t.surface, borderRadius: 14, boxShadow: t.shadowSurface });
    expect(style.borderWidth ?? 0).toBe(0);
  });

  it('a value row is 52 pt, a segmented row 56 pt', async () => {
    await render(
      <Card>
        <CardRow testID="r1" label="Saving">
          <Text>OK</Text>
        </CardRow>
        <CardRow testID="r2" label="Appearance" tall last>
          <Text>seg</Text>
        </CardRow>
      </Card>,
    );
    expect(flat('r1').minHeight).toBe(52);
    expect(flat('r2').minHeight).toBe(56);
  });

  it('a switch row passes the testID to the switch and reports a change', async () => {
    const onChange = jest.fn();
    await render(
      <Card>
        <CardSwitchRow label="Hide used" testID="sw" value={false} onChange={onChange} last />
      </Card>,
    );
    await fireEvent(screen.getByTestId('sw'), 'valueChange', true);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('a button row fires, and a danger one is red', async () => {
    const onPress = jest.fn();
    await render(
      <Card>
        <CardButtonRow label="Clear used poses" testID="btn" tone="danger" onPress={onPress} last />
      </Card>,
    );
    await fireEvent.press(screen.getByTestId('btn'));
    expect(onPress).toHaveBeenCalled();
    expect(StyleSheet.flatten(screen.getByText('Clear used poses').props.style).color).toBe(t.danger);
    expect(flat('btn').minHeight).toBe(52);
  });
});

describe('SectionLabel', () => {
  it('is 13/600 uppercase muted, and a header role on request', async () => {
    await render(<SectionLabel header>Display</SectionLabel>);
    const label = screen.getByText('Display');
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6, color: t.textMuted });
    expect(label.props.accessibilityRole).toBe('header');
  });
});

describe('SectionLabel hint', () => {
  it('keeps the hint in normal case beside the uppercase label', async () => {
    await render(<SectionLabel hint="up to 3">Looks</SectionLabel>);
    const label = screen.getByText(/Looks/);
    expect(StyleSheet.flatten(label.props.style).textTransform).toBe('uppercase');
    const hint = screen.getByText('· up to 3');
    expect(StyleSheet.flatten(hint.props.style)).toMatchObject({ textTransform: 'none', letterSpacing: 0 });
  });
});

describe('Floating', () => {
  it('is an L3 surface with the object shadow (the FAB gets its L4 shadow from Press)', async () => {
    await render(<Floating testID="f1" />);
    expect(flat('f1')).toMatchObject({ backgroundColor: t.floating, boxShadow: t.shadowFloating });
  });
});

describe('WhoDisc', () => {
  it('this phone is a hollow ring with a muted letter, the other phone a line-filled disc with a bright letter', () => {
    expect(whoDiscLook(t, true)).toEqual({ ring: true, borderColor: t.ringIdle, backgroundColor: t.bg, letterColor: t.textMuted });
    expect(whoDiscLook(t, false)).toEqual({ ring: false, borderColor: undefined, backgroundColor: t.line, letterColor: t.text });
  });

  it('renders 22 pt with the letter', async () => {
    await render(<WhoDisc testID="who" letter="D" self={false} />);
    expect(WHO_DISC_SIZE).toBe(22);
    expect(flat('who')).toMatchObject({ width: 22, height: 22, borderRadius: 11 });
    expect(screen.getByText('D')).toBeTruthy();
  });
});
