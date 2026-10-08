import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { StyleSheet, Text } from 'react-native';
import TabsLayout from '../../app/(tabs)/_layout';

describe('tab bar', () => {
  // expo-router's tab item pins its icon and label to the top (justifyContent flex-start, 5 pt padding) inside a fixed 49 pt bar,
  // so with an 11 pt label the content sits about 2 pt high. Devon saw it off-centre on build 2 (2026-10-08).
  it('centres each tab\'s icon and label vertically in the item', async () => {
    await renderRouter(
      { '(tabs)/_layout': TabsLayout, '(tabs)/poses': () => <Text>poses</Text>, '(tabs)/checklist': () => <Text>checklist</Text> },
      { initialUrl: '/poses' },
    );
    for (const label of ['Poses, tab, 1 of 2', 'Checklist, tab, 2 of 2']) {
      const tab = screen.getByLabelText(label);
      expect(StyleSheet.flatten(tab.props.style).justifyContent).toBe('center');
    }
  });
});
