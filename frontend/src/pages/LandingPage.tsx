import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  Gauge,
  Globe,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

const FAQS = [
  {
    q: 'Does CASCADEIQ AI modify my website automatically?',
    a: 'Never. Entering a URL runs strictly passive, non-destructive HTTP/DNS/TLS/HTML analysis. Assisted PRs or automated changes always require verified domain ownership and explicit user approval.',
  },
  {
    q: 'Are security scores guaranteed to prove my site is 100% secure?',
    a: 'No. Passive URL inspection checks observable posture (HTTPS/TLS, headers, cookies, CORS, mixed content, SRI). Controls like authentication, authorization, and dependency CVEs are clearly labeled Untested until authorized access is provided.',
  },
  {
    q: 'How does CASCADEIQ RESOLVE™ verify improvements?',
    a: 'Before you apply a fix, RESOLVE records your baseline metrics. After you implement a change, click Re-Test & Verify to run equivalent probes and calculate measured before-and-after deltas.',
  },
  {
    q: 'What machine learning models power the platform?',
    a: 'Isolation Forest scores multi-dimensional anomalies, XGBoost / Random Forest predicts failure risk on chronological splits, and an autoregressive Ridge model forecasts short-horizon latency trends.',
  },
];

export const LandingPage: React.FC = () => {
  const [url, setUrl] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const navigate = useNavigate();

  const handleAnalyze = (e: React.FormEvent) => {
    e.preventDefault();
    const target = url.trim();
    if (target) {
      navigate(`/login?next=${encodeURIComponent(`/app/resolve?url=${encodeURIComponent(target)}`)}`);
    } else {
      navigate('/signup');
    }
  };

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section className="bg-white border-b border-[#E2E8F0]">
        <div className="mx-auto max-w-7xl px-6 py-20 lg:py-24 grid grid-cols-1 gap-14 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6 space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-[#EAF2FC] px-3 py-1 text-xs font-medium text-[#1759B6]">
              <ShieldCheck className="h-3.5 w-3.5" /> Introducing CASCADEIQ RESOLVE™
            </span>
            <h1 className="text-4xl font-bold tracking-tight text-[#102746] sm:text-5xl leading-[1.12]">
              Analyze. Understand. Improve. Verify.
            </h1>
            <p className="text-base leading-relaxed text-[#66758A] max-w-xl">
              An intelligent platform that analyzes websites, identifies performance and security problems, recommends expert solutions, assists implementation, and verifies measurable improvements.
            </p>

            <form onSubmit={handleAnalyze} className="flex flex-col gap-2.5 sm:flex-row pt-2">
              <div className="flex flex-1 items-center gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F6F8FB] px-3.5 py-2.5 focus-within:border-[#1759B6] focus-within:bg-white">
                <Globe className="h-4 w-4 text-[#66758A] shrink-0" />
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://your-website.com"
                  className="flex-1 bg-transparent text-sm text-[#15243A] placeholder:text-[#66758A] focus:outline-none"
                />
              </div>
              <button type="submit" className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap">
                Analyze Website <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-[#66758A]">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-[#17865B]" /> Passive non-destructive checks</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-[#17865B]" /> Before &amp; after verification</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-[#17865B]" /> No fabricated scores</span>
            </div>
          </div>

          {/* Crisp Product Dashboard Preview */}
          <div className="lg:col-span-6">
            <div className="panel-elevated overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#0B1C33] px-4 py-2.5 text-xs text-white">
                <span className="font-semibold">CASCADEIQ RESOLVE™ — Assessment Preview</span>
                <span className="rounded bg-[#1759B6] px-2 py-0.5 text-[10px]">Sample UI</span>
              </div>
              <div className="p-5 space-y-4 bg-[#F6F8FB]">
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { l: 'Health Score', v: '74/100', c: '#102746' },
                    { l: 'Security Headers', v: 'Grade B', c: '#1759B6' },
                    { l: 'Origin TTFB', v: '184ms', c: '#17865B' },
                  ].map((k) => (
                    <div key={k.l} className="rounded-lg border border-[#E2E8F0] bg-white p-3">
                      <div className="text-[10px] text-[#66758A]">{k.l}</div>
                      <div className="mt-1 text-lg font-bold" style={{ color: k.c }}>{k.v}</div>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#102746]">Missing Content-Security-Policy (CSP)</span>
                    <span className="rounded bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-medium text-[#D84B53]">High</span>
                  </div>
                  <p className="text-[11px] text-[#66758A]">Solution A: Nginx Reverse Proxy · Solution B: App Middleware with Nonces</p>
                  <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-2 text-[11px]">
                    <span className="text-[#17865B] font-medium">✓ Baseline recorded</span>
                    <span className="text-[#1759B6] font-medium">View A–N Report →</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-3 flex items-center justify-between text-xs">
                  <span className="text-[#66758A]">Untested controls clearly disclosed</span>
                  <span className="font-mono text-[11px] text-[#102746]">7 items</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why CASCADEIQ AI */}
      <section className="mx-auto max-w-7xl px-6 py-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold tracking-tight text-[#102746]">Why CASCADEIQ AI?</h2>
          <p className="mt-3 text-sm text-[#66758A]">
            Traditional scanners hand you a noisy checklist and stop. CASCADEIQ AI turns observable website data into prioritized, verifiable improvement.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            { icon: <Gauge className="h-5 w-5" />, title: 'Performance Intelligence', desc: 'Measure TTFB, p95, jitter, compression, caching, and resource loading — while transparently labeling Core Web Vitals that require Lighthouse/RUM.' },
            { icon: <ShieldCheck className="h-5 w-5" />, title: 'OWASP-Aligned Security', desc: 'Passive assessment of TLS, security headers, cookie flags, CORS posture, mixed content, and SRI with clear separation of confirmed vs untested controls.' },
            { icon: <Wrench className="h-5 w-5" />, title: 'CASCADEIQ RESOLVE™', desc: 'A–N remediation reports comparing Solution A vs Solution B, effort estimates, rollback steps, and copyable configuration fixes.' },
            { icon: <Sparkles className="h-5 w-5" />, title: 'Real ML Diagnostics', desc: 'Isolation Forest anomaly detection, XGBoost risk prediction, and autoregressive latency forecasting running on live collected telemetry.' },
            { icon: <Activity className="h-5 w-5" />, title: 'Improvement Verification', desc: 'Re-run equivalent live tests after applying fixes to compute honest before-and-after deltas and confirm resolution.' },
            { icon: <FileText className="h-5 w-5" />, title: 'Executive Reports', desc: 'Export structured Markdown, JSON, and print-ready PDF website intelligence reports including remaining risks and roadmap.' },
          ].map((f) => (
            <div key={f.title} className="panel p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EAF2FC] text-[#1759B6]">
                {f.icon}
              </div>
              <h3 className="mt-4 text-base font-semibold text-[#102746]">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#66758A]">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-y border-[#E2E8F0] bg-white py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-bold tracking-tight text-[#102746]">How It Works</h2>
            <p className="mt-3 text-sm text-[#66758A]">A disciplined seven-stage improvement lifecycle designed for real engineering teams.</p>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-7">
            {['Analyze', 'Identify', 'Explain', 'Recommend', 'Implement', 'Verify', 'Improve'].map((step, i) => (
              <div key={step} className="rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] p-4 text-center">
                <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-[#102746] text-xs font-semibold text-white">
                  {i + 1}
                </div>
                <div className="mt-2.5 text-sm font-semibold text-[#102746]">{step}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Preview */}
      <section className="mx-auto max-w-7xl px-6 py-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold tracking-tight text-[#102746]">Simple, Transparent Plans</h2>
          <p className="mt-3 text-sm text-[#66758A]">Start free locally or scale across your entire engineering organization.</p>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            { name: 'Starter', price: '$0', desc: 'For individual developers & side projects', features: ['3 monitored websites', 'Passive RESOLVE™ scans', 'Security Sentinel alerts', 'Markdown & JSON reports'] },
            { name: 'Professional', price: '$49', desc: 'For product teams shipping weekly', features: ['25 monitored websites', 'Continuous real-time polling', 'Before/after verification history', 'GitHub Assisted PR integration'], highlight: true },
            { name: 'Enterprise', price: 'Custom', desc: 'For security & SRE organizations', features: ['Unlimited websites & RBAC', 'OpenTelemetry & Prometheus', 'Authorized active testing scopes', 'Dedicated PostgreSQL & SLA'] },
          ].map((plan) => (
            <div
              key={plan.name}
              className={`panel p-7 flex flex-col ${plan.highlight ? 'border-[#1759B6] ring-1 ring-[#1759B6]' : ''}`}
            >
              <div className="text-sm font-semibold text-[#102746]">{plan.name}</div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-[#102746]">{plan.price}</span>
                {plan.price.startsWith('$') && <span className="text-xs text-[#66758A]">/ month</span>}
              </div>
              <p className="mt-1.5 text-xs text-[#66758A]">{plan.desc}</p>
              <ul className="mt-6 space-y-2.5 text-xs text-[#15243A] flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#17865B] shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              <Link
                to="/signup"
                className={`mt-7 block text-center py-2.5 text-sm ${plan.highlight ? 'btn-primary' : 'btn-secondary'}`}
              >
                Get Started
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* FAQs */}
      <section className="border-t border-[#E2E8F0] bg-white py-20">
        <div className="mx-auto max-w-3xl px-6">
          <h2 className="text-center text-3xl font-bold tracking-tight text-[#102746] mb-10">Frequently Asked Questions</h2>
          <div className="space-y-3">
            {FAQS.map((item, idx) => {
              const open = openFaq === idx;
              return (
                <div key={item.q} className="panel overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(open ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#102746]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`h-4 w-4 text-[#66758A] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && <div className="border-t border-[#E2E8F0] px-5 py-4 text-sm leading-relaxed text-[#66758A]">{item.a}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </PublicLayout>
  );
};
