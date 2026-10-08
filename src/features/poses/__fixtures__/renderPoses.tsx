// Screen-test harness: the Poses tab and the viewer route under a Stack, with an explicit memory-backed docs store.
// Tests that use it must also `jest.mock('../../../pack', () => require('../__fixtures__/fixturePack'))`.
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import Viewer from '../../../../app/pose/[id]';
import Poses from '../../../../app/(tabs)/poses';
import { tinySeed } from '../../../domain/__fixtures__/domainFixtures';
import { createDocsStore, type DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore, type KvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';

export function makeStore(kv: KvStore = createMemoryKvStore()): DocsStore {
  return createDocsStore({ kv, seed: tinySeed });
}

export async function renderPosesApp(store: DocsStore, initialUrl = '/poses') {
  const Layout = () => (
    <DocsProvider store={store}>
      <Stack screenOptions={{ headerShown: false }} />
    </DocsProvider>
  );
  return renderRouter({ _layout: Layout, poses: Poses, 'pose/[id]': Viewer }, { initialUrl });
}
