import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronLeft,
  ChevronRight,
  Database,
  FlaskConical,
  GitFork,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
  Crosshair,
  Globe,
  ShieldCheck,
  CheckSquare,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { apiRequest } from '../api/client';
import { Environment, TimeRange } from '../types';
import { StatusBadge, ToastContainer } from './ui';

interface NavGroup {
  label: string;
  items: { to: string; label: string; icon: React.ReactNode }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Live Intelligence',
    items: [
      { to: '/', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
      { to: '/url-analyzer', label: 'Real-Time Analyzer', icon: <Globe className="h-4 w-4" /> },
      { to: '/resolve', label: 'RESOLVE Engine', icon: <CheckSquare className="h-4 w-4" /> },
      { to: '/sentinel', label: 'Security Sentinel', icon: <ShieldCheck className="h-4 w-4" /> },
      { to: '/monitoring', label: 'Live Monitoring', icon: <Activity className="h-4 w-4" /> },
    ],
  },
  {
    label: 'AI Diagnostics',
    items: [
      { to: '/anomalies', label: 'Anomaly Detection', icon: <Sparkles className="h-4 w-4" /> },
      { to: '/predictions', label: 'Failure Prediction', icon: <TrendingUp className="h-4 w-4" /> },
      { to: '/dependencies', label: 'Dependency Map', icon: <GitFork className="h-4 w-4" /> },
      { to: '/root-cause', label: 'Root Cause Analysis', icon: <Crosshair className="h-4 w-4" /> },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/incidents', label: 'Incidents', icon: <ShieldAlert className="h-4 w-4" /> },
      { to: '/models', label: 'ML Model Lab', icon: <FlaskConical className="h-4 w-4" /> },
      { to: '/datasets', label: 'Datasets', icon: <Database className="h-4 w-4" /> },
      { to: '/settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
    ],
  },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const { environment, setEnvironment, timeRange, setTimeRange, pushToast } = useApp();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest(`/settings/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    if (notifOpen) {
      apiRequest(`/anomalies?environment=${environment}&limit=6`)
        .then((res) => setNotifications(res.anomalies || []))
        .catch(() => {});
    }
  }, [notifOpen, environment]);

  const handleLogout = async () => {
    await logout();
    pushToast('Signed out of CASCADEIQ AI', 'info');
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0E1522] border-r border-[#94A3B8]/12">
      <div className="flex h-16 items-center justify-between px-4 border-b border-[#94A3B8]/12">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1A2538] border border-[#94A3B8]/20">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 text-[#38BDF8]" fill="none" stroke="currentColor" strokeWidth="2.1">
              <path d="M4 6h10l2 4h4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 12h7l3 6h6" strokeLinecap="round" strokeLinejoin="round" stroke="#94A3B8" />
              <circle cx="19" cy="10" r="1.7" fill="#38BDF8" stroke="none" />
              <circle cx="19" cy="18" r="1.7" fill="#94A3B8" stroke="none" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[13px] font-semibold tracking-wide text-[#F1F5F9] whitespace-nowrap">
                CASCADEIQ <span className="text-[#38BDF8]">AI</span>
              </div>
              <div className="text-[10px] text-[#64748B]">Predict. Diagnose. Prevent.</div>
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#64748B] hover:bg-[#1A2538] hover:text-[#F1F5F9]"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <div className="mb-2 px-2.5 text-[11px] font-medium text-[#64748B]">
                {group.label}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'bg-[#1A2538] text-[#F1F5F9] border-l-2 border-[#38BDF8] rounded-l-none'
                        : 'text-[#94A3B8] hover:bg-[#162032] hover:text-[#F1F5F9]'
                    } ${collapsed ? 'justify-center px-2 border-l-0 rounded-lg' : ''}`
                  }
                  title={collapsed ? item.label : undefined}
                >
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="p-4 border-t border-[#94A3B8]/12">
          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <span className="h-2 w-2 rounded-full bg-[#4ADE80]" />
            Real-Time Engine Active
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0B111B] text-[#E6EDF7]">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[68px]' : 'w-[244px]'}`}>
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[250px] h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Topbar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#94A3B8]/12 bg-[#0E1522] px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg p-1.5 text-[#91A0B7] hover:bg-[#182438] hover:text-[#F3F6FC]"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              onClick={() => setSearchOpen(true)}
              className="hidden sm:flex items-center gap-2 rounded-lg border border-[#91A0B7]/15 bg-[#121C2D] px-3 py-1.5 text-xs text-[#91A0B7] hover:border-[#35C6F4]/35 hover:text-[#F3F6FC] w-56 lg:w-72"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="flex-1 text-left truncate">Search services, incidents, models...</span>
              <kbd className="rounded bg-[#182438] px-1.5 py-0.5 text-[10px] font-mono">Ctrl+K</kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Environment selector */}
            <select
              value={environment}
              onChange={(e) => {
                const env = e.target.value as Environment;
                setEnvironment(env);
                pushToast(`Switched environment to ${env}`, 'info');
              }}
              aria-label="Environment"
              className="rounded-lg border border-[#91A0B7]/18 bg-[#121C2D] px-2.5 py-1.5 text-xs font-medium text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none capitalize"
            >
              <option value="production">Production</option>
              <option value="staging">Staging</option>
              <option value="development">Development</option>
            </select>

            {/* Time Range selector */}
            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value as TimeRange)}
              aria-label="Time Range"
              className="hidden md:block rounded-lg border border-[#91A0B7]/18 bg-[#121C2D] px-2.5 py-1.5 text-xs font-medium text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
            >
              <option value="15m">Last 15m</option>
              <option value="1h">Last 1h</option>
              <option value="6h">Last 6h</option>
              <option value="24h">Last 24h</option>
              <option value="7d">Last 7d</option>
            </select>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#91A0B7]/15 bg-[#121C2D] text-[#91A0B7] hover:text-[#F3F6FC]"
                title="Alerts & Notifications"
              >
                <Bell className="h-4 w-4" />
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#F06472]" />
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[#91A0B7]/20 bg-[#121C2D] p-3 shadow-2xl z-40">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F3F6FC]">Recent Anomaly Alerts</span>
                    <button onClick={() => setNotifOpen(false)} className="text-[#91A0B7] hover:text-[#F3F6FC]">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {notifications.length === 0 && (
                      <div className="py-4 text-center text-xs text-[#91A0B7]">No recent alerts</div>
                    )}
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/anomalies');
                        }}
                        className="w-full rounded-lg border border-[#91A0B7]/10 bg-[#182438]/60 p-2 text-left hover:border-[#35C6F4]/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#F3F6FC] truncate">{n.service_name}</span>
                          <StatusBadge value={n.severity} />
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-[#91A0B7]">{n.summary}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Profile */}
            <div className="relative">
              <button
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[#91A0B7]/15 bg-[#121C2D] px-2 py-1 text-left hover:border-[#35C6F4]/35"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#35C6F4]/15 text-[11px] font-semibold text-[#35C6F4]">
                  {(user?.full_name || 'U').slice(0, 1).toUpperCase()}
                </div>
                <span className="hidden md:block text-xs font-medium text-[#F3F6FC] max-w-[110px] truncate">
                  {user?.full_name || 'Engineer'}
                </span>
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#91A0B7]/20 bg-[#121C2D] p-2 shadow-2xl z-40">
                  <div className="px-2.5 py-2 border-b border-[#91A0B7]/10">
                    <div className="text-xs font-semibold text-[#F3F6FC]">{user?.full_name}</div>
                    <div className="text-[11px] text-[#91A0B7] truncate">{user?.email}</div>
                    <div className="mt-1.5">
                      <StatusBadge value={user?.role || 'viewer'} />
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/settings');
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#91A0B7] hover:bg-[#182438] hover:text-[#F3F6FC]"
                  >
                    <Settings className="h-3.5 w-3.5" /> Platform Settings
                  </button>
                  <button
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#F06472] hover:bg-[#F06472]/10"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto px-6 py-7 lg:px-10 lg:py-8">
          <div className="mx-auto max-w-[1320px]">{children}</div>
        </main>
      </div>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-24 px-4" onClick={() => setSearchOpen(false)}>
          <div
            className="w-full max-w-lg rounded-xl border border-[#91A0B7]/20 bg-[#121C2D] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-[#91A0B7]/10 px-4 py-3">
              <Search className="h-4 w-4 text-[#35C6F4]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search services, incidents, models, anomalies..."
                className="flex-1 bg-transparent text-sm text-[#F3F6FC] placeholder:text-[#91A0B7]/60 focus:outline-none"
              />
              <button onClick={() => setSearchOpen(false)} className="text-[#91A0B7] hover:text-[#F3F6FC]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-3 space-y-3">
              {!searchResults && (
                <div className="py-6 text-center text-xs text-[#91A0B7]">
                  Type at least 2 characters to search across CASCADEIQ AI.
                </div>
              )}
              {searchResults && (
                <>
                  {searchResults.services?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#91A0B7]">Services</div>
                      {searchResults.services.map((s: any) => (
                        <button
                          key={s.slug}
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(s.route);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-[#182438]"
                        >
                          <span className="text-[#F3F6FC]">{s.name}</span>
                          <StatusBadge value={s.status} />
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.incidents?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#91A0B7]">Incidents</div>
                      {searchResults.incidents.map((i: any) => (
                        <button
                          key={i.id}
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(i.route);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-[#182438]"
                        >
                          <span className="truncate text-[#F3F6FC]">
                            <span className="font-mono text-[#35C6F4] mr-2">{i.code}</span>
                            {i.title}
                          </span>
                          <StatusBadge value={i.severity} />
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.models?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#91A0B7]">ML Models</div>
                      {searchResults.models.map((m: any) => (
                        <button
                          key={m.id}
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(m.route);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-[#182438]"
                        >
                          <span className="text-[#F3F6FC]">{m.name}</span>
                          <span className="font-mono text-[11px] text-[#8B7CFF]">{m.version}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.anomalies?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#91A0B7]">Anomalies</div>
                      {searchResults.anomalies.map((a: any) => (
                        <button
                          key={a.id}
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(a.route);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-[#182438] text-left"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F5B942]" />
                          <span className="truncate text-[#F3F6FC]">{a.summary}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <ToastContainer />
    </div>
  );
};
