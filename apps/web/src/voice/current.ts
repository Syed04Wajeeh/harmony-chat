import { CallController } from './call.js';

/** Plain http on a home network has no `randomUUID`. */
const newSession = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** This tab's one call. */
export const call = new CallController({
  loadEngine: () => import('./engine.js'),
  session: newSession(),
});
call.start();
