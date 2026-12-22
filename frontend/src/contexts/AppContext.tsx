import React, { createContext, useCallback, useContext, useState } from 'react';
import { Environment, TimeRange } from '../types';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface AppContextValue {
  environment: Environment;
  setEnvironment: (env: Environment) => void;
  timeRange: TimeRange;
  setTimeRange: (range: TimeRange) => void;
  refreshTick: number;
  triggerRefresh: () => void;
  toasts: ToastMessage[];
  pushToast: (title: string, tone?: ToastMessage['tone'], description?: string) => void;
  dismissToast: (id: string) => void;
  selectedServiceForRCA: string;
  setSelectedServiceForRCA: (slug: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [environment, setEnvironment] = useState<Environment>('production');
  const [timeRange, setTimeRange] = useState<TimeRange>('6h');
  const [refreshTick, setRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [selectedServiceForRCA, setSelectedServiceForRCA] = useState('order-service');

  const triggerRefresh = useCallback(() => setRefreshTick((n) => n + 1), []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (title: string, tone: ToastMessage['tone'] = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, title, tone, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  return (
    <AppContext.Provider
      value={{
        environment,
        setEnvironment,
        timeRange,
        setTimeRange,
        refreshTick,
        triggerRefresh,
        toasts,
        pushToast,
        dismissToast,
        selectedServiceForRCA,
        setSelectedServiceForRCA,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
