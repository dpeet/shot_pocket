// Reanimated and worklets need their native runtime, which Jest has not got, so tests use the libraries' own mocks.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
// Reanimated's mock builds a fresh shared value on every render, so a value set by a gesture is lost when the screen re-renders;
// pin each hook call's value with a ref so tests see the persistence a device gives.
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock');
  const { useRef } = require('react');
  return { ...mock, useSharedValue: (init) => useRef(mock.useSharedValue(init)).current };
});
// The real sortable grid needs the Reanimated and gesture runtimes; poses.tsx imports it, so every suite gets the stand-in.
jest.mock('react-native-sortables', () => require('./src/features/poses/__fixtures__/sortablesMock'));
