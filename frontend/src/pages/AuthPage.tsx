import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Lock, ShieldCheck, Activity, GitFork, Sparkles, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';

export const AuthPage: React.FC = () => {
  const { login, register } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@cascadeiq.ai');
  const [password, setPassword] = useState('CascadeAdmin!2026');
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('Site Reliability Engineer');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        pushToast('Authenticated to CASCADEIQ AI', 'success');
      } else {
        await register(email, fullName, password, title);
        pushToast('Account created & signed in', 'success');
      }
      navigate('/');
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (roleEmail: string, rolePass: string) => {
    setMode('login');
    setEmail(roleEmail);
    setPassword(rolePass);
    setError('');
  };

  return (
    <div className="min-h-screen w-full bg-[#080D18] text-[#F3F6FC] flex flex-col lg:flex-row">
      {/* Left Enterprise Intelligence Showcase */}
      <div className="relative hidden lg:flex lg:w-[54%] flex-col justify-between p-12 border-r border-[#91A0B7]/10 grid-backdrop overflow-hidden">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#35C6F4]/15 border border-[#35C6F4]/35">
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#35C6F4]" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M4 6h10l2 4h4" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 12h7l3 6h6" strokeLinecap="round" strokeLinejoin="round" stroke="#8B7CFF" />
                <circle cx="19" cy="10" r="1.7" fill="#35C6F4" stroke="none" />
                <circle cx="19" cy="18" r="1.7" fill="#8B7CFF" stroke="none" />
              </svg>
            </div>
            <div>
              <div className="text-lg font-bold tracking-[0.04em]">
                CASCADEIQ <span className="text-[#35C6F4]">AI</span>
              </div>
              <div className="text-xs text-[#91A0B7] tracking-wide">Predict. Diagnose. Prevent.</div>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="mt-16 max-w-xl"
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#35C6F4]/25 bg-[#35C6F4]/10 px-3 py-1 text-[11px] font-medium text-[#35C6F4]">
              <ShieldCheck className="h-3.5 w-3.5" /> Enterprise Predictive AIOps Platform
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.15] tracking-tight text-[#F3F6FC]">
              Detect cascading failures before they reach production SLAs.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-[#91A0B7]">
              CASCADEIQ AI combines Isolation Forest anomaly attribution, chronologically validated XGBoost &amp; Random Forest failure prediction, and directed service dependency intelligence to rank probable root causes in seconds.
            </p>
          </motion.div>

          <div className="mt-12 grid grid-cols-1 gap-3.5 max-w-xl">
            {[
              {
                icon: <Sparkles className="h-4 w-4 text-[#35C6F4]" />,
                title: 'Unsupervised Anomaly Attribution',
                desc: 'Real-time Isolation Forest scoring across latency, CPU, memory, RPS, errors, and DB query times.',
              },
              {
                icon: <Activity className="h-4 w-4 text-[#8B7CFF]" />,
                title: '30-Minute Failure Risk Forecasting',
                desc: 'Class-balanced XGBoost & Random Forest models evaluated on unseen temporal test splits.',
              },
              {
                icon: <GitFork className="h-4 w-4 text-[#20C997]" />,
                title: 'Failure Propagation Intelligence',
                desc: 'Separates observed anomalies from predicted downstream blast radius across your topology.',
              },
            ].map((feat) => (
              <div key={feat.title} className="panel flex items-start gap-3.5 p-4 bg-[#121C2D]/90">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#182438] border border-[#91A0B7]/12">
                  {feat.icon}
                </div>
                <div>
                  <div className="text-sm font-medium text-[#F3F6FC]">{feat.title}</div>
                  <div className="mt-0.5 text-xs text-[#91A0B7]">{feat.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#91A0B7]/75">
          <span>RBAC &amp; JWT secured · FastAPI + Scikit-learn + XGBoost</span>
          <span className="font-mono">v1.0.0</span>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="flex flex-1 items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#35C6F4]/15 border border-[#35C6F4]/35">
              <Lock className="h-4 w-4 text-[#35C6F4]" />
            </div>
            <div>
              <div className="text-base font-bold tracking-wide">
                CASCADEIQ <span className="text-[#35C6F4]">AI</span>
              </div>
              <div className="text-[11px] text-[#91A0B7]">Predict. Diagnose. Prevent.</div>
            </div>
          </div>

          <div className="panel p-7 shadow-2xl">
            <div className="mb-6 flex rounded-lg bg-[#0D1422] p-1 border border-[#91A0B7]/10">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                  mode === 'login' ? 'bg-[#182438] text-[#F3F6FC]' : 'text-[#91A0B7] hover:text-[#F3F6FC]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                  mode === 'register' ? 'bg-[#182438] text-[#F3F6FC]' : 'text-[#91A0B7] hover:text-[#F3F6FC]'
                }`}
              >
                Create Account
              </button>
            </div>

            <h2 className="text-xl font-semibold tracking-tight text-[#F3F6FC]">
              {mode === 'login' ? 'Welcome back' : 'Join your workspace'}
            </h2>
            <p className="mt-1 text-xs text-[#91A0B7]">
              {mode === 'login'
                ? 'Authenticate to access live failure intelligence and ML models.'
                : 'Provision an SRE workspace account secured with bcrypt & JWT.'}
            </p>

            {error && (
              <div className="mt-4 rounded-lg border border-[#F06472]/30 bg-[#F06472]/10 px-3 py-2 text-xs text-[#F06472]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Full Name</label>
                    <input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Jordan Patel"
                      className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-sm text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Role Title</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Staff SRE"
                      className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-sm text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Work Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="engineer@company.com"
                  className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-sm text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-sm text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#35C6F4] py-2.5 text-sm font-semibold text-[#080D18] transition-colors hover:bg-[#5AD2F7] disabled:opacity-60"
              >
                {submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In to Console' : 'Create Account'}
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            {/* Demo role quick selectors */}
            <div className="mt-6 border-t border-[#91A0B7]/12 pt-4">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#91A0B7]">
                Demo Workspace Credentials
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'Admin', email: 'admin@cascadeiq.ai', pass: 'CascadeAdmin!2026' },
                  { label: 'SRE', email: 'sre@cascadeiq.ai', pass: 'CascadeSRE!2026' },
                  { label: 'ML Eng', email: 'ml@cascadeiq.ai', pass: 'CascadeML!2026' },
                ].map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    onClick={() => quickFill(d.email, d.pass)}
                    className="rounded-lg border border-[#91A0B7]/15 bg-[#182438]/70 px-2 py-1.5 text-[11px] font-medium text-[#F3F6FC] hover:border-[#35C6F4]/40 hover:text-[#35C6F4]"
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
