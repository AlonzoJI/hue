import React, { useEffect, useState } from 'react';
import type { Recording } from '../../types';
import { supabase } from '../../lib/supabase';
import { useAccount } from '../../account/AccountContext';
import { getTextSync, setTextSync } from '../../account/textSync';
import { buildExport, exportBlob, exportFileName, saveFile } from '../../account/exportData';
import { deleteAccount } from '../../account/deleteAccount';
import { ErrorText, Heading, Note, Pill, TextButton, TextField } from '../../ui/parts';
import './data.css';

// Owned by the data controls work. Transcript setting, download of all data and account deletion.
interface Props {
  /** Every session on this device for the current owner, newest first. */
  sessions: Recording[];
}

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const TranscriptSetting: React.FC<{ userId: string }> = ({ userId }) => {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOn(null);
    setMessage(null);
    setError(null);
    getTextSync(userId).then(value => { if (!cancelled) setOn(value); });
    return () => { cancelled = true; };
  }, [userId]);

  const change = async (next: boolean) => {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await setTextSync(userId, next);
      setOn(next);
      setMessage(next
        ? 'Transcripts and written feedback will sync to your account.'
        : "Synced transcripts were deleted. They're still on this device.");
    } catch {
      setError(next
        ? "That didn't save. Check your connection and try again."
        : "Synced transcripts couldn't be deleted just now. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="data-block">
      <label className="data-check">
        <input
          type="checkbox"
          checked={on === true}
          disabled={on === null || saving}
          onChange={e => change(e.target.checked)}
          aria-describedby="data-sync-text-note"
        />
        <span className="data-check-label">Sync transcripts and written feedback</span>
      </label>
      <div className="data-check-notes">
        <Note id="data-sync-text-note">
          This covers what you said, quotes, written feedback and example sentences. It's off unless you turn it on.
        </Note>
        {message && <Note role="status" style={{ color: 'var(--ink)' }}>{message}</Note>}
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </div>
  );
};

const DownloadData: React.FC<{ sessions: Recording[]; signedIn: { userId: string; email: string | null } | null }> = ({ sessions, signedIn }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await buildExport({
        sessions,
        storage: localStorage,
        account: signedIn && supabase ? { client: supabase, ...signedIn } : undefined,
      });
      saveFile(exportBlob(data), exportFileName());
    } catch {
      setError(signedIn
        ? "Your account's data couldn't be read just now. Check your connection and try again."
        : "The file couldn't be made. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="data-block">
      <TextButton style={{ alignSelf: 'flex-start' }} onClick={download} disabled={busy}>
        {busy ? 'Getting your data ready' : 'Download all your data'}
      </TextButton>
      <Note>
        {signedIn
          ? 'One file with your sessions, transcripts and settings from this browser, and everything saved in your account.'
          : 'One file with your sessions, transcripts and settings from this browser.'}
      </Note>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
};

const CONFIRM_WORD = 'delete';

const DeleteAccount: React.FC = () => {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim().toLowerCase() === CONFIRM_WORD;

  const keep = () => {
    setConfirming(false);
    setTyped('');
    setError(null);
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (failure) {
      setError(errorText(failure, 'Your account could not be deleted just now. Please try again.'));
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <div className="data-block">
        <TextButton style={{ alignSelf: 'flex-start' }} onClick={() => setConfirming(true)}>Delete account</TextButton>
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby="data-delete-title" className="data-block data-delete">
      <p id="data-delete-title" className="t-large">Delete your account?</p>
      <Note>
        This deletes your account and everything saved in it: sessions, words, recall history and synced transcripts.
        This browser's copy of the account's data goes too. It can't be undone.
      </Note>
      <TextField
        id="data-delete-confirm"
        label={`Type "${CONFIRM_WORD}" to confirm`}
        value={typed}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={busy}
        onChange={e => setTyped(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && confirmed && !busy) remove(); }}
      />
      <div className="data-actions">
        <Pill size="md" disabled={!confirmed || busy} onClick={remove}>
          {busy ? 'Deleting your account' : 'Delete my account'}
        </Pill>
        <TextButton onClick={keep} disabled={busy}>Keep my account</TextButton>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
};

const DataSection: React.FC<Props> = ({ sessions }) => {
  const { account } = useAccount();
  const signedIn = account.status === 'signed-in' ? { userId: account.userId, email: account.email } : null;

  return (
    <section aria-labelledby="profile-data" className="data-section">
      <Heading as="h2" size="title" id="profile-data" main="Your data" />
      {signedIn && <TranscriptSetting userId={signedIn.userId} />}
      <DownloadData sessions={sessions} signedIn={signedIn} />
      {signedIn && <DeleteAccount />}
      <a href="/privacy.html" className="text-btn" style={{ alignSelf: 'flex-start' }}>What Hue keeps, and where</a>
    </section>
  );
};

export default DataSection;
