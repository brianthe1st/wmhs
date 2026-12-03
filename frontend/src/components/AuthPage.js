import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import { Logo, Btn, Input, ErrorMsg, Notice } from './shared/UI';
import ThemeToggle from './shared/ThemeToggle';

const PW_RULE = 'At least 8 characters, with a letter and a number.';
const pwProblem = (p) => {
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Password needs at least one letter and one number.';
  return '';
};

export default function AuthPage({ initialMode = 'login', onBack }) {
  const { login, register } = useAuth();
  const [mode, setMode]     = useState(initialMode);       // login | register | forgot
  const [form, setForm]     = useState({ email:'', password:'', name:'', joinCode:'', confirm:'' });
  const [error, setError]   = useState('');
  const [info, setInfo]     = useState('');
  const [loading, setLoading] = useState(false);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const go = (m) => { setMode(m); setError(''); setInfo(''); };

  const handleLogin = async (e) => {
    e.preventDefault(); setError(''); setLoading(true);
    try { await login(form.email.trim(), form.password); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  const handleRegister = async (e) => {
    e.preventDefault(); setError('');
    if (!form.name.trim())      return setError('Please enter your full name.');
    if (!form.email.trim())     return setError('Please enter your email.');
    const pp = pwProblem(form.password);
    if (pp) return setError(pp);
    if (form.password !== form.confirm) return setError('Passwords do not match.');
    if (!form.joinCode.trim())  return setError('Please enter your class join code.');
    setLoading(true);
    try { await register(form.name.trim(), form.email.trim(), form.password, form.joinCode.trim()); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  const handleForgot = async (e) => {
    e.preventDefault(); setError(''); setInfo('');
    if (!form.email.trim()) return setError('Enter the email you signed up with.');
    setLoading(true);
    try { const r = await api.auth.forgot(form.email.trim()); setInfo(r.message); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="auth-split">
      {/* LEFT / TOP — deep blue */}
      <div className="auth-left">
        <div className="auth-top-actions">
          {onBack && <button type="button" className="auth-back" onClick={onBack}>← Back to home</button>}
          <ThemeToggle compact />
        </div>
        <Logo size={84} />
        <h1 className="auth-title" style={{ margin: '18px 0 8px' }}>
          World Mission High School
        </h1>
        <p className="auth-motto" style={{ fontSize: 16, fontStyle: 'italic', opacity: .95, maxWidth: 350, margin: 0 }}>
          Visionary Minds, Creative Innovations
        </p>
        <p className="auth-motto" style={{ fontSize: 13, opacity: .78, marginTop: 12 }}>Student &amp; Staff Portal</p>
      </div>

      {/* RIGHT / BOTTOM — light */}
      <div className="auth-right">
        <div className="auth-card">
          {mode !== 'forgot' && (
            <div className="auth-tabs">
              <button type="button" className={`auth-tab${mode === 'login' ? ' active' : ''}`} onClick={() => go('login')}>Sign In</button>
              <button type="button" className={`auth-tab${mode === 'register' ? ' active' : ''}`} onClick={() => go('register')}>Join as Student</button>
            </div>
          )}

          <ErrorMsg message={error} />

          {mode === 'login' && (
            <form onSubmit={handleLogin}>
              <h2 className="auth-heading">Welcome back</h2>
              <p className="auth-subheading">Sign in with your school account.</p>
              <div style={{ marginTop: 22 }}>
                <Input label="Email" type="email" value={form.email} autoComplete="username"
                  onChange={e => set('email', e.target.value)} placeholder="you@school.rw" required />
                <Input label="Password" type="password" value={form.password} autoComplete="current-password"
                  onChange={e => set('password', e.target.value)} placeholder="Your password" required />
              </div>
              <Btn type="submit" size="lg" loading={loading} style={{ width: '100%' }}>Sign In</Btn>
              <div style={{ textAlign: 'center', marginTop: 10 }}>
                <button type="button" className="auth-link-btn" onClick={() => go('forgot')}>Forgot password?</button>
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister}>
              <h2 className="auth-heading">Join your class</h2>
              <p className="auth-subheading">Use the join code given by the school office.</p>
              <div style={{ marginTop: 22 }}>
                <Input label="Full Name" value={form.name} autoComplete="name" onChange={e => set('name', e.target.value)} placeholder="Your full name" required />
                <Input label="Email" type="email" value={form.email} autoComplete="username" onChange={e => set('email', e.target.value)} placeholder="you@example.com" required />
                <Input label="Class Join Code" value={form.joinCode} onChange={e => set('joinCode', e.target.value)} placeholder="e.g. XK7-R2" required />
                <Input label="Password" type="password" value={form.password} autoComplete="new-password" onChange={e => set('password', e.target.value)} placeholder={PW_RULE} required />
                <Input label="Confirm Password" type="password" value={form.confirm} autoComplete="new-password" onChange={e => set('confirm', e.target.value)} placeholder="Repeat password" required />
              </div>
              <Btn type="submit" size="lg" loading={loading} style={{ width: '100%' }}>Create Account</Btn>
              <p className="auth-hint">Your join code is given to you by the school office.</p>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot}>
              <h2 className="auth-heading">Forgot your password?</h2>
              <p className="auth-subheading" style={{ lineHeight: 1.6 }}>
                Enter your email. The school office will be notified and will give you a temporary password in person.
              </p>
              <div style={{ marginTop: 20 }}>
                <Notice tone="ok">{info}</Notice>
                <Input label="Email" type="email" value={form.email} autoComplete="username" onChange={e => set('email', e.target.value)} placeholder="you@school.rw" required />
              </div>
              <Btn type="submit" size="lg" loading={loading} style={{ width: '100%' }}>Ask the office for a reset</Btn>
              <div style={{ textAlign: 'center', marginTop: 10 }}>
                <button type="button" className="auth-link-btn" onClick={() => go('login')}>← Back to sign in</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
