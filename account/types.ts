/** Who is using Hue in this browser right now. */
export type Account =
  | { status: 'unavailable' } // Accounts are not set up in this build. Hue works signed out.
  | { status: 'loading' } // Checking for a saved sign-in. Brief, at start.
  | { status: 'signed-out' }
  | { status: 'signed-in'; userId: string; email: string | null };

/**
 * Whose data a local store holds: an account's id, or null for "this browser, signed out".
 * Undefined while the account is still loading, so nothing is read or written too early.
 */
export type Owner = string | null;

export const ownerOf = (account: Account): Owner | undefined => {
  if (account.status === 'loading') return undefined;
  return account.status === 'signed-in' ? account.userId : null;
};
