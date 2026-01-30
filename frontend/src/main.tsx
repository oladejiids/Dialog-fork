import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext';
import { CallProvider } from './context/CallContext';
import { DialogProvider } from './context/DialogContext';
import './context/AuthContext';
import './index.css';
import './lib/fetch-interceptor';
import './lib/activity-tracker-debug';
import { register } from '@teamhanko/hanko-elements';

// Register Hanko elements as early as possible so third-party provider callbacks
// (e.g., Google) find the initialized element on the redirect route
const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined;
if (hankoApi) {
  register(hankoApi).catch(() => { });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <CallProvider>
          <DialogProvider>
            <App />
          </DialogProvider>
        </CallProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);