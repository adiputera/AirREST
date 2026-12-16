import React from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from '@airrest/common/ui';
import { t } from '@airrest/common/i18n';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary
      variant="hub"
      appName={t('common.errorBoundary.appHub')}
      reloadLabel={t('hub.errorBoundary.reload')}
    >
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
