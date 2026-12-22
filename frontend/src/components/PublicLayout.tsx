import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const BrandLogo: React.FC<{ dark?: boolean }> = ({ dark = false }) => (
  <Link to="/" className="flex items-center gap-2.5 shrink-0">
    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#102746]">
      <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" strokeWidth="2.2">
        <path d="M4 7h10l2.5 4.5H20" stroke="#3478D4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 13h7l3 5.5H20" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="19.5" cy="11.5" r="1.6" fill="#3478D4" />
        <circle cx="19.5" cy="18.5" r="1.6" fill="#FFFFFF" />
      </svg>
    </div>
    <div className="leading-tight">
      <div className={`text-sm font-bold tracking-wide ${dark ? 'text-white' : 'text-[#102746]'}`}>
        CASCADEIQ <span className="text-[#1759B6]">AI</span>
      </div>
      <div className={`text-[10px] ${dark ? 'text-[#94A3B8]' : 'text-[#66758A]'}`}>
        RESOLVE™ Platform
      </div>
    </div>
  </Link>
);

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/product', label: 'Product' },
  { to: '/solutions', label: 'Solutions' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/resources', label: 'Resources' },
  { to: '/docs', label: 'Documentation' },
  { to: '/contact', label: 'Contact' },
];

export const PublicLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] text-[#15243A]">
      <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6">
          <BrandLogo />
          <nav className="hidden lg:flex items-center gap-6">
            {NAV_LINKS.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  `text-sm font-medium transition-colors ${isActive ? 'text-[#1759B6]' : 'text-[#66758A] hover:text-[#102746]'}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            {user ? (
              <Link to="/app" className="btn-primary px-4 py-2 text-sm">
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="text-sm font-medium text-[#102746] hover:text-[#1759B6] px-2">
                  Login
                </Link>
                <Link to="/signup" className="btn-primary px-4 py-2 text-sm">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[#E2E8F0] bg-[#0B1C33] text-[#CBD5E1]">
        <div className="mx-auto max-w-7xl px-6 py-12 grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1 space-y-3">
            <BrandLogo dark />
            <p className="text-xs leading-relaxed text-[#94A3B8]">
              Analyze. Diagnose. Improve. Verify. Enterprise website intelligence, security assessment, and remediation platform.
            </p>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-3">Platform</h4>
            <ul className="space-y-2 text-xs text-[#94A3B8]">
              <li><Link to="/product" className="hover:text-white">CASCADEIQ RESOLVE™</Link></li>
              <li><Link to="/solutions" className="hover:text-white">Solutions</Link></li>
              <li><Link to="/pricing" className="hover:text-white">Pricing</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-3">Resources</h4>
            <ul className="space-y-2 text-xs text-[#94A3B8]">
              <li><Link to="/resources" className="hover:text-white">Guides &amp; OWASP</Link></li>
              <li><Link to="/docs" className="hover:text-white">Documentation</Link></li>
              <li><Link to="/contact" className="hover:text-white">Contact Sales</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-white mb-3">Access</h4>
            <ul className="space-y-2 text-xs text-[#94A3B8]">
              <li><Link to="/login" className="hover:text-white">Sign In</Link></li>
              <li><Link to="/signup" className="hover:text-white">Create Account</Link></li>
              <li><Link to="/forgot-password" className="hover:text-white">Reset Password</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-[#94A3B8]">
          © {new Date().getFullYear()} CASCADEIQ AI. Built for transparent, measurable website improvement.
        </div>
      </footer>
    </div>
  );
};
