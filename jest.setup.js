// Reanimated and worklets need their native runtime, which Jest has not got, so tests use the libraries' own mocks.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
