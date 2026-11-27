import React from 'react'
import ReactDOM from 'react-dom/client'
import './styles/tenplus-design.css'
import './styles/motion.css'
import App from './App'
import Scan from './pages/Scan'
import AuthCallback from './pages/AuthCallback'
import ErrorBoundary from './components/ErrorBoundary'
import LogoSplash from './components/LogoSplash'
import { report } from './lib/errorReporter'
import { phoneAppRedirect, wantsFullOs, FULL_OS_KEY } from './lib/phoneApp'

window.addEventListener('error', (e) => {
  report(e.message, e.error?.stack, e.filename);
});
window.addEventListener('unhandledrejection', (e) => {
  const msg = e.reason?.message || String(e.reason);
  report(msg, e.reason?.stack);
});

const path = window.location.pathname.replace(/\/+$/, '');

if (path !== '/scan' && localStorage.getItem('tenplus_scan_login')) {
  localStorage.removeItem('tenplus_scan_login');
  window.location.replace('/scan' + window.location.search + window.location.hash);
}

let fullOs = false;
try {
  if (wantsFullOs(window.location.search)) sessionStorage.setItem(FULL_OS_KEY, '1');
  fullOs = sessionStorage.getItem(FULL_OS_KEY) === '1';
} catch {  }
const toPhone = phoneAppRedirect({
  path, search: window.location.search, hash: window.location.hash, fullOs,
  shortSide: Math.min(window.screen?.width || 0, window.screen?.height || 0),
});
if (toPhone) window.location.replace(toPhone);

const Root = path === '/scan'          ? Scan
          : path === '/auth/callback'  ? AuthCallback
          : App;

if (!toPhone) ReactDOM.createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <Root/>
    {Root === App && <LogoSplash/>}
  </ErrorBoundary>
)
