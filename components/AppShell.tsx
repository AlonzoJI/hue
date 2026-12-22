import React from 'react';
import { SECTIONS, SECTION_LABELS, Section, routeHref } from '../utils/route';
import { streakText } from '../utils/sessions';

interface Props {
  /** The highlighted menu item, or null when none applies. */
  active: Section | null;
  streak: number;
  onNavigate: (section: Section) => void;
  children: React.ReactNode;
}

const StreakLine: React.FC<{ streak: number }> = ({ streak }) =>
  streak > 0
    ? <span><strong className="num">{streak}</strong> {streak === 1 ? 'day' : 'days'} in a row</span>
    : <span>{streakText(0)}</span>;

const MenuLinks: React.FC<Pick<Props, 'active' | 'onNavigate'>> = ({ active, onNavigate }) => (
  <>
    {SECTIONS.map(section => (
      <a
        key={section}
        href={routeHref({ name: section })}
        aria-current={active === section ? 'page' : undefined}
        onClick={event => {
          // Plain clicks stay in the app; a middle click or a modifier still opens a new tab.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onNavigate(section);
        }}
      >
        {SECTION_LABELS[section]}
      </a>
    ))}
  </>
);

/**
 * The frame around every screen that has the menu: a left menu on desktop with the streak at the
 * bottom, or a header and a text tab bar on phones.
 */
const AppShell: React.FC<Props> = ({ active, streak, onNavigate, children }) => (
  <div className="shell">
    <aside className="shell-menu">
      <span className="logo">hue</span>
      <nav aria-label="Main" className="shell-nav">
        <MenuLinks active={active} onNavigate={onNavigate} />
      </nav>
      <p className="shell-streak"><StreakLine streak={streak} /></p>
    </aside>

    <header className="shell-top">
      <span className="logo">hue</span>
      <span className="muted"><StreakLine streak={streak} /></span>
    </header>

    <main className="shell-main">{children}</main>

    <nav aria-label="Main" className="shell-tabs">
      <MenuLinks active={active} onNavigate={onNavigate} />
    </nav>
  </div>
);

export default AppShell;
