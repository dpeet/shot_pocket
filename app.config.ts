// Dynamic Expo config: returns app.json unchanged, after verifying that content/active-event.ts exists
// and matches SHOTPOCKET_EVENT when set. Never runs select-content itself (Xcode loads this without the env var).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const ACTIVE_EVENT_ID_RE = /export\s+const\s+ACTIVE_EVENT_ID(?:\s*:\s*string)?\s*=\s*(?:"([^"]+)"|'([^']+)')/;

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const activeEventPath = join(projectRoot, 'content', 'active-event.ts');
  if (!existsSync(activeEventPath)) {
    throw new Error(
      'content/active-event.ts is missing. Run `npm ci` or `node scripts/select-content.ts` before building.',
    );
  }

  const contents = readFileSync(activeEventPath, 'utf8');
  const match = ACTIVE_EVENT_ID_RE.exec(contents);
  const generatedId = match?.[1] ?? match?.[2];
  if (!generatedId) {
    throw new Error(
      'Could not read ACTIVE_EVENT_ID from content/active-event.ts. Run `node scripts/select-content.ts` to regenerate it.',
    );
  }

  const requestedId = process.env.SHOTPOCKET_EVENT?.trim();
  if (requestedId && requestedId !== generatedId) {
    throw new Error(
      `SHOTPOCKET_EVENT=${JSON.stringify(requestedId)} does not match content/active-event.ts ` +
        `(ACTIVE_EVENT_ID=${JSON.stringify(generatedId)}). ` +
        `Run \`SHOTPOCKET_EVENT=${requestedId} node scripts/select-content.ts\` ` +
        `or \`SHOTPOCKET_EVENT=${requestedId} npm run ios:device\`.`,
    );
  }

  return config as ExpoConfig;
};
