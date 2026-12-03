import React from 'react';
import { motion } from 'framer-motion';
import successSmiley from '../../assets/submit-success.svg';
import failSmiley from '../../assets/submit-fail.svg';
import { Btn } from './UI';

const PARTICLES = [
  { x: -64, y: -48, color: '#34d399', size: 8, delay: 0.08 },
  { x: 66,  y: -54, color: '#60a5fa', size: 7, delay: 0.12 },
  { x: -78, y: 18,  color: '#fbbf24', size: 7, delay: 0.16 },
  { x: 78,  y: 12,  color: '#f472b6', size: 6, delay: 0.20 },
  { x: -40, y: -74, color: '#a78bfa', size: 6, delay: 0.14 },
  { x: 42,  y: -72, color: '#fbbf24', size: 8, delay: 0.18 },
];

export default function SubmissionStatusCard({
  status = 'success', // 'success' | 'error'
  title,
  message,
  score = null,
  maxScore = null,
  hasOpen = false,
  onClose,
  onRetry,
  onBack,
}) {
  const isSuccess = status === 'success';
  const pct = (score !== null && maxScore > 0) ? Math.round((score / maxScore) * 100) : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      className={`gc-status-card gc-status-card--${isSuccess ? 'success' : 'error'}`}
    >
      <div className="gc-status-visual">
        {isSuccess && PARTICLES.map((p, idx) => (
          <motion.span
            key={idx}
            initial={{ opacity: 0, scale: 0, x: 0, y: 0 }}
            animate={{ opacity: [0, 1, 0], scale: [0.4, 1.15, 0.7], x: p.x, y: p.y }}
            transition={{ duration: 1.4, delay: p.delay, ease: 'easeOut' }}
            style={{
              position: 'absolute', width: p.size, height: p.size, borderRadius: '50%',
              background: p.color, pointerEvents: 'none',
            }}
          />
        ))}

        <motion.img
          src={isSuccess ? successSmiley : failSmiley}
          alt={isSuccess ? 'Submission successful smiley' : 'Submission failed face'}
          initial={isSuccess ? { scale: 0.65, rotate: -10 } : { x: 0, scale: 0.85 }}
          animate={isSuccess
            ? { scale: 1, rotate: 0 }
            : { scale: 1, x: [0, -7, 7, -5, 5, 0] }}
          transition={isSuccess
            ? { type: 'spring', stiffness: 260, damping: 16 }
            : { duration: 0.55 }}
          className="gc-status-img"
        />
      </div>

      <h3 className="gc-status-title">
        {title || (isSuccess ? 'Assignment Submitted!' : 'Submission Not Sent')}
      </h3>

      {isSuccess && score !== null && (
        <div className="gc-status-score-wrap">
          <div className="gc-status-score">{score}/{maxScore}</div>
          <div className="gc-status-score-sub">
            {pct}% — {score === maxScore ? 'Perfect score!' : pct >= 70 ? 'Great job!' : 'Keep studying!'}
            {hasOpen ? ' (MCQ marks only; written answers go to your teacher.)' : ''}
          </div>
        </div>
      )}

      <p className="gc-status-msg">
        {message || (isSuccess
          ? 'Your work has been safely recorded and sent to your teacher. You are all set!'
          : 'Your answers are still safely saved on this device. Check your connection and try again.')}
      </p>

      <div className="gc-status-actions">
        {isSuccess ? (
          <Btn size="lg" onClick={onClose} style={{ minWidth: 160 }}>Done</Btn>
        ) : (
          <>
            {onBack && (
              <Btn variant="secondary" onClick={onBack}>Back to Answers</Btn>
            )}
            {onRetry && (
              <Btn onClick={onRetry}>Try Again</Btn>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}
