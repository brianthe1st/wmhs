import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { Logo } from './UI';
import NavIcon from './NavIcon';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';
import { ModernCalendar } from './ModernCalendar';

// `tab: true` = shown in the phone's bottom tab bar; the rest live under "More".
const NAV = {
  admin: [
    { key:'dashboard',      label:'Dashboard',         icon:'dashboard',     tab:true },
    { key:'classes',        label:'Classes',           icon:'classes',       tab:true },
    { key:'students',       label:'Students',          icon:'students',      tab:true },
    { key:'announcements',  label:'Announcements',     icon:'announcements', tab:true },
    { key:'teachers',       label:'Teachers',          icon:'teachers' },
    { key:'promotion',      label:'New Academic Year', icon:'graduation' },
    { key:'activity',       label:'Activity Log',      icon:'activity' },
    { key:'password',       label:'Change Password',   icon:'lock' },
  ],
  teacher: [
    { key:'dashboard',     label:'Dashboard',       icon:'dashboard', tab:true },
    { key:'classroom',     label:'My Classroom',    short:'Classroom', icon:'classroom', tab:true },
    { key:'grading',       label:'Grading',         icon:'check',     tab:true },
    { key:'reports',       label:'Reports',         icon:'chart',     tab:true },
    { key:'password',      label:'Change Password', icon:'lock' },
  ],
  student: [
    { key:'dashboard',     label:'Dashboard',       icon:'dashboard',     tab:true },
    { key:'classroom',     label:'My Classroom',    short:'Classroom',    icon:'classroom', tab:true },
    { key:'mywork',        label:'My Work',         short:'Work',         icon:'clipboard', tab:true },
    { key:'results',       label:'My Results',      short:'Results',      icon:'chart',     tab:true },
    { key:'announcements', label:'Announcements',   icon:'announcements' },
    { key:'password',      label:'Change Password', icon:'lock' },
  ],
};

export default function Layout({ activePage, setActivePage, onNavClick, onNotificationSelect, children }) {
  const { currentUser, logout } = useAuth();
  const { unseenCounts } = useNotifications();
  const [sheet, setSheet] = useState(false);

  if (!currentUser) return null;

  const nav  = NAV[currentUser.role] || [];
  const tabs = nav.filter(n => n.tab);
  const more = nav.filter(n => !n.tab);
  const initials = currentUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const title = nav.find(n => n.key === activePage)?.label || 'Portal';
  const moreActive = more.some(n => n.key === activePage);
  const moreUnseen = more.some(n => unseenCounts[n.key] > 0);
  const roleLabel = currentUser.role === 'admin' ? 'Administrator' : currentUser.role === 'teacher' ? 'Teacher' : 'Student';

  const go = (key) => {
    if (onNavClick) onNavClick(key);
    else setActivePage(key);
    setSheet(false);
    window.scrollTo(0, 0);
  };

  return (
    <div className="app-shell">
      <aside className="desktop-only sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-row">
            <Logo size={34} />
            <div>
              <strong>World Mission</strong>
              <small>HIGH SCHOOL</small>
            </div>
          </div>
        </div>

        <div className="sidebar-role">{roleLabel}</div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {nav.map(item => (
            <button
              key={item.key}
              className={`sidebar-link${activePage === item.key ? ' active' : ''}`}
              onClick={() => go(item.key)}
            >
              <span className="sidebar-icon"><NavIcon name={item.icon} /></span>
              <span>{item.label}</span>
              {unseenCounts[item.key] > 0 && <span className="sidebar-dot" aria-label="New updates" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-user">
          <div className="sidebar-user-row">
            <div className="sidebar-avatar">{initials}</div>
            <div style={{ minWidth: 0 }}>
              <div className="sidebar-user-name">{currentUser.name}</div>
              <div className="sidebar-user-email">{currentUser.email}</div>
            </div>
          </div>
          <button className="sidebar-signout" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <main className="app-main">
        <div className="desktop-only topbar">
          <h1 className="topbar-title">{title}</h1>
          <div className="topbar-right">
            <span className="topbar-school">World Mission High School</span>
            <NotificationBell onSelectItem={onNotificationSelect} />
            <ThemeToggle compact />
            <div className="topbar-avatar" title={currentUser.name}>{initials}</div>
          </div>
        </div>

        <div className="mobile-only mobile-topbar">
          <Logo size={28} />
          <h1 className="mobile-title" style={{ flex: 1, minWidth: 0, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h1>
          <NotificationBell onSelectItem={onNotificationSelect} />
          <ThemeToggle compact />
          <button onClick={() => setSheet(true)} aria-label="Account menu" className="topbar-avatar">{initials}</button>
        </div>

        {currentUser.status === 'graduated' && (
          <div className="graduated-banner">
            You have graduated. You can still view your results, but you can no longer submit or change anything.
          </div>
        )}
        <div>{children}</div>
      </main>

      <nav className="mobile-only mobile-tabbar" aria-label="Main">
        {tabs.map(item => (
          <button key={item.key} className={`mobile-tab${activePage === item.key ? ' active' : ''}`} onClick={() => go(item.key)}>
            <span className="ico"><NavIcon name={item.icon} size={20} /></span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
              {item.short || item.label.split(' ')[0]}
            </span>
            {unseenCounts[item.key] > 0 && <span className="sidebar-dot" style={{ top: 5, right: '27%' }} />}
          </button>
        ))}
        <button className={`mobile-tab${moreActive ? ' active' : ''}`} onClick={() => setSheet(true)}>
          <span className="ico"><NavIcon name="more" size={20} /></span><span>More</span>
          {moreUnseen && <span className="sidebar-dot" style={{ top: 5, right: '27%' }} />}
        </button>
      </nav>

      {sheet && (
        <>
          <div className="sheet-backdrop mobile-only" onClick={() => setSheet(false)} />
          <div className="sheet mobile-only" style={{ flexDirection: 'column' }} role="dialog" aria-label="Menu">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 8px 14px', borderBottom: '1px solid var(--line)', marginBottom: 6 }}>
              <div className="sidebar-avatar" style={{ width: 40, height: 40, flexBasis: 40 }}>{initials}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentUser.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{roleLabel}</div>
              </div>
            </div>
            {more.map(item => (
              <button key={item.key} className={`sheet-item${activePage === item.key ? ' active' : ''}`} onClick={() => go(item.key)}>
                <NavIcon name={item.icon} size={19} />
                {item.label}
                {unseenCounts[item.key] > 0 && <span className="sidebar-dot" style={{ position: 'static', marginLeft: 'auto' }} />}
              </button>
            ))}
            <ThemeToggle className="sheet-item" />
            <button className="sheet-item" onClick={logout} style={{ color: 'var(--danger)', marginTop: 6, borderTop: '1px solid var(--line)' }}>
              <NavIcon name="logout" size={19} />
              Sign out
            </button>
          </div>
        </>
      )}

      <ModernCalendar />
    </div>
  );
}
