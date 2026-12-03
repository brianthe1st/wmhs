import React from 'react';
import ThemeToggle from './shared/ThemeToggle';
import './LandingPage.css';

function FeatureIcon({ type }) {
  const props = {
    width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  if (type === 'work') {
    return <svg {...props}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1" /><path d="M9 10h6M9 14h6" /></svg>;
  }
  if (type === 'grades') {
    return <svg {...props}><path d="M4 20h16" /><rect x="6" y="12" width="3" height="6" rx="1" /><rect x="11" y="8" width="3" height="10" rx="1" /><rect x="16" y="4" width="3" height="14" rx="1" /></svg>;
  }
  return <svg {...props}><path d="M18 8a6 6 0 0 0-12 0c0 6-2 7-2 7h16s-2-1-2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>;
}

const FEATURES = [
  {
    icon: 'work',
    title: 'Assignments & tests',
    text: 'See what is due and answer multiple-choice, written, or mixed questions in one place.',
  },
  {
    icon: 'grades',
    title: 'Results & feedback',
    text: 'View grades and teacher comments as soon as they are added.',
  },
  {
    icon: 'updates',
    title: 'Updates & calendar',
    text: 'Read school announcements and keep track of important dates.',
  },
];

export default function LandingPage({ onEnter }) {
  const enter = (mode) => () => onEnter(mode);

  return (
    <div className="lp-page" id="top">
      <header className="lp-header">
        <div className="lp-container lp-nav">
          <a className="lp-brand" href="#top">
            <img className="lp-logo" src="/logo-512.png" alt="" />
            <span className="lp-brand-text">
              <strong>World Mission High School</strong>
              <small>Visionary Minds, Creative Innovations</small>
            </span>
          </a>
          <nav className="lp-nav-links" aria-label="Main navigation">
            <a href="#about">About</a>
            <a href="#features">What's inside</a>
          </nav>
          <div className="lp-header-actions">
            <ThemeToggle compact />
            <button type="button" className="lp-btn lp-btn-outline" onClick={enter('login')}>Sign In</button>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-container lp-hero-inner">
            <img className="lp-hero-mark" src="/logo-512.png" alt="" />
            <span className="lp-eyebrow">Student &amp; Staff Portal</span>
            <h1>Everything school,<br />in one simple place.</h1>
            <p className="lp-lead">
              Assignments, results and school updates — clear, organised
              and always within reach.
            </p>
            <div className="lp-actions">
              <button type="button" className="lp-btn lp-btn-primary" onClick={enter('login')}>
                Enter the portal <span className="lp-arrow" aria-hidden="true">→</span>
              </button>
              <a className="lp-btn lp-btn-text" href="#features">See what's inside</a>
            </div>
            <p className="lp-note">Students join with a class code from the school office.</p>
          </div>
        </section>

        <section className="lp-strip" id="about">
          <div className="lp-container">
            <p className="lp-quote">“Visionary Minds, Creative Innovations”</p>
            <p className="lp-strip-sub">A focused digital home for teaching and learning at WMHS.</p>
          </div>
        </section>

        <section className="lp-features" id="features">
          <div className="lp-container">
            <div className="lp-section-head">
              <span className="lp-eyebrow">Simple by design</span>
              <h2>All the essentials, nothing extra.</h2>
              <p>One calm place for students, teachers and staff to stay in step.</p>
            </div>
            <div className="lp-grid">
              {FEATURES.map((feature) => (
                <article className="lp-feature" key={feature.title}>
                  <div className="lp-feature-icon"><FeatureIcon type={feature.icon} /></div>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-cta">
          <div className="lp-container lp-cta-inner">
            <div>
              <h2>Sign in or join your class</h2>
              <p>Use your school account, or enter the join code given by the office.</p>
            </div>
            <div className="lp-actions">
              <button type="button" className="lp-btn lp-btn-primary" onClick={enter('login')}>Sign in</button>
              <button type="button" className="lp-btn lp-btn-outline" onClick={enter('register')}>Join as student</button>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <span>© {new Date().getFullYear()} World Mission High School</span>
          <span>Student &amp; Staff Portal</span>
        </div>
      </footer>
    </div>
  );
}
