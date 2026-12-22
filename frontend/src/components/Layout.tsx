import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  FlaskConical,
  Globe,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { apiRequest } from '../api/client';
import { ToastContainer } from './ui';

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { to: '/app', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
      { to: '/app/resolve', label: 'Analyze & RESOLVE™', icon: <CheckSquare className="h-4 w-4" /> },
      { to: '/app/websites', label: 'My Websites', icon: <Globe className="h-4 w-4" /> },
      { to: '/app/sentinel', label: 'Security Sentinel', icon: <ShieldCheck className="h-4 w-4" /> },
    ],
  },
  {
    label: 'Intelligence & ML',
    items: [
      { to: '/app/monitoring', label: 'Live Monitoring', icon: <Activity className="h-4 w-4" /> },
      { to: '/app/anomalies', label: 'Anomaly Detection', icon: <Sparkles className="h-4 w-4" /> },
      { to: '/app/predictions', label: 'Failure Prediction', icon: <TrendingUp className="h-4 w-4" /> },
      { to: '/app/models', label: 'ML Model Lab', icon: <FlaskConical className="h-4 w-4" /> },
      { to: '/app/datasets', label: 'Datasets', icon: <Database className="h-4 w-4" /> },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/app/reports', label: 'Reports', icon: <FileText className="h-4 w-4" /> },
      { to: '/app/integrations', label: 'Integrations', icon: <Plug className="h-4 w-4" /> },
      { to: '/app/notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> },
      { to: '/app/settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
    ],
  },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [searchQ, setSearchQ] = useState('');

  useEffect(() => {
    apiRequest('/notifications')
      .then((res) => setUnreadCount(res.unread_count || 0))
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    await logout();
    pushToast('Signed out', 'info');
    navigate('/login');
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQ.trim()) {
      navigate(`/app/resolve?url=${encodeURIComponent(searchQ.trim())}`);
      setSearchQ('');
    }
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-[#0B1C33] text-white">
      <div className="flex h-16 items-center justify-between px-4 border-b border-white/10">
        <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1759B6]">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" strokeWidth="2.2">
              <path d="M4 7h10l2.5 4.5H20" stroke="#93C5FD" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 13h7l3 5.5H20" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="19.5" cy="11.5" r="1.6" fill="#93C5FD" />
              <circle cx="19.5" cy="18.5" r="1.6" fill="#FFFFFF" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[13px] font-bold tracking-wide text-white truncate">CASCADEIQ AI</div>
              <div className="text-[10px] text-[#94A3B8]">RESOLVE™ Console</div>
            </div>
          )}
        </Link>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] hover:bg-white/10 hover:text-white"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {NAV_GROUPS.map((g) => (
          <div key={g.label}>
            {!collapsed && <div className="mb-2 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">{g.label}</div>}
            <div className="space-y-0.5">
              {g.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      isActive ? 'bg-[#1759B6] text-white' : 'text-[#CBD5E1] hover:bg-white/8 hover:text-white'
                    } ${collapsed ? 'justify-center px-2' : ''}`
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

      <div className="border-t border-white/10 p-3">
        <button
          onClick={handleLogout}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#FCA5A5] hover:bg-white/8 ${collapsed ? 'justify-center' : ''}`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F6F8FB] text-[#15243A]">
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[68px]' : 'w-[244px]'}`}>
        {sidebar}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[244px] h-full">{sidebar}</div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-6">
          <div className="flex items-center gap-3 flex-1 max-w-lg">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden rounded-lg p-1.5 text-[#66758A] hover:bg-[#F6F8FB]">
              <Menu className="h-5 w-5" />
            </button>
            <form onSubmit={handleSearch} className="hidden sm:flex flex-1 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] px-3 py-1.5 focus-within:border-[#1759B6] focus-within:bg-white">
              <Search className="h-4 w-4 text-[#66758A]" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Paste URL to run RESOLVE™ analysis..."
                className="flex-1 bg-transparent text-xs text-[#15243A] placeholder:text-[#66758A] focus:outline-none"
              />
            </form>
          </div>

          <div className="flex items-center gap-3">
            <Link to="/docs" className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#66758A] hover:text-[#1759B6]" title="Documentation">
              <HelpCircle className="h-4 w-4" />
            </Link>
            <Link to="/app/notifications" className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#66758A] hover:text-[#1759B6]" title="Notifications">
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#D84B53] text-[9px] font-bold text-white">{Math.min(unreadCount, 9)}</span>}
            </Link>
            <Link to="/app/settings" className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] px-2.5 py-1 hover:border-[#1759B6]">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#102746] text-[11px] font-semibold text-white">
                {(user?.full_name || 'U').slice(0, 1).toUpperCase()}
              </div>
              <span className="hidden sm:block text-xs font-medium text-[#102746] max-w-[130px] truncate">{user?.full_name}</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-6 py-7 lg:px-10">
          <div className="mx-auto max-w-[1360px]">{children}</div>
        </main>
      </div>
      <ToastContainer />
    </div>
  );
};
