import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AppProvider } from './contexts/AppContext';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { OverviewPage } from './pages/OverviewPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { AnomaliesPage } from './pages/AnomaliesPage';
import { FailurePredictionPage } from './pages/FailurePredictionPage';
import { DependencyMapPage } from './pages/DependencyMapPage';
import { RootCausePage } from './pages/RootCausePage';
import { IncidentsPage } from './pages/IncidentsPage';
import { ModelLabPage } from './pages/ModelLabPage';
import { DatasetsPage } from './pages/DatasetsPage';
import { SettingsPage } from './pages/SettingsPage';
import { UrlAnalyzerPage } from './pages/UrlAnalyzerPage';
import { SecuritySentinelPage } from './pages/SecuritySentinelPage';
import { ResolvePage } from './pages/ResolvePage';

const ProtectedRoutes: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#080D18] text-xs font-mono text-[#91A0B7]">
        Initializing CASCADEIQ AI console...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/monitoring" element={<LiveMonitoringPage />} />
        <Route path="/anomalies" element={<AnomaliesPage />} />
        <Route path="/predictions" element={<FailurePredictionPage />} />
        <Route path="/dependencies" element={<DependencyMapPage />} />
        <Route path="/root-cause" element={<RootCausePage />} />
        <Route path="/incidents" element={<IncidentsPage />} />
        <Route path="/models" element={<ModelLabPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/url-analyzer" element={<UrlAnalyzerPage />} />
        <Route path="/sentinel" element={<SecuritySentinelPage />} />
        <Route path="/resolve" element={<ResolvePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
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
            <Route path="/login" element={<AuthPage />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        </AuthProvider>
      </AppProvider>
    </BrowserRouter>
  );
};

export default App;
