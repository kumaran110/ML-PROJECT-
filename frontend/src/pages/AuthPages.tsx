import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { apiRequest } from '../api/client';
import { BrandLogo } from '../components/PublicLayout';

const AuthShell: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({ title, subtitle, children }) => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-[#F6F8FB] px-4 py-12">
    <div className="mb-6"><BrandLogo /></div>
    <div className="panel w-full max-w-md p-8 shadow-sm">
      <h1 className="text-2xl font-bold text-[#102746]">{title}</h1>
      <p className="mt-1.5 text-sm text-[#66758A]">{subtitle}</p>
      <div className="mt-6">{children}</div>
    </div>
    <div className="mt-6 flex items-center gap-1.5 text-xs text-[#66758A]">
      <ShieldCheck className="h-3.5 w-3.5 text-[#1759B6]" /> Secured with bcrypt hashing, JWT sessions &amp; rate limiting
    </div>
  </div>
);

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [email, setEmail] = useState('admin@cascadeiq.ai');
  const [password, setPassword] = useState('CascadeAdmin!2026');
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      pushToast('Signed in to CASCADEIQ AI', 'success');
      const next = params.get('next');
      navigate(next && next.startsWith('/') ? next : '/app');
    } catch (err: any) {
      setError(err.message || 'Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome Back" subtitle="Sign in to your CASCADEIQ AI workspace.">
      {error && <div className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#D84B53]">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#15243A]">Email</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#15243A]">Password</label>
          <div className="relative">
            <input type={showPwd ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 pr-10 text-sm focus:border-[#1759B6] focus:outline-none" />
            <button type="button" onClick={() => setShowPwd((s) => !s)} className="absolute right-3 top-3 text-[#66758A] hover:text-[#102746]">
              {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs">
          <label className="inline-flex items-center gap-2 text-[#66758A]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="rounded border-[#CBD5E1]" />
            Remember me
          </label>
          <Link to="/forgot-password" className="font-medium text-[#1759B6] hover:underline">Forgot password?</Link>
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full py-2.5 text-sm disabled:opacity-60">
          {busy ? 'Signing in...' : 'Login'}
        </button>
      </form>

      <div className="mt-5 grid grid-cols-2 gap-2.5 text-xs">
        <button type="button" onClick={() => pushToast('Google OAuth not configured', 'info', 'Set GOOGLE_CLIENT_ID in .env to enable.')} className="btn-secondary py-2">Google (Config)</button>
        <button type="button" onClick={() => pushToast('GitHub OAuth not configured', 'info', 'Set GITHUB_CLIENT_ID in .env to enable.')} className="btn-secondary py-2">GitHub (Config)</button>
      </div>

      <div className="mt-5 border-t border-[#E2E8F0] pt-4 text-center text-xs text-[#66758A]">
        New here? <Link to="/signup" className="font-semibold text-[#1759B6] hover:underline">Create Account</Link>
      </div>
    </AuthShell>
  );
};

export const SignupPage: React.FC = () => {
  const { register } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const strength = password.length >= 12 && /[A-Z]/.test(password) && /\d/.test(password) && /[^a-zA-Z0-9]/.test(password)
    ? { label: 'Strong', color: '#17865B', width: '100%' }
    : password.length >= 8
    ? { label: 'Fair', color: '#D99124', width: '60%' }
    : password.length > 0
    ? { label: 'Weak', color: '#D84B53', width: '30%' }
    : { label: '', color: '#E2E8F0', width: '0%' };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) return setError('Passwords do not match.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (!agree) return setError('Please accept the Terms and Privacy Policy.');
    setBusy(true);
    try {
      await register(email, fullName, password, 'Website Owner');
      pushToast('Account created', 'success');
      navigate('/app');
    } catch (err: any) {
      setError(err.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create Account" subtitle="Start analyzing and verifying websites in minutes.">
      {error && <div className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#D84B53]">{error}</div>}
      <form onSubmit={submit} className="space-y-3.5">
        <input required placeholder="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
        <input required type="email" placeholder="Work email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
        <input placeholder="Phone number (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
        <div>
          <input required type="password" placeholder="Password (min 8 chars)" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
          {strength.label && (
            <div className="mt-1.5 flex items-center gap-2 text-[11px]">
              <div className="h-1 flex-1 rounded-full bg-[#E2E8F0]"><div className="h-full rounded-full" style={{ width: strength.width, backgroundColor: strength.color }} /></div>
              <span style={{ color: strength.color }} className="font-medium">{strength.label}</span>
            </div>
          )}
        </div>
        <input required type="password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
        <label className="flex items-start gap-2 text-xs text-[#66758A]">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 rounded border-[#CBD5E1]" />
          <span>I agree to the Terms &amp; Conditions and Privacy Policy.</span>
        </label>
        <button type="submit" disabled={busy} className="btn-primary w-full py-2.5 text-sm disabled:opacity-60">
          {busy ? 'Creating account...' : 'Create Account'}
        </button>
      </form>
      <div className="mt-5 border-t border-[#E2E8F0] pt-4 text-center text-xs text-[#66758A]">
        Already have an account? <Link to="/login" className="font-semibold text-[#1759B6] hover:underline">Login</Link>
      </div>
    </AuthShell>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setRes(data);
    } catch (err: any) {
      setError(err.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Forgot Password" subtitle="We'll prepare a single-use password reset token.">
      {error && <div className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#D84B53]">{error}</div>}
      {res ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-xs text-[#17865B] flex gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{res.message}</span>
          </div>
          {res.dev_reset_token && (
            <div className="rounded-lg border border-[#BFDBFE] bg-[#EAF2FC] p-3 text-xs space-y-2">
              <div className="text-[#102746] font-medium">{res.dev_notice}</div>
              <Link to={`/reset-password?token=${encodeURIComponent(res.dev_reset_token)}`} className="btn-primary block text-center py-2 text-xs">
                Proceed to Reset Password
              </Link>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <input required type="email" placeholder="Enter your account email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
          <button type="submit" disabled={busy} className="btn-primary w-full py-2.5 text-sm">{busy ? 'Sending...' : 'Send Reset Link'}</button>
        </form>
      )}
      <div className="mt-5 text-center text-xs"><Link to="/login" className="text-[#1759B6] hover:underline">Back to Login</Link></div>
    </AuthShell>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) return setError('Passwords do not match.');
    try {
      await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, new_password: password }) });
      setDone(true);
    } catch (err: any) {
      setError(err.message || 'Reset failed.');
    }
  };

  return (
    <AuthShell title="Reset Password" subtitle="Set a new password (minimum 8 characters).">
      {error && <div className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#D84B53]">{error}</div>}
      {done ? (
        <div className="space-y-4 text-center">
          <div className="rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] p-4 text-xs text-[#17865B]">Password updated successfully!</div>
          <Link to="/login" className="btn-primary block py-2.5 text-sm">Sign In Now</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3.5">
          <input required placeholder="Reset token" value={token} onChange={(e) => setToken(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 font-mono text-xs" />
          <input required type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm" />
          <input required type="password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm" />
          <button type="submit" className="btn-primary w-full py-2.5 text-sm">Reset Password</button>
        </form>
      )}
    </AuthShell>
  );
};
