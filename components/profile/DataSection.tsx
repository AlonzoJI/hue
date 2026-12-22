import React from 'react';
import type { Recording } from '../../types';

// Owned by the data controls work. Transcript setting, download of all data and account deletion.
interface Props {
  /** Every session on this device for the current owner, newest first. */
  sessions: Recording[];
}

const DataSection: React.FC<Props> = () => null;

export default DataSection;
