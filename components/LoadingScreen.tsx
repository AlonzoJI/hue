import React from 'react';
import { Heading } from '../ui/parts';

/** Shown while the answer is being scored. */
const LoadingScreen: React.FC = () => (
  <div className="bare">
    <div className="bare-page" style={{ justifyContent: 'center' }} role="status" aria-live="polite">
      <span className="logo">hue</span>
      <Heading main="Listening to your answer." detail="This takes a few seconds." className="fade-in" />
    </div>
  </div>
);

export default LoadingScreen;
