import React, { useEffect, useState } from 'react';
import { useAccount } from '../../account/AccountContext';
import AccountNoticeView from '../../account/AccountNoticeView';
import { checkEmail, secondsUntilResend, waitText } from '../../account/emailLink';
import type { SignOutCheck } from '../../account/lifecycle';
import { ErrorText, Heading, Note, Pill, TextButton, TextField } from '../../ui/parts';
import './account.css';

const sessionsText = (count: number) => (count === 1 ? '1 session hasn\'t' : `${count} sessions haven't`);

/** What signing out now would remove from this browser, one plain sentence each. */
const lossLines = (check: SignOutCheck) => [
  check.unsynced > 0 && `${sessionsText(check.unsynced)} fully reached your account yet.`,
  check.clearPending && "Clearing your history hasn't reached your account yet.",
  check.textsOnlyHere > 0 && (check.textsOnlyHere === 1
    ? 'The transcript and written feedback for 1 session are only on this browser.'
    : `The transcripts and written feedback for ${check.textsOnlyHere} sessions are only on this browser.`),
].filter((line): line is string => typeof line === 'string');

const EmailLinkForm: React.FC = () => {
  const { sendEmailLink } = useAccount();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);

  const send = async (address: string) => {
    const wait = sentTo === address ? secondsUntilResend(sentAt, Date.now()) : 0;
    if (wait > 0) {
      setError(waitText(wait));
      return;
    }
    setSending(true);
    setError(null);
    const result = await sendEmailLink(address);
    setSending(false);
    if ('message' in result) {
      setError(result.message);
      return;
    }
    setSentTo(address);
    setSentAt(Date.now());
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const checked = checkEmail(email);
    if ('message' in checked) {
      setError(checked.message);
      return;
    }
    void send(checked.email);
  };

  if (sentTo) {
    return (
      <div className="account-email">
        <p className="t-large" role="status">Check your inbox at {sentTo}. The link works for an hour.</p>
        {error && <ErrorText>{error}</ErrorText>}
        <div className="account-actions">
          <TextButton disabled={sending} onClick={() => void send(sentTo)}>Send it again</TextButton>
          <TextButton onClick={() => { setSentTo(null); setError(null); }}>Use a different email</TextButton>
        </div>
      </div>
    );
  }

  return (
    <form className="account-email" onSubmit={onSubmit} noValidate>
      <TextField
        id="account-email"
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={email}
        onChange={e => { setEmail(e.target.value); setError(null); }}
        invalid={!!error}
        hintId="account-email-note"
        hint="We'll send a link that signs you in. No password."
      />
      {error && <ErrorText>{error}</ErrorText>}
      <div className="account-actions">
        <Pill type="submit" size="md" variant="quiet" disabled={sending}>{sending ? 'Sending…' : 'Email me a link'}</Pill>
      </div>
    </form>
  );
};

const SignedIn: React.FC<{ email: string | null }> = ({ email }) => {
  const { signOut, confirmSignOut, cancelSignOut, signOutState } = useAccount();

  if (signOutState.step === 'unsynced') {
    return (
      <div role="group" aria-label="Confirm signing out" className="account">
        <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {lossLines(signOutState.check).map(line => <p key={line} className="t-large">{line}</p>)}
          <p className="t-large">If you sign out now, they'll be removed from this browser.</p>
          {signOutState.check.textsOnlyHere > 0 && (
            <Note>To keep transcripts in your account, turn on transcript sync under Your data first.</Note>
          )}
        </div>
        <div className="account-actions">
          <Pill size="md" onClick={cancelSignOut}>Stay signed in</Pill>
          <TextButton onClick={() => void confirmSignOut()}>Sign out anyway</TextButton>
        </div>
      </div>
    );
  }

  const busy = signOutState.step === 'checking' || signOutState.step === 'signing-out';
  return (
    <>
      <p className="account-signed-in">{email ? `Signed in as ${email}` : 'Signed in'}</p>
      <div className="account-actions">
        <TextButton disabled={busy} onClick={() => void signOut()}>{busy ? 'Signing out…' : 'Sign out'}</TextButton>
      </div>
    </>
  );
};

/** Google and the email link. Used in Profile and on the first welcome step. */
export const SignInChoices: React.FC = () => {
  const { signInWithGoogle } = useAccount();
  const [leaving, setLeaving] = useState(false);

  // Coming back to this page with the back button after leaving for Google.
  useEffect(() => {
    const onShow = () => setLeaving(false);
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const continueWithGoogle = async () => {
    setLeaving(true);
    // When it could not start, the notice says why.
    if (!(await signInWithGoogle())) setLeaving(false);
  };

  return (
    <>
      <div className="account-actions">
        <Pill size="md" disabled={leaving} onClick={() => void continueWithGoogle()}>Continue with Google</Pill>
      </div>
      <EmailLinkForm />
    </>
  );
};

const AccountSection: React.FC = () => {
  const { account } = useAccount();
  if (account.status === 'unavailable' || account.status === 'loading') return null;

  return (
    <section aria-labelledby="profile-account" className="account">
      <Heading as="h2" size="title" id="profile-account" main="Account" />
      <AccountNoticeView />
      {account.status === 'signed-in' ? <SignedIn email={account.email} /> : (
        <>
          <Note>Keep your sessions when you switch browsers or devices.</Note>
          <SignInChoices />
        </>
      )}
    </section>
  );
};

export default AccountSection;
