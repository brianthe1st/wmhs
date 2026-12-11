import React, { useEffect, useId, useRef } from 'react';

export function Badge({ children, color = 'blue' }) {
  return (
    <span className={`ui-badge ui-badge--${color}`}>{children}</span>
  );
}

export function Btn({ children, onClick, variant = 'primary', size = 'md', disabled, style = {}, type = 'button', loading, title }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      title={title}
      className={`ui-btn ui-btn--${variant} ui-btn--${size}`}
      style={style}
    >
      {loading ? (size === 'sm' ? '…' : 'Please wait…') : children}
    </button>
  );
}

export function Card({ children, style = {}, padding }) {
  return (
    <div className="ui-card" style={{ ...(padding ? { padding } : {}), ...style }}>
      {children}
    </div>
  );
}

export function Input({ label, type = 'text', value, onChange, placeholder, required, error, style = {}, autoComplete, maxLength, inputMode, name, id }) {
  const [show, setShow] = React.useState(false);
  const autoId = useId();
  const inputId = id || autoId;
  const errorId = error ? `${inputId}-error` : undefined;
  const isPassword = type === 'password';
  const inputType = isPassword ? (show ? 'text' : 'password') : type;

  return (
    <div className="ui-field">
      {label && (
        <label className="ui-label" htmlFor={inputId}>
          {label}{required && <span className="ui-required">*</span>}
        </label>
      )}
      <div className="ui-input-wrap">
        <input
          id={inputId}
          type={inputType}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          maxLength={maxLength}
          inputMode={inputMode}
          name={name}
          required={required}
          aria-invalid={!!error}
          aria-describedby={errorId}
          className={`ui-input${error ? ' ui-input--error' : ''}`}
          style={{ ...(isPassword ? { paddingRight: 46 } : {}), ...style }}
        />
        {isPassword && (
          <button
            type="button"
            className="ui-password-toggle"
            onClick={() => setShow(v => !v)}
            aria-label={show ? 'Hide password' : 'Show password'}
            aria-controls={inputId}
          >
            {show ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                <path d="M9.9 4.2A10.7 10.7 0 0 1 12 4c5 0 9 4.5 10 8a13 13 0 0 1-2.2 3.6M6.2 6.2C4.3 7.5 3 9.6 2 12c1 3.5 5 8 10 8a10 10 0 0 0 4.1-.9" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8-10-8-10-8z" /><circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        )}
      </div>
      {error && <p className="ui-field-error" id={errorId}>{error}</p>}
    </div>
  );
}

export function Textarea({ label, value, onChange, placeholder, rows = 4, required, maxLength, style = {}, id }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className="ui-field">
      {label && (
        <label className="ui-label" htmlFor={inputId}>
          {label}{required && <span className="ui-required">*</span>}
        </label>
      )}
      <textarea
        id={inputId}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={rows}
        maxLength={maxLength}
        required={required}
        className="ui-textarea"
        style={style}
      />
    </div>
  );
}

export function Select({ label, value, onChange, options, required, style = {}, id }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className="ui-field">
      {label && (
        <label className="ui-label" htmlFor={inputId}>
          {label}{required && <span className="ui-required">*</span>}
        </label>
      )}
      <select id={inputId} value={value} onChange={onChange} required={required} className="ui-select" style={style}>
        {(options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }) {
  return (
    <div className="ui-search">
      <span className="ui-search-icon" aria-hidden="true">⌕</span>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button type="button" className="ui-search-clear" onClick={() => onChange('')} aria-label="Clear search">×</button>}
    </div>
  );
}

export function Modal({ title, children, onClose, width = 520 }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const prev = document.activeElement;
    const node = dialogRef.current;
    const focusable = () => node ? Array.from(node.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(el => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true') : [];
    const first = focusable()[0];
    (first || node)?.focus?.();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (onCloseRef.current) onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) { e.preventDefault(); node?.focus?.(); return; }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (prev && typeof prev.focus === 'function') prev.focus();
    };
  }, []);

  return (
    <div
      className="modal-backdrop ui-modal-backdrop"
      onMouseDown={e => { if (e.target === e.currentTarget && onClose) onClose(); }}
    >
      <div
        ref={dialogRef}
        className="modal-content ui-modal"
        style={{ maxWidth: width }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : 'Dialog'}
        tabIndex={-1}
      >
        <div className="ui-modal-header">
          <h3 className="ui-modal-title" id={titleId}>{title}</h3>
          {onClose && (
            <button type="button" onClick={onClose} className="ui-modal-close" aria-label="Close dialog">A-</button>
          )}
        </div>
        <div className="ui-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Notice({ children, tone = 'info' }) {
  if (!children) return null;
  return <div className={`ui-notice ui-notice--${tone}`}>{children}</div>;
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function StatCard({ label, value, color = 'var(--blue)', bg = 'var(--tint-blue)' }) {
  return (
    <div className="ui-stat" style={{ '--stat-color': color, '--stat-bg': bg }}>
      <div className="ui-stat-label">{label}</div>
      <div className="ui-stat-value">{value ?? '—'}</div>
    </div>
  );
}

export function Empty({ message = 'Nothing here yet.' }) {
  return <div className="ui-empty">{message}</div>;
}

export function ErrorMsg({ message }) {
  if (!message) return null;
  return <div className="ui-error" role="alert">{message}</div>;
}

export function Spinner() {
  return (
    <div className="ui-spinner" role="status" aria-label="Loading">
      <div className="ui-spinner-ring" />
    </div>
  );
}

export function Page({ children, style = {} }) {
  return <div className="ui-page" style={style}>{children}</div>;
}

export function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="ui-section-header">
      <div>
        <h2 className="ui-section-title">{title}</h2>
        {subtitle && <p className="ui-section-subtitle">{subtitle}</p>}
      </div>
      {action && <div className="ui-section-action">{action}</div>}
    </div>
  );
}

export function ScoreChip({ score, maxScore }) {
  if (score === null || score === undefined) return <Badge color="gray">Not graded</Badge>;
  const pct = maxScore > 0 ? score / maxScore : 0;
  return <Badge color={pct >= 0.7 ? 'green' : pct >= 0.5 ? 'amber' : 'red'}>{score}/{maxScore}</Badge>;
}

export const TAGS = ['Incomplete', 'Wrong format', 'Missing parts'];
export function TagChip({ tag }) {
  if (!tag) return null;
  return <Badge color="amber">{tag}</Badge>;
}

export function FileIcon({ type }) {
  const label = (type || 'file').slice(0, 4).toUpperCase();
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      minWidth: 30, height: 24, padding: '0 5px', borderRadius: 6,
      background: 'var(--surface-2)', border: '1px solid var(--line)',
      color: 'var(--muted)', fontSize: 9, fontWeight: 700, letterSpacing: '.3px'
    }}>
      {label}
    </span>
  );
}

export function Linkify({ text }) {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return (
    <>
      {parts.map((part, i) => part.match(urlRegex)
        ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="ui-link">{part}</a>
        : part)}
    </>
  );
}

export function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB',
    { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtDateShort(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Logo({ size = 40, style = {} }) {
  return (
    <img
      src="/logo-512.png"
      alt="WMHS Logo"
      style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0, ...style }}
    />
  );
}
