import React from 'react';
import { TextButton } from '../ui/parts';
import { useAccount } from './AccountContext';

/** A message about the last sign-in attempt, such as an expired link. The live region is always there so it is announced. */
const AccountNoticeView: React.FC = () => {
  const { account, notice, dismissNotice } = useAccount();
  if (account.status === 'unavailable') return null;
  return (
    <div role="status" aria-live="polite" className="account-notice-region">
      {notice && (
        <div className="account-notice">
          <p>{notice.message}</p>
          <TextButton onClick={dismissNotice}>Dismiss</TextButton>
        </div>
      )}
    </div>
  );
};

export default AccountNoticeView;
