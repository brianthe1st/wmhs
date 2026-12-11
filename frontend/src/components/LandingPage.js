import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const POLICY_UPDATED = 'December 2026';

const SITE_RULES = [
  'Use only your own school account — never sign in as someone else.',
  'Keep your password private and change a one-time password at first sign-in.',
  'Submit your own work; do not copy, share answers or impersonate another student.',
  'Be respectful in every announcement, reply and piece of feedback.',
  'Upload only school files and never try to reach another person\u2019s account or data.',
];

const POLICIES = [
  {
    id: 'terms',
    title: 'Terms of Use',
    summary: 'Who may use the portal and the conditions attached to an account.',
    sections: [
      {
        heading: 'Who may use this portal',
        body: 'The World Mission High School portal is for enrolled students, teachers and school staff. Accounts are issued by the school office — students join with a class code, and staff accounts are created by the administrator. By signing in, you accept these terms.',
      },
      {
        heading: 'Your account',
        body: 'Keep your sign-in details private. You are responsible for activity that happens on your account. Do not share an account or let anyone else sign in as you. A one-time password issued by the school must be changed on first sign-in. If you think someone else knows your password, tell the school office immediately.',
      },
      {
        heading: 'Acceptable use',
        body: 'Use the portal only for schoolwork, teaching and school communication. The Acceptable Use Policy forms part of these terms and applies to everyone who signs in.',
      },
      {
        heading: 'Your work and school content',
        body: 'Work you submit remains yours. You give the school permission to store, mark and keep it as part of your academic record. Lesson materials, announcements and other school content belong to the school and may not be republished outside the portal without permission.',
      },
      {
        heading: 'Availability and changes',
        body: 'The portal is provided for school use and may be unavailable during maintenance or updates. Features and these terms may change as the school requires. Material changes will be announced on the portal.',
      },
      {
        heading: 'Ending access',
        body: 'The school may suspend or close an account that breaks these rules, or when a student leaves the school. Graduated students keep read-only access to their results for a limited period set by the school.',
      },
      {
        heading: 'Questions',
        body: 'Contact the school office for any question about these terms or about your account.',
      },
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy Policy',
    summary: 'What the portal stores, who can see it and how long it is kept.',
    sections: [
      {
        heading: 'What we collect',
        body: 'Your name, school email address, role and class; assignments, answers, grades and teacher feedback; files you upload; announcements and replies you post; and sign-in or activity records such as password changes and administrative actions.',
      },
      {
        heading: 'Why we use it',
        body: 'To run classes and grading, show results and feedback, share school announcements, keep academic records, secure accounts and investigate misuse. We do not sell personal data or use it for advertising.',
      },
      {
        heading: 'Who can see it',
        body: 'You can see your own work and results. Teachers see the classes they teach. Administrators see the school-wide records needed to run the portal. Other students cannot see your grades or submissions.',
      },
      {
        heading: 'Where it is stored',
        body: 'Data is stored on the school\u2019s own portal server and database. A sign-in session is kept in your browser so you stay signed in; signing out ends it. Uploaded files are kept in the portal\u2019s upload area.',
      },
      {
        heading: 'How long we keep it',
        body: 'Academic records are kept while you are enrolled and afterwards as required for school records. Uploaded files and activity logs are kept only as long as needed for marking, appeals and security. An account the school approves for erasure is deleted permanently, together with its submissions.',
      },
      {
        heading: 'Security',
        body: 'Passwords are stored as one-way hashes, never as plain text. Access requires a school account, and sensitive actions are written to an activity log. Report a suspected security problem to the school office at once.',
      },
      {
        heading: 'Your choices',
        body: 'You may ask the office to correct your details, explain what is stored about you, or erase an account that is no longer needed, subject to the school\u2019s record-keeping rules.',
      },
      {
        heading: 'Students and guardians',
        body: 'The portal is for school use. Parents or guardians who need information about a student\u2019s account should contact the school office.',
      },
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable Use Policy',
    summary: 'The behaviour expected from everyone who uses the portal.',
    sections: [
      {
        heading: 'Be honest about who you are',
        body: 'Sign in only with your own account. Do not share passwords, use another person\u2019s account, or create accounts for other people.',
      },
      {
        heading: 'Do your own work',
        body: 'Assignments, quizzes and tests must be your own unless the teacher has said group work is allowed. Do not copy, plagiarise, or have someone else complete work for you.',
      },
      {
        heading: 'Treat people with respect',
        body: 'Announcements, replies and feedback must be polite and appropriate for school. Bullying, harassment, threats, discrimination and sharing someone else\u2019s private information are prohibited.',
      },
      {
        heading: 'Protect the portal',
        body: 'Do not try to access another student\u2019s or staff member\u2019s account, data or files. Do not probe, scan or overload the service, bypass security or rate limits, or introduce malware.',
      },
      {
        heading: 'Upload responsibly',
        body: 'Attach only the files needed for schoolwork. Allowed types are PDF, Word (.doc, .docx), PowerPoint (.pptx), Excel (.xlsx), JPG and PNG, up to the school\u2019s size limit. Do not upload pirated material, other people\u2019s personal data, or anything unlawful.',
      },
      {
        heading: 'Keep records accurate',
        body: 'Do not falsify submissions, grades, attendance or identity details.',
      },
      {
        heading: 'If something goes wrong',
        body: 'Report lost devices, exposed passwords, accidental uploads or suspicious messages to the school office immediately.',
      },
      {
        heading: 'Consequences',
        body: 'Breaking these rules may lead to a warning, loss of portal features, a mark of zero on affected work, suspension or permanent removal of the account, and further school disciplinary action. Serious cases may be reported to the appropriate authorities.',
      },
    ],
  },
];

/* ── Policy reader ──────────────────────────────────────────────── */

function PolicyDialog({ policy, onClose }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    const returnFocusTo = document.activeElement;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = panelRef.current?.querySelectorAll(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable || !focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (returnFocusTo instanceof HTMLElement) returnFocusTo.focus();
    };
  }, [onClose]);

  const closeOnBackdrop = (event) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <div className="lp-modal" onMouseDown={closeOnBackdrop}>
      <div
        className="lp-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lp-policy-title"
        ref={panelRef}
      >
        <div className="lp-modal-head">
          <div>
            <span className="lp-eyebrow">Site policy</span>
            <h2 id="lp-policy-title">{policy.title}</h2>
            <p className="lp-modal-updated">Last updated {POLICY_UPDATED}</p>
          </div>
          <button
            type="button"
            className="lp-modal-close"
            onClick={onClose}
            aria-label="Close policy"
            ref={closeRef}
          >
            ×
          </button>
        </div>

        <div className="lp-modal-body">
          {policy.sections.map((section) => (
            <section className="lp-policy-section" key={section.heading}>
              <h3>{section.heading}</h3>
              <p>{section.body}</p>
            </section>
          ))}
        </div>

        <div className="lp-modal-foot">
          <p>Questions? Contact the school office.</p>
          <button type="button" className="lp-btn lp-btn-outline" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────────────── */

export default function LandingPage({ onEnter }) {
  const [openPolicy, setOpenPolicy] = useState(null);

  const enter = (mode) => () => onEnter(mode);
  const closePolicy = useCallback(() => setOpenPolicy(null), []);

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

      <footer className="lp-footer" id="policies">
        <div className="lp-container">
          <div className="lp-footer-top">
            <div className="lp-footer-intro">
              <a className="lp-footer-brand" href="#top">
                <img src="/logo-512.png" alt="" />
                <span>World Mission High School</span>
              </a>
              <p className="lp-footer-motto">Visionary Minds, Creative Innovations</p>
              <p className="lp-footer-note">
                A school portal for enrolled students, teachers and staff.
                By signing in you accept the Terms of Use and the Acceptable Use Policy below.
              </p>
            </div>

            <div className="lp-footer-col">
              <h3>Rules that govern this site</h3>
              <ul className="lp-rules">
                {SITE_RULES.map((rule) => <li key={rule}>{rule}</li>)}
              </ul>
            </div>

            <div className="lp-footer-col">
              <h3>Policies</h3>
              <ul className="lp-policy-links">
                {POLICIES.map((policy) => (
                  <li key={policy.id}>
                    <button
                      type="button"
                      className="lp-policy-link"
                      onClick={() => setOpenPolicy(policy)}
                    >
                      {policy.title}
                    </button>
                    <span className="lp-policy-summary">{policy.summary}</span>
                  </li>
                ))}
              </ul>
              <p className="lp-footer-contact">
                Accounts, class codes and one-time passwords are handled by the school office.
              </p>
            </div>
          </div>

          <div className="lp-footer-bottom">
            <span>© {new Date().getFullYear()} World Mission High School</span>
            <span>Student &amp; Staff Portal</span>
            <span>Policies updated {POLICY_UPDATED}</span>
          </div>
        </div>
      </footer>

      {openPolicy && <PolicyDialog policy={openPolicy} onClose={closePolicy} />}
    </div>
  );
}
