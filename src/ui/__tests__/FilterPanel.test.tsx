import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { FilterPanel } from '../FilterPanel';
import { settleCollapsed } from '../FilterPanelMotion';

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

  it('the touchable grabber is itself at least 44 pt tall, because a hit slop outside a non-overflowing parent is not hit-tested on Fabric', async () => {
    await render(panel(false));
    const grabber = screen.getByTestId('filter-panel-grabber');
    expect(StyleSheet.flatten(grabber.props.style).height).toBeGreaterThanOrEqual(44);
    expect(grabber.props.hitSlop).toBeUndefined();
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
