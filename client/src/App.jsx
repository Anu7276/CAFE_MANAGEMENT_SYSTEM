import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { CartProvider } from './context/CartContext';
import { SocketProvider } from './context/SocketContext';
import { I18nProvider } from './context/I18nContext';
import ErrorBoundary from './components/ErrorBoundary';
import UpdatePrompt from './components/UpdatePrompt';

const MenuPage = lazy(() => import('./pages/MenuPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const LegalPolicyPage = lazy(() => import('./pages/LegalPolicyPage'));
const CafeLandingPage = lazy(() => import('./pages/CafeLandingPage'));

function RouteSkeleton() {
  return (
    <div className="min-h-screen bg-[#071a12] p-6 animate-pulse">
      <div className="max-w-[1380px] mx-auto space-y-6">
        <div className="h-14 rounded-2xl bg-white/5 border border-white/10" />
        <div className="h-32 rounded-3xl bg-white/5 border border-white/10" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="aspect-[1/1.44] rounded-[22px] bg-white/5 border border-white/10" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <I18nProvider>
        <SocketProvider>
          <CartProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteSkeleton />}>
                <Routes>
                  <Route path="/for-cafes" element={<CafeLandingPage />} />
                  <Route path="/" element={<MenuPage />} />
                  <Route path="/t/:tableNumber" element={<MenuPage />} />
                  <Route path="/admin" element={<AdminDashboardPage />} />
                  <Route path="/privacy" element={<LegalPolicyPage defaultTab="privacy" />} />
                  <Route path="/terms" element={<LegalPolicyPage defaultTab="terms" />} />
                  <Route path="/refunds" element={<LegalPolicyPage defaultTab="refunds" />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
              <UpdatePrompt />
            </BrowserRouter>
          </CartProvider>
        </SocketProvider>
      </I18nProvider>
    </ErrorBoundary>
  );
}
