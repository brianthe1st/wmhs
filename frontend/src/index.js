import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import './styles/theme.css';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <ThemeProvider>
    <React.StrictMode><App /></React.StrictMode>
  </ThemeProvider>
);

if ('serviceWorker' in navigator) {
  if (process.env.NODE_ENV === 'production') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js')
        .then(reg => console.log('Service Worker registered:', reg))
        .catch(err => console.log('Service Worker registration failed:', err));
    });
  } else {
    // The worker caches build assets on purpose. In development the bundle name never
    // changes, so a previously registered worker would keep serving an old bundle and
    // hide code changes. Drop it (and its caches) so the dev server is always fresh.
    navigator.serviceWorker.getRegistrations()
      .then(regs => regs.forEach(reg => reg.unregister()))
      .then(() => (window.caches ? caches.keys().then(keys => keys.forEach(k => caches.delete(k))) : null))
      .catch(() => {});
  }
}
