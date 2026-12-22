import React, { useEffect, useRef, useState } from 'react';
import { useAccount } from '../account/AccountContext';
import AccountNoticeView from '../account/AccountNoticeView';
import { rememberOffered, shouldOfferSignIn } from '../account/offer';
import { Pill, TextButton } from '../ui/parts';
import './profile/account.css';

/** Offered once, after a finished session, to people who are signed out. Never before someone has tried Hue. */
const SignInOffer: React.FC = () => {
  const { account, signInWithGoogle } = useAccount();
  const [showing, setShowing] = useState<boolean | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  // Kept across React's repeated effects in development, so remembering the offer does not hide it at once.
  const decided = useRef(false);

  // Decided once the account has loaded, and remembered right away so it never comes back.
  useEffect(() => {
    if (decided.current) return;
    const decision = shouldOfferSignIn(account, localStorage);
    if (decision === undefined) return;
    decided.current = true;
    if (decision) rememberOffered(localStorage);
    setShowing(decision);
  }, [account]);

  if (!showing || account.status !== 'signed-out') return null;

  const continueWithGoogle = async () => {
    setLeaving(true);
    // Back on Profile afterwards, where "Signed in as" or any problem shows.
    if (!(await signInWithGoogle('#/profile'))) setLeaving(false);
  };

  return (
    <aside className="signin-offer" aria-labelledby="signin-offer-text">
      <p id="signin-offer-text" className="t-large">Sign in to keep your sessions when you switch browsers or devices.</p>
      <AccountNoticeView />
      <div className="account-actions">
        <Pill size="md" disabled={leaving} onClick={() => void continueWithGoogle()}>Continue with Google</Pill>
        <a href="#/profile">Use an email link</a>
        <TextButton onClick={() => setShowing(false)}>Not now</TextButton>
      </div>
    </aside>
  );
};

export default SignInOffer;
