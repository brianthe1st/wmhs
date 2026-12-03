import React, { useEffect, useRef, useState } from 'react';
import { useNotifications } from '../../context/NotificationContext';
import { useTime } from '../../context/TimeContext';
import { Badge } from './UI';

const KIND_META = {
  announcement: { icon: '📢', color: 'green' },
  assignment:   { icon: '📋', color: 'blue' },
  material:     { icon: '📄', color: 'teal' },
  grade:        { icon: '✅', color: 'amber' },
  submission:   { icon: '📥', color: 'amber' },
  password:     { icon: '🔑', color: 'red' },
  activity:     { icon: '📌', color: 'gray' },
};

export default function NotificationBell({ onSelectItem }) {
  const { activities, unreadCount, markAsSeen, markAllSeen, refreshFeed } = useNotifications();
  const { toKigali } = useTime();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) refreshFeed();
  };

  const handleClick = (item) => {
    markAsSeen(item.id);
    setOpen(false);
    if (onSelectItem) onSelectItem(item);
  };

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-bell-btn${unreadCount > 0 ? ' has-unread' : ''}`}
        onClick={toggle}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        title="Notifications"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 6-2 7-2 7h16s-2-1-2-7" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="notif-panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 14, color: 'var(--navy)' }}>Notifications</strong>
              {unreadCount > 0 && <Badge color="red">{unreadCount} new</Badge>}
            </div>
            {unreadCount > 0 && (
              <button type="button" className="notif-mark-all" onClick={markAllSeen}>
                Mark all read
              </button>
            )}
          </div>

          <div className="notif-panel-list">
            {activities.length === 0 ? (
              <div className="notif-empty">No recent activity yet.</div>
            ) : (
              activities.slice(0, 25).map(item => {
                const meta = KIND_META[item.kind] || KIND_META.activity;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`notif-item${item.unread ? ' unread' : ''}`}
                    onClick={() => handleClick(item)}
                  >
                    <span className="notif-item-ico" aria-hidden="true">{meta.icon}</span>
                    <div className="notif-item-body">
                      <div className="notif-item-top">
                        <Badge color={meta.color}>{item.badge}</Badge>
                        <span className="notif-item-time">{toKigali(item.at)}</span>
                      </div>
                      <div className="notif-item-title">{item.title}</div>
                      {item.body && <div className="notif-item-sub">{item.body}</div>}
                    </div>
                    {item.unread && <span className="notif-item-dot" aria-label="Unread" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
