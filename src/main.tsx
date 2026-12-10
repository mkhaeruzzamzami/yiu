import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initTheme } from './utils/theme';
import { initFrontendMonitoring } from './utils/monitoring';
import { PosErrorBoundary } from './components/common/PosErrorBoundary';

// Initialize Real-Time POS Error Monitoring (Sentry + Backend Telemetry Relay + Offline Outbox)
initTheme();
initFrontendMonitoring();

createRoot(document.getElementById('root')!).render(
  <PosErrorBoundary>
    <App />
  </PosErrorBoundary>
);
