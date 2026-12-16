import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toast } from '@heroui/react';
import './i18n/index.js';
import './styles/app.css';
import { AuthProvider } from './lib/authContext.js';
import { App } from './App.js';
import { AppErrorBoundary } from './components/common/AppErrorBoundary.js';
import { reloadForNewBuild } from './lib/chunkReload.js';

window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <Toast.Provider placement="bottom end" />
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  </React.StrictMode>
);
