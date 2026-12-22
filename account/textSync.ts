import type { Owner } from './types';

// Owned by the data controls work. This first version always says off, the default.

/** Whether this account has chosen to sync transcripts, quotes, written feedback and example sentences. */
export const getTextSync = async (owner: Owner): Promise<boolean> => {
  void owner;
  return false;
};
