import React, { useState, useSyncExternalStore } from 'react';
import { Actions, ErrorText, Note, Pill, TextButton } from '../ui/parts';
import {
  acceptSignedOutSessions, declineSignedOutSessions, getState, subscribe,
} from '../store/sessionStore';

const sessionsText = (count: number) => (count === 1 ? 'the session' : `the ${count} sessions`);

/** Messages about syncing, above the screen's content on every screen with the menu. Usually nothing. */
const SyncNotices: React.FC = () => {
  const state = useSyncExternalStore(subscribe, getState);
  const [adding, setAdding] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  const signedIn = typeof state.owner === 'string';
  if (!signedIn || !state.ready) return null;

  const offer = state.signedOutOffer;
  // Only mention syncing when it is held up: offline, or the last try failed.
  const heldUp = !state.online || state.syncFailed;
  const clearWaiting = state.clearPending && heldUp;
  const sessionsWaiting = state.waiting > 0 && heldUp;
  // Online but failing again and again: say so, rather than retrying out of sight forever.
  const stuck = state.online && state.failedInARow >= 3;
  const heldBack = state.heldBack > 0;
  if (offer === 0 && !clearWaiting && !sessionsWaiting && !stuck && !heldBack) return null;

  const add = async () => {
    setAdding(true);
    setAddFailed(false);
    try {
      await acceptSignedOutSessions();
    } catch {
      setAddFailed(true);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="sync-notices" style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 32 }}>
      {offer > 0 && (
        <section aria-labelledby="sync-offer-title" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p id="sync-offer-title" className="t-large">
            Add {sessionsText(offer)} from this browser to your account?
          </p>
          <Note>
            {offer === 1 ? 'It was' : 'They were'} saved here while no one was signed in. If other people use this
            browser, {offer === 1 ? 'it' : 'some'} may be theirs.
          </Note>
          <Actions gap={20} style={{ alignItems: 'center', rowGap: 12 }}>
            <Pill size="md" onClick={add} disabled={adding}>{adding ? 'Adding' : 'Add them'}</Pill>
            <TextButton onClick={declineSignedOutSessions} disabled={adding}>Keep them separate</TextButton>
          </Actions>
          {addFailed && <ErrorText>Those sessions couldn't be added. They're still in this browser; try again.</ErrorText>}
        </section>
      )}
      {clearWaiting && (
        <Note role="status">
          Your history is cleared on this device. It will be cleared from your account as soon as Hue can reach it.
        </Note>
      )}
      {sessionsWaiting && (
        <Note role="status">
          {state.waiting === 1 ? 'One session is' : `${state.waiting} sessions are`} saved here and not in your
          account yet. {state.online ? 'Hue will keep trying.' : "They'll go up when you're back online."}
        </Note>
      )}
      {stuck && !sessionsWaiting && (
        <Note role="status">
          Hue can't reach your account right now. Everything is still saved in this browser, and Hue will keep trying.
        </Note>
      )}
      {heldBack && (
        <Note role="status">
          Some practice couldn't be saved to your account. It's still in this browser, and you can download it from Profile.
        </Note>
      )}
    </div>
  );
};

export default SyncNotices;
