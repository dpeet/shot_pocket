import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Animated, StyleSheet, Text } from 'react-native';
import { FilterPanel } from '../FilterPanel';
import { createCollapseMotion, releaseVelocity, settleCollapsed } from '../FilterPanelMotion';
import { lightTokens } from '../theme';
import { GRABBER, GRABBER_ROW_HEIGHT, GRABBER_TOUCH } from '../SheetFrameGrabber';

describe('settleCollapsed', () => {
  it('follows a fast flick, whatever the position', () => {
    expect(settleCollapsed(0.9, 0.8)).toBe(true);
    expect(settleCollapsed(0.1, -0.8)).toBe(false);
  });

  it('otherwise goes to the nearer end', () => {
    expect(settleCollapsed(0.4, 0.1)).toBe(true);
    expect(settleCollapsed(0.6, -0.1)).toBe(false);
    expect(settleCollapsed(0.5, 0)).toBe(false);
  });
});

describe('releaseVelocity', () => {
  it('converts the gesture px/ms (down = positive) into progress units per second (expanded = 1)', () => {
    expect(releaseVelocity(0.5, 100)).toBeCloseTo(-5); // dragging down lowers progress
    expect(releaseVelocity(-0.2, 50)).toBeCloseTo(4);
  });

  it('is 0 before the content has been measured', () => {
    expect(releaseVelocity(1, 0)).toBe(0);
  });
});

describe('release spring', () => {
  afterEach(() => jest.restoreAllMocks());

  it('settles a release with a non-bouncing spring that carries the flick velocity', () => {
    const spring = jest.spyOn(Animated, 'spring');
    const timing = jest.spyOn(Animated, 'timing');
    const motion = createCollapseMotion(false);
    motion.setContentHeight(100);
    motion.animateTo(true, 0.5);
    expect(timing).not.toHaveBeenCalled();
    const config = spring.mock.calls[0]?.[1];
    expect(config).toMatchObject({ toValue: 0, velocity: -5, overshootClamping: true, useNativeDriver: false });
    // Critically damped (damping = 2 * sqrt(stiffness * mass)) is the "bounce 0" spring.
    expect(config?.damping).toBeCloseTo(2 * Math.sqrt((config?.stiffness ?? 0) * (config?.mass ?? 1)));
  });

  it('a tap keeps the timing curve', () => {
    const spring = jest.spyOn(Animated, 'spring');
    const timing = jest.spyOn(Animated, 'timing');
    const motion = createCollapseMotion(false);
    motion.animateTo(true);
    expect(timing).toHaveBeenCalledTimes(1);
    expect(spring).not.toHaveBeenCalled();
  });

  it('the prop-follow call after a release does not restart the spring as a timing animation', () => {
    const spring = jest.spyOn(Animated, 'spring');
    const timing = jest.spyOn(Animated, 'timing');
    const motion = createCollapseMotion(false);
    motion.setContentHeight(100);
    motion.animateTo(true, 0.5); // the release
    motion.animateTo(true); // the panel's effect, one render later, for the same target
    expect(spring).toHaveBeenCalledTimes(1);
    expect(timing).not.toHaveBeenCalled();
  });
});

describe('FilterPanel', () => {
  // The collapse animation is a real timer loop; fake timers let each test finish it before Jest tears the environment down.
  beforeEach(() => jest.useFakeTimers());
  afterEach(async () => {
    await act(async () => {
      jest.runAllTimers();
    });
    jest.useRealTimers();
  });

  const panel = (collapsed: boolean, onCollapsedChange = jest.fn()) => (
    <FilterPanel label="Lists" collapsed={collapsed} onCollapsedChange={onCollapsedChange} floating={<Text testID="fab">fab</Text>}>
      <Text testID="child">chips</Text>
    </FilterPanel>
  );

  it('shows its children and the floating slot, with the grabber announcing expanded', async () => {
    await render(panel(false));
    expect(screen.getByTestId('child')).toBeTruthy();
    expect(screen.getByTestId('fab')).toBeTruthy();
    const grabber = screen.getByTestId('filter-panel-grabber');
    expect(grabber.props.accessibilityState).toMatchObject({ expanded: true });
    expect(grabber.props.accessibilityLabel).toBe('Lists'); // the screen names it: Filters on Poses, Lists on Checklist
  });

  it('draws a 24 pt grabber row, with the 44x160 touch area overlapping the content above it', async () => {
    await render(panel(false));
    expect(StyleSheet.flatten(screen.getByTestId('filter-panel-grabber-row').props.style).height).toBe(24);
    expect(GRABBER_ROW_HEIGHT).toBe(24);
    const grabber = screen.getByTestId('filter-panel-grabber');
    // Fabric does not hit-test a Pressable's hitSlop outside its parent, so the overlap is a real absolutely positioned view (spiked in the app).
    expect(grabber.props.hitSlop).toBeUndefined();
    expect(StyleSheet.flatten(grabber.props.style)).toMatchObject({ position: 'absolute', top: -20, width: 160, height: 44 });
    expect(GRABBER_TOUCH).toEqual({ width: 160, height: 44, top: -20 });
  });

  it('keeps the pill at the row\'s vertical centre, outside the overlapping touch layer', async () => {
    await render(<FilterPanel label="Lists" collapsed={false} onCollapsedChange={() => {}}><Text>content</Text></FilterPanel>);
    const row = screen.getByTestId('filter-panel-grabber-row');
    const pill = screen.getByTestId('filter-panel-grabber-pill');
    // The pill is a child of the 24 pt row (centred by the row), not of the touch layer whose centre sits 2 pt into the row.
    expect(pill.parent).toBe(row);
    expect(screen.getByTestId('filter-panel-grabber').children).toHaveLength(0);
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ alignItems: 'center', justifyContent: 'center' });
  });

  it('shares one grabber spec with the sheets: a 36x5 pill', () => {
    expect(GRABBER).toMatchObject({ width: 36, height: 5 });
  });

  it('a tap on the grabber asks to collapse, and when collapsed asks to expand', async () => {
    const onChange = jest.fn();
    const view = await render(panel(false, onChange));
    await fireEvent.press(screen.getByTestId('filter-panel-grabber'));
    expect(onChange).toHaveBeenLastCalledWith(true);
    await view.rerender(panel(true, onChange));
    await fireEvent.press(screen.getByTestId('filter-panel-grabber'));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('hides the content from VoiceOver and touches while collapsed, but keeps the grabber and floating slot', async () => {
    await render(panel(true));
    const content = screen.getByTestId('filter-panel-content', { includeHiddenElements: true });
    expect(content.props.accessibilityElementsHidden).toBe(true);
    expect(content.props.pointerEvents).toBe('none');
    expect(screen.getByTestId('fab')).toBeTruthy();
    expect(screen.getByTestId('filter-panel-grabber').props.accessibilityState).toMatchObject({ expanded: false });
  });

  it('re-expands to the full measured height after collapsing, and measures the content out of flow so the squeezed clip cannot shrink it', async () => {
    const view = await render(panel(false));
    const layout = (height: number) => fireEvent(screen.getByTestId('filter-panel-content'), 'layout', { nativeEvent: { layout: { height } } });
    await act(async () => layout(68));
    // Out of flow: a clip height of 0 or a few points must not squeeze what the content reports (Checklist showed a 6 pt sliver).
    expect(StyleSheet.flatten(screen.getByTestId('filter-panel-content').props.style).position).toBe('absolute');
    await view.rerender(panel(true));
    await act(async () => {
      jest.runAllTimers();
    });
    expect(StyleSheet.flatten(screen.getByTestId('filter-panel-clip').props.style).height).toBe(0);
    await view.rerender(panel(false));
    await act(async () => {
      jest.runAllTimers();
    });
    expect(StyleSheet.flatten(screen.getByTestId('filter-panel-clip').props.style).height).toBe(68);
  });
});

describe('E1 chrome level', () => {
  it('the panel is L2 floating chrome with its shadow stack', async () => {
    await render(
      <FilterPanel label="Filters" collapsed={false} onCollapsedChange={() => {}}>
        <Text>x</Text>
      </FilterPanel>,
    );
    // Jest resolves the OS scheme to light.
    expect(StyleSheet.flatten(screen.getByTestId('filter-panel').props.style)).toMatchObject({
      backgroundColor: lightTokens.chrome,
      boxShadow: lightTokens.shadowChrome,
    });
  });
});
