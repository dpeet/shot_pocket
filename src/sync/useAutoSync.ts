// Thin hook over the framework-free sync engine (D2): one engine per mounted root layout, stopped on unmount.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useDocsStore } from '../storage/useDocs';
import { createRelayClient, readRelayConfig } from './relayClient';
import { createSyncEngine } from './syncEngine';
import { getDefaultSyncStatus } from './syncStatus';

export function useAutoSync(): void {
  const store = useDocsStore();
  useEffect(() => {
    const config = readRelayConfig();
    const engine = createSyncEngine({
      store,
      client: config ? createRelayClient(config) : null,
      status: getDefaultSyncStatus(),
      appState: AppState,
    });
    engine.start();
    return () => engine.stop();
  }, [store]);
}
