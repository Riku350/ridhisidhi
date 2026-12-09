import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { CustomerAuthProvider } from './lib/customerAuth.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ToastProvider>
      <CustomerAuthProvider>
        <App />
      </CustomerAuthProvider>
    </ToastProvider>
  </ErrorBoundary>
);
