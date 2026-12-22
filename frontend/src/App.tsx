import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AppProvider } from './contexts/AppContext';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import {
  ContactPage,
  DocsPage,
  PricingPage,
  ProductPage,
  ResourcesPage,
  SolutionsPage,
} from './pages/MarketingPages';
import {
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
  SignupPage,
} from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import {
  AccountSettingsPage,
  IntegrationsPage,
  MyWebsitesPage,
  NotificationsPage,
  ReportsPage,
} from './pages/SaaSPages';
import { ResolvePage } from './pages/ResolvePage';
import { SecuritySentinelPage } from './pages/SecuritySentinelPage';
import { UrlAnalyzerPage } from './pages/UrlAnalyzerPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { AnomaliesPage } from './pages/AnomaliesPage';
import { FailurePredictionPage } from './pages/FailurePredictionPage';
import { DependencyMapPage } from './pages/DependencyMapPage';
import { RootCausePage } from './pages/RootCausePage';
import { IncidentsPage } from './pages/IncidentsPage';
import { ModelLabPage } from './pages/ModelLabPage';
import { DatasetsPage } from './pages/DatasetsPage';

const ProtectedApp: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#F6F8FB] text-sm text-[#66758A]">
        Loading CASCADEIQ AI...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/resolve" element={<ResolvePage />} />
        <Route path="/analyze" element={<ResolvePage />} />
        <Route path="/url-analyzer" element={<UrlAnalyzerPage />} />
        <Route path="/websites" element={<MyWebsitesPage />} />
        <Route path="/sentinel" element={<SecuritySentinelPage />} />
        <Route path="/monitoring" element={<LiveMonitoringPage />} />
        <Route path="/anomalies" element={<AnomaliesPage />} />
        <Route path="/predictions" element={<FailurePredictionPage />} />
        <Route path="/dependencies" element={<DependencyMapPage />} />
        <Route path="/root-cause" element={<RootCausePage />} />
        <Route path="/incidents" element={<IncidentsPage />} />
        <Route path="/models" element={<ModelLabPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/integrations" element={<IntegrationsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<AccountSettingsPage />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </Layout>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AppProvider>
        <AuthProvider>
          <Routes>
            {/* Public Marketing Website */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/product" element={<ProductPage />} />
            <Route path="/solutions" element={<SolutionsPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/resources" element={<ResourcesPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="/contact" element={<ContactPage />} />

            {/* Auth Flows */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Authenticated Enterprise Console */}
            <Route path="/app/*" element={<ProtectedApp />} />

            {/* Convenience redirects for legacy bookmarks */}
            <Route path="/resolve" element={<Navigate to="/app/resolve" replace />} />
            <Route path="/sentinel" element={<Navigate to="/app/sentinel" replace />} />
            <Route path="/url-analyzer" element={<Navigate to="/app/url-analyzer" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </AppProvider>
    </BrowserRouter>
  );
};

export default App;
