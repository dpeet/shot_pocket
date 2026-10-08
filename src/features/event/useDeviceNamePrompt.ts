// D23a: one native "Name this phone" prompt per device, because the first letter of the name marks the shots this phone
// checks, and only the person holding the phone knows whether it is D or W (iOS 16+ reports every device name as "iPhone").
// The root layout calls it; the Event row stays the place to change the name afterwards.
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { createSqliteKvStore, type KvStore } from '../../storage/kv';
import { useDocsStore } from '../../storage/useDocs';
import { normalizeDeviceName } from './eventModel';

/** Per device, never synced: set by either button so the prompt asks once. */
export const DEVICE_NAME_PROMPTED_KEY = 'app:deviceNamePrompted';

export function useDeviceNamePrompt(): void {
  const store = useDocsStore();
  useEffect(() => {
    // A kv failure must never throw or raise the storage banner (it is not the docs store), so it only warns.
    let kv: KvStore;
    try {
      kv = createSqliteKvStore();
      if (kv.getItem(DEVICE_NAME_PROMPTED_KEY) !== null) return;
    } catch (e) {
      console.warn('device name prompt: could not read the prompted flag', e);
      return;
    }
    const { deviceId, event } = store.getSnapshot();
    if ((event.deviceNames[deviceId] ?? '').trim() !== '') return;

    const markPrompted = (): void => {
      try {
        kv.setItem(DEVICE_NAME_PROMPTED_KEY, '1');
      } catch (e) {
        console.warn('device name prompt: could not record the prompted flag', e);
      }
    };
    Alert.prompt(
      'Name this phone',
      'Its first letter marks the shots you check, e.g. Devon’s iPhone.',
      [
        { text: 'Later', style: 'cancel', onPress: markPrompted },
        {
          text: 'Save',
          onPress: (value?: string) => {
            markPrompted();
            const name = normalizeDeviceName(value ?? '');
            if (name !== null) store.actions.setDeviceName(name);
          },
        },
      ],
      'plain-text',
    );
  }, [store]);
}
