import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, Code2, ShieldCheck, Zap, ArrowRight } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import { apiRequest } from '../api/client';

export const ProductPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-6xl px-6 py-16 space-y-12">
      <div className="max-w-2xl">
        <h1 className="text-4xl font-bold text-[#102746]">CASCADEIQ RESOLVE™</h1>
        <p className="mt-3 text-base text-[#66758A]">
          One integrated workspace uniting passive website analysis, OWASP-aligned security assessment, ML anomaly detection, solution comparison, and measured improvement verification.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {[
          { t: 'External Website Analysis', d: 'Availability, HTTP status, DNS, TLS validity, redirect hops, TTFB, payload size, HTML/JS/CSS/image checks, robots.txt, and sitemap.xml.' },
          { t: 'Security Sentinel', d: 'Continuous passive monitoring of headers, Set-Cookie flags, CORS, mixed content, SRI, and permanent change event logging.' },
          { t: 'Solution Comparison Engine', d: 'Side-by-side Solution A vs Solution B evaluation covering benefits, complexity, cost, limitations, and rollback steps.' },
          { t: 'Verified Improvement Engine', d: 'Baseline recording and repeatable before-and-after verification with transparent delta calculation and remaining risks.' },
        ].map((c) => (
          <div key={c.t} className="panel p-6">
            <h3 className="text-base font-semibold text-[#102746]">{c.t}</h3>
            <p className="mt-2 text-sm text-[#66758A] leading-relaxed">{c.d}</p>
          </div>
        ))}
      </div>
      <Link to="/signup" className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm">
        Start Free Assessment <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  </PublicLayout>
);

export const SolutionsPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-6xl px-6 py-16 space-y-10">
      <div className="max-w-2xl">
        <h1 className="text-4xl font-bold text-[#102746]">Solutions by Team</h1>
        <p className="mt-3 text-base text-[#66758A]">Built for SaaS owners, SREs, full-stack developers, and security engineers who value evidence over hype.</p>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {[
          { icon: <Zap className="h-5 w-5" />, t: 'Engineering Teams', d: 'Catch latency regressions, broken assets, and missing compression before customers notice.' },
          { icon: <ShieldCheck className="h-5 w-5" />, t: 'Security & DevSecOps', d: 'Audit OWASP Top 10 / ASVS passive indicators with clear Confirmed vs Untested separation.' },
          { icon: <Code2 className="h-5 w-5" />, t: 'Founders & Agencies', d: 'Deliver client-ready PDF/Markdown health reports showing exact fixes and verified results.' },
        ].map((s) => (
          <div key={s.t} className="panel p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EAF2FC] text-[#1759B6]">{s.icon}</div>
            <h3 className="mt-4 text-base font-semibold text-[#102746]">{s.t}</h3>
            <p className="mt-2 text-sm text-[#66758A] leading-relaxed">{s.d}</p>
          </div>
        ))}
      </div>
    </div>
  </PublicLayout>
);

export const PricingPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-6xl px-6 py-16 space-y-10">
      <div className="text-center max-w-2xl mx-auto">
        <h1 className="text-4xl font-bold text-[#102746]">Pricing</h1>
        <p className="mt-3 text-base text-[#66758A]">Straightforward plans aligned with how many websites you monitor and verify.</p>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {[
          { name: 'Starter', price: '$0', desc: 'Individual builders', items: ['3 websites', 'Passive URL scans', 'Security Sentinel baseline', 'MD & JSON reports'] },
          { name: 'Professional', price: '$49/mo', desc: 'Growing SaaS teams', items: ['25 websites', 'Real-time polling & alerts', 'Before/after verification', 'GitHub PR workflow'], primary: true },
          { name: 'Enterprise', price: 'Custom', desc: 'High-compliance orgs', items: ['Unlimited websites', 'RBAC & audit logs', 'OpenTelemetry + Prometheus', 'PostgreSQL dedicated setup'] },
        ].map((p) => (
          <div key={p.name} className={`panel p-7 flex flex-col ${p.primary ? 'border-[#1759B6] ring-1 ring-[#1759B6]' : ''}`}>
            <div className="text-sm font-semibold text-[#102746]">{p.name}</div>
            <div className="mt-2 text-3xl font-bold text-[#102746]">{p.price}</div>
            <p className="mt-1 text-xs text-[#66758A]">{p.desc}</p>
            <ul className="mt-6 space-y-2.5 text-xs text-[#15243A] flex-1">
              {p.items.map((i) => <li key={i} className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#17865B]" /> {i}</li>)}
            </ul>
            <Link to="/signup" className={`mt-6 text-center py-2.5 text-sm ${p.primary ? 'btn-primary' : 'btn-secondary'}`}>Get Started</Link>
          </div>
        ))}
      </div>
    </div>
  </PublicLayout>
);

export const ResourcesPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-5xl px-6 py-16 space-y-8">
      <h1 className="text-4xl font-bold text-[#102746]">Resources &amp; Standards</h1>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {[
          { t: 'OWASP Top 10 & ASVS 5.0 Mapping', d: 'How CASCADEIQ AI aligns passive HTTP header, cookie, TLS, and CORS indicators responsibly.' },
          { t: 'Honest Core Web Vitals Guide', d: 'Why HTTP TTFB probes cannot replace real headless Lighthouse or RUM for LCP, INP, and CLS.' },
          { t: 'Domain Ownership Verification', d: 'Adding a _cascadeiq-verify DNS TXT record before authorizing deeper telemetry integrations.' },
          { t: 'Before-and-After Verification Playbook', d: 'Recording baselines, rolling out Guided Fixes safely, and confirming measured deltas.' },
        ].map((r) => (
          <div key={r.t} className="panel p-6 flex items-start gap-3">
            <BookOpen className="h-5 w-5 text-[#1759B6] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-[#102746]">{r.t}</h3>
              <p className="mt-1 text-xs text-[#66758A] leading-relaxed">{r.d}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  </PublicLayout>
);

export const DocsPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-5xl px-6 py-16 space-y-6">
      <h1 className="text-4xl font-bold text-[#102746]">Documentation</h1>
      <div className="panel p-6 space-y-3 text-sm text-[#15243A]">
        <h2 className="text-base font-semibold text-[#102746]">Quick API Endpoints</h2>
        <div className="rounded-lg bg-[#0B1C33] p-4 font-mono text-xs text-[#EAF2FC] space-y-1.5 overflow-x-auto">
          <div>POST /api/auth/login          # JWT authentication</div>
          <div>POST /api/resolve/analyze     # Full CASCADEIQ RESOLVE™ baseline</div>
          <div>POST /api/resolve/assessments/:id/verify   # Before/after verification</div>
          <div>GET  /api/resolve/assessments/:id/report?format=html|md|json</div>
          <div>POST /api/sentinel/pin        # Permanent passive security monitor</div>
          <div>GET  /api/docs                # Interactive OpenAPI Swagger UI</div>
        </div>
      </div>
    </div>
  </PublicLayout>
);

export const ContactPage: React.FC = () => {
  const [form, setForm] = useState({ full_name: '', email: '', company: '', subject: 'Platform Inquiry', message: '' });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/public/contact', { method: 'POST', body: JSON.stringify(form) });
      setSent(true);
    } catch (err: any) {
      setError(err.message || 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-3xl font-bold text-[#102746]">Contact Us</h1>
        <p className="mt-2 text-sm text-[#66758A]">Questions about enterprise deployments, OpenTelemetry, or security reviews?</p>
        <div className="panel mt-6 p-6">
          {sent ? (
            <div className="flex items-start gap-2.5 text-sm text-[#17865B]">
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
              <span>Thank you — your message has been logged with our team.</span>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {error && <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#D84B53]">{error}</div>}
              <input required placeholder="Full name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
              <input required type="email" placeholder="Work email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
              <input placeholder="Company (optional)" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className="w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2.5 text-sm focus:border-[#1759B6] focus:outline-none" />
              <textarea required rows={4} placeholder="How can we help?" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full rounded-lg border border-[#CBD5E1] p-3.5 text-sm focus:border-[#1759B6] focus:outline-none" />
              <button type="submit" disabled={busy} className="btn-primary w-full py-2.5 text-sm disabled:opacity-60">
                {busy ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          )}
        </div>
      </div>
    </PublicLayout>
  );
};
