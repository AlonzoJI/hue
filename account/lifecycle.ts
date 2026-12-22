// Hooks that let sign-in, sync and data controls work together without importing each other.
// Sign-in (account/AccountContext.tsx) runs them; sync and data controls register handlers.

type BeforeSignOut = () => Promise<{ unsynced: number }>;
type AccountGone = (userId: string) => Promise<void>;
type TextSyncChanged = (userId: string, on: boolean) => void;

const beforeSignOut = new Set<BeforeSignOut>();
const accountGone = new Set<AccountGone>();
const textSyncChanged = new Set<TextSyncChanged>();

/** Before signing out: send what is waiting and say how much could not be sent. Returns an unregister function. */
export const onBeforeSignOut = (handler: BeforeSignOut) => {
  beforeSignOut.add(handler);
  return () => { beforeSignOut.delete(handler); };
};

export const runBeforeSignOut = async () => {
  const results = await Promise.all([...beforeSignOut].map(handler => handler()));
  return { unsynced: results.reduce((sum, result) => sum + result.unsynced, 0) };
};

/** After signing out or deleting the account: remove that account's data from this browser. */
export const onAccountGone = (handler: AccountGone) => {
  accountGone.add(handler);
  return () => { accountGone.delete(handler); };
};

export const runAccountGone = async (userId: string) => {
  await Promise.all([...accountGone].map(handler => handler(userId)));
};

/** The transcript setting changed. Sync uploads texts when it turns on. */
export const onTextSyncChanged = (handler: TextSyncChanged) => {
  textSyncChanged.add(handler);
  return () => { textSyncChanged.delete(handler); };
};

export const emitTextSyncChanged = (userId: string, on: boolean) => {
  textSyncChanged.forEach(handler => handler(userId, on));
};
