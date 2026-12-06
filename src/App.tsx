import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ListSkeleton } from './components/ui';
import { useAuth } from './lib/auth';
import { ScopeProvider } from './lib/scope';
import { isConfigured } from './lib/supabase';
import { LoginPage } from './pages/Login';
import { NoAccessPage, NotFoundPage, SetupPage, SplashScreen } from './pages/System';
import { DashboardPage } from './pages/Dashboard';

// Less-used screens load on demand to keep first load small on phones.
const StockPage = lazy(() => import('./pages/Stock'));
const ProductPage = lazy(() => import('./pages/Product'));
const OrdersPage = lazy(() => import('./pages/Orders'));
const OrderPage = lazy(() => import('./pages/Order'));
const NewOrderPage = lazy(() => import('./pages/NewOrder'));
const TransfersPage = lazy(() => import('./pages/Transfers'));
const NewTransferPage = lazy(() => import('./pages/NewTransfer'));
const ReceivePage = lazy(() => import('./pages/Receive'));
const ProductionPage = lazy(() => import('./pages/Production'));
const AdjustPage = lazy(() => import('./pages/Adjust'));
const MovesPage = lazy(() => import('./pages/Moves'));
const SettingsPage = lazy(() => import('./pages/Settings'));

const Lazy = ({ children }: { children: ReactNode }) => <Suspense fallback={<ListSkeleton />}>{children}</Suspense>;

function RequireWrite({ children }: { children: ReactNode }) {
  const { canWrite } = useAuth();
  return canWrite ? <>{children}</> : <Navigate to="/" replace />;
}
function RequireOwner({ children }: { children: ReactNode }) {
  const { isOwner } = useAuth();
  return isOwner ? <>{children}</> : <Navigate to="/" replace />;
}

export function App() {
  const { loading, session, profile } = useAuth();

  if (!isConfigured) return <SetupPage />;
  if (loading) return <SplashScreen />;
  if (!session) return <LoginPage />;
  if (!profile) return <NoAccessPage />;

  return (
    <ScopeProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="stock" element={<Lazy><StockPage /></Lazy>} />
          <Route path="stock/:id" element={<Lazy><ProductPage /></Lazy>} />
          <Route path="orders" element={<Lazy><OrdersPage /></Lazy>} />
          <Route path="orders/new" element={<RequireWrite><Lazy><NewOrderPage /></Lazy></RequireWrite>} />
          <Route path="orders/:id" element={<Lazy><OrderPage /></Lazy>} />
          <Route path="transfers" element={<Lazy><TransfersPage /></Lazy>} />
          <Route path="transfers/new" element={<RequireWrite><Lazy><NewTransferPage /></Lazy></RequireWrite>} />
          <Route path="receive" element={<RequireWrite><Lazy><ReceivePage /></Lazy></RequireWrite>} />
          <Route path="production" element={<RequireWrite><Lazy><ProductionPage /></Lazy></RequireWrite>} />
          <Route path="adjust" element={<RequireWrite><Lazy><AdjustPage /></Lazy></RequireWrite>} />
          <Route path="moves" element={<Lazy><MovesPage /></Lazy>} />
          <Route path="settings" element={<RequireOwner><Lazy><SettingsPage /></Lazy></RequireOwner>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ScopeProvider>
  );
}
