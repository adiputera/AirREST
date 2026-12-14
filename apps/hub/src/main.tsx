import React from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from '@airrest/common/ui';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary variant="hub" appName="AirREST Hub" reloadLabel="Reload Hub">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
