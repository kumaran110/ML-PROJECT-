import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cookie,
  GitCommitHorizontal,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ThumbsUp,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { EmptyState, MetricCard, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const SecuritySentinelPage: React.FC = () => {
  const { pushToast } = useApp();

  const [overview, setOverview] = useState<any>({ total_sites: 0, total_events: 0, total_feedback: 0, open_findings: 0, sites: [] });
  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null);
  const [dossier, setDossier] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'findings' | 'events' | 'surface' | 'feedback' | 'trends'>('findings');
  const [expandedFinding, setExpandedFinding] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [pinUrl, setPinUrl] = useState('');
  const [pinLabel, setPinLabel] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  // Inline feedback form state
  const [fbStatus, setFbStatus] = useState('acknowledged');
  const [fbRating, setFbRating] = useState<'helpful' | 'needs_review'>('helpful');
  const [fbSolution, setFbSolution] = useState('');
  const [fbComment, setFbComment] = useState('');
  const [fbSubmitting, setFbSubmitting] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest('/sentinel/overview');
      setOverview(res);
      return res.sites || [];
    } catch {
      return [];
    }
  }, []);

  const loadDossier = useCallback(async (siteId: number) => {
    try {
      const res = await apiRequest(`/sentinel/sites/${siteId}`);
      setSelectedSiteId(siteId);
      setDossier(res);
      const firstKey = res?.sentinel?.security_findings?.[0]?.key;
      if (firstKey) setExpandedFinding(firstKey);
    } catch (err: any) {
      pushToast('Failed to load site dossier', 'error', err.message);
    }
  }, [pushToast]);

  useEffect(() => {
    loadOverview().then((sites) => {
      if (sites.length > 0 && !selectedSiteId) {
        loadDossier(sites[0].id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePinAndScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinUrl.trim()) return;
    setError('');
    setScanning(true);
    try {
      const res = await apiRequest('/sentinel/pin', {
        method: 'POST',
        body: JSON.stringify({ url: pinUrl.trim(), label: pinLabel.trim(), poll_interval_sec: 20 }),
      });
      setPinUrl('');
      setPinLabel('');
      pushToast(`Pinned & deeply scanned ${res.host}`, 'success', `${res.events_logged?.length || 0} event(s) logged`);
      await loadOverview();
      await loadDossier(res.site_id);
      setActiveTab('findings');
    } catch (err: any) {
      setError(err.message || 'Scan failed.');
      pushToast('Pin/scan failed', 'error', err.message);
    } finally {
      setScanning(false);
    }
  };

  const handleDeepScan = async () => {
    if (!selectedSiteId) return;
    setScanning(true);
    try {
      const res = await apiRequest(`/sentinel/sites/${selectedSiteId}/deep-scan`, { method: 'POST' });
      pushToast('Deep passive security scan complete', 'success', `Logged ${res.events_logged?.length || 0} change event(s)`);
      await loadOverview();
      await loadDossier(selectedSiteId);
    } catch (err: any) {
      pushToast('Deep scan failed', 'error', err.message);
    } finally {
      setScanning(false);
    }
  };

  const handleSubmitFeedback = async (finding: any) => {
    if (!selectedSiteId) return;
    setFbSubmitting(true);
    try {
      await apiRequest(`/sentinel/sites/${selectedSiteId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          finding_key: finding.key,
          finding_title: finding.title,
          triage_status: fbStatus,
          rating: fbRating,
          chosen_solution: fbSolution,
          comment: fbComment,
        }),
      });
      setFbComment('');
      setFbSolution('');
      pushToast('Feedback saved to permanent audit log', 'success');
      await loadOverview();
      await loadDossier(selectedSiteId);
    } catch (err: any) {
      pushToast('Failed to save feedback', 'error', err.message);
    } finally {
      setFbSubmitting(false);
    }
  };

  const copyCode = (id: string, code: string) => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    pushToast('Solution snippet copied', 'success');
  };

  const sentinel = dossier?.sentinel;
  const findings: any[] = sentinel?.security_findings || [];
  const events: any[] = (dossier?.events || []).filter((e: any) => !eventFilter || e.event_type === eventFilter);
  const feedbackList: any[] = dossier?.feedback || [];
  const samples: any[] = dossier?.samples || [];

  const getFeedbackForFinding = (key: string) => feedbackList.filter((f) => f.finding_key === key);

  return (
    <div className="space-y-8">
      <SectionHeader
        title="Security Sentinel"
        badge="Permanent Audit"
        description="Continuously analyzes pinned websites, tracks every change, explains each problem and risk clearly, and offers actionable solutions."
      />

      {/* Global Sentinel KPIs */}
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        <MetricCard label="Permanent Sites" value={overview.total_sites} icon={<Globe className="h-4 w-4" />} />
        <MetricCard label="Open Findings" value={overview.open_findings} icon={<ShieldAlert className="h-4 w-4" />} accent={overview.open_findings > 0 ? 'warn' : 'ok'} />
        <MetricCard label="Logged Changes" value={overview.total_events} icon={<GitCommitHorizontal className="h-4 w-4" />} />
        <MetricCard label="Feedback Entries" value={overview.total_feedback} icon={<MessageSquare className="h-4 w-4" />} />
      </div>

      {/* Pin Permanent URL Bar — flat clean surface, zero gradient */}
      <form onSubmit={handlePinAndScan} className="panel p-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex flex-1 items-center gap-3 rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-3.5 py-2.5 focus-within:border-[#38BDF8]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#94A3B8]" />
          <input
            type="text"
            value={pinUrl}
            onChange={(e) => setPinUrl(e.target.value)}
            placeholder="Paste website URL to pin permanently (e.g. https://example.com)"
            className="flex-1 bg-transparent font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
          />
        </div>
        <input
          type="text"
          value={pinLabel}
          onChange={(e) => setPinLabel(e.target.value)}
          placeholder="Label (optional)"
          className="rounded-lg border border-[#94A3B8]/20 bg-[#0B111B] px-3.5 py-2.5 text-xs text-[#F1F5F9] placeholder:text-[#64748B] lg:w-44 focus:border-[#38BDF8] focus:outline-none"
        />
        <button
          type="submit"
          disabled={scanning}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#38BDF8] px-5 py-2.5 text-xs font-semibold text-[#0B111B] hover:bg-[#7DD3FC] disabled:opacity-60 whitespace-nowrap"
        >
          {scanning ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Scanning...</> : <>Pin &amp; Audit <ArrowRight className="h-3.5 w-3.5" /></>}
        </button>
      </form>
      {error && <div className="rounded-lg border border-[#F87171]/30 bg-[#2B171B] px-4 py-2.5 text-xs text-[#F87171]">{error}</div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Pinned Sites List */}
        <div className="lg:col-span-3">
          <div className="panel overflow-hidden">
            <div className="border-b border-[#91A0B7]/10 px-4 py-3 text-sm font-semibold text-[#F3F6FC] flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#8B7CFF]" /> Permanent Targets
            </div>
            <div className="divide-y divide-[#91A0B7]/10 max-h-[640px] overflow-y-auto">
              {(overview.sites || []).length === 0 && (
                <div className="p-5 text-center text-xs text-[#91A0B7]">Pin your first website above to start permanent deep security tracking.</div>
              )}
              {(overview.sites || []).map((s: any) => (
                <button
                  key={s.id}
                  onClick={() => loadDossier(s.id)}
                  className={`w-full p-3.5 text-left transition-colors ${selectedSiteId === s.id ? 'bg-[#182438]' : 'hover:bg-[#182438]/45'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#F3F6FC] truncate">{s.host}</span>
                    <span className="rounded bg-[#0D1422] px-1.5 py-0.5 font-mono text-[10px] text-[#35C6F4]">{s.security_grade}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#91A0B7]">
                    <span>{s.findings_count} findings</span>
                    <span>{s.events_count} moves</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <StatusBadge value={s.status} />
                    <span className="font-mono text-[10px] text-[#91A0B7]">{formatRelativeTime(s.last_checked_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Deep Dossier */}
        <div className="space-y-6 lg:col-span-9">
          {!dossier && (
            <EmptyState
              title="Select or pin a website for deep permanent analysis"
              description="Security Sentinel passively audits headers, cookies, CORS, mixed-content, SRI, and TLS, logs every single change over time, lets you submit feedback, and provides multiple solutions per issue."
              icon={<Shield className="h-8 w-8 text-[#64748B]" />}
            />
          )}

          {dossier && (
            <>
              {/* Target Header */}
              <div className="panel p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-base font-semibold text-[#F1F5F9]">{dossier.site.host}</span>
                    <StatusBadge value={dossier.site.status} />
                    <span className="text-xs font-mono text-[#94A3B8]">
                      Security Score: <strong className="text-[#F1F5F9]">{sentinel ? `${sentinel.security_score}/100` : '—'}</strong>
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-[#64748B] truncate">{dossier.site.url}</div>
                </div>
                <button
                  onClick={handleDeepScan}
                  disabled={scanning}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#94A3B8]/25 bg-[#1A2538] px-4 py-2 text-xs font-medium text-[#F1F5F9] hover:border-[#38BDF8] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} /> Run Deep Scan
                </button>
              </div>

              {/* Plain-English Diagnostic Summary — clean left accent bar, flat surface */}
              {sentinel && (
                <div
                  className="panel p-6 border-l-4"
                  style={{
                    borderLeftColor:
                      sentinel.overall_risk_level === 'critical'
                        ? '#F87171'
                        : sentinel.overall_risk_level === 'high'
                        ? '#FACC15'
                        : '#4ADE80',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                      Diagnostic Summary
                    </span>
                    <StatusBadge value={sentinel.overall_risk_level || 'low'} />
                  </div>
                  <p className="text-sm font-medium leading-relaxed text-[#F1F5F9]">{sentinel.diagnosis_summary}</p>
                  {sentinel.biggest_problem && (
                    <div className="mt-5 grid grid-cols-1 gap-6 border-t border-[#94A3B8]/12 pt-4 md:grid-cols-2">
                      <div>
                        <div className="text-xs font-medium text-[#94A3B8]">What is the problem</div>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#E6EDF7]">{sentinel.biggest_problem.what_is_wrong}</p>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[#94A3B8]">
                          What is the risk <span className="font-mono text-[#F87171] ml-1">({sentinel.biggest_problem.risk_score}/100)</span>
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#E6EDF7]">{sentinel.biggest_problem.risk_explanation}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Clean underline tabs */}
              <div className="flex flex-wrap gap-6 border-b border-[#94A3B8]/14">
                {[
                  { id: 'findings', label: `Findings (${findings.length})` },
                  { id: 'events', label: `Activity Log (${dossier.events?.length || 0})` },
                  { id: 'surface', label: 'Cookies & CORS' },
                  { id: 'feedback', label: `Feedback (${feedbackList.length})` },
                  { id: 'trends', label: 'Latency Trend' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`border-b-2 pb-3 text-sm font-medium transition-colors ${
                      activeTab === tab.id
                        ? 'border-[#38BDF8] text-[#F1F5F9]'
                        : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab 1: Findings with Multiple Solutions & Inline Feedback */}
              {activeTab === 'findings' && (
                <div className="space-y-3">
                  {!sentinel && (
                    <div className="panel p-5 text-xs text-[#91A0B7]">
                      Click <strong className="text-[#35C6F4]">Run Deep Security Scan</strong> above to execute full passive cookie, CORS, mixed-content, SRI, header, and multi-solution analysis.
                    </div>
                  )}
                  {sentinel && findings.length === 0 && (
                    <div className="panel flex items-center gap-2 p-5 text-xs text-[#20C997] border-[#20C997]/25">
                      <CheckCircle2 className="h-4 w-4" /> No passive security posture issues found on latest scan!
                    </div>
                  )}
                  {findings.map((f) => {
                    const isOpen = expandedFinding === f.key;
                    const fbItems = getFeedbackForFinding(f.key);
                    const latestFb = fbItems[0];
                    return (
                      <div key={f.key} className="panel overflow-hidden">
                        <button
                          onClick={() => {
                            setExpandedFinding(isOpen ? null : f.key);
                            setFbSolution(f.solutions?.[0]?.label || '');
                          }}
                          className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-[#182438]/40"
                        >
                          <div className="min-w-0 space-y-3 flex-1 pr-4">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="text-sm font-semibold text-[#F1F5F9]">{f.title}</span>
                              <StatusBadge value={f.severity} />
                              <span className="font-mono text-xs text-[#94A3B8]">
                                Risk {f.risk_score ?? 50}/100
                              </span>
                              {latestFb && <StatusBadge value={latestFb.triage_status} />}
                            </div>
                            <div className="space-y-1.5 text-xs leading-relaxed text-[#CBD5E1]">
                              <div>
                                <span className="font-medium text-[#94A3B8]">Problem: </span>
                                {f.what_is_wrong || f.evidence}
                              </div>
                              <div>
                                <span className="font-medium text-[#94A3B8]">Risk: </span>
                                {f.risk_explanation || 'May weaken reliability or security.'}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-[#8B7CFF]">
                            <span>{f.solutions?.length || 0} solutions</span>
                            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-[#91A0B7]/10 bg-[#0D1422]/60 p-4 space-y-4">
                            {/* Multiple Solution Options */}
                            <div className="space-y-2.5">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#20C997]">
                                Recommended Solutions ({f.solutions?.length || 0} options)
                              </div>
                              {(f.solutions || []).map((sol: any, sIdx: number) => (
                                <div key={sIdx} className="rounded-xl border border-[#20C997]/20 bg-[#121C2D] p-3.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[#F3F6FC]">{sol.label}</span>
                                    <span className="rounded bg-[#20C997]/12 px-2 py-0.5 font-mono text-[10px] text-[#20C997]">Effort: {sol.effort}</span>
                                  </div>
                                  <p className="mt-1 text-xs text-[#91A0B7]">{sol.steps}</p>
                                  {sol.code && (
                                    <div className="relative mt-2 rounded-lg border border-[#91A0B7]/15 bg-[#080D18] p-3 font-mono text-[11px] text-[#35C6F4] overflow-x-auto">
                                      <button
                                        onClick={() => copyCode(`${f.key}-${sIdx}`, sol.code)}
                                        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-[#182438] px-2 py-0.5 text-[10px] text-[#F3F6FC] hover:text-[#35C6F4]"
                                      >
                                        {copiedId === `${f.key}-${sIdx}` ? <Check className="h-3 w-3 text-[#20C997]" /> : <Copy className="h-3 w-3" />}
                                        {copiedId === `${f.key}-${sIdx}` ? 'Copied' : 'Copy'}
                                      </button>
                                      <pre className="pr-16 whitespace-pre-wrap">{sol.code}</pre>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>

                            {/* Inline Feedback & Triage Form */}
                            <div className="rounded-xl border border-[#8B7CFF]/25 bg-[#121C2D] p-4 space-y-3">
                              <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F6FC]">
                                  <MessageSquare className="h-3.5 w-3.5 text-[#8B7CFF]" /> Submit Feedback &amp; Triage Decision
                                </span>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setFbRating('helpful')}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] ${fbRating === 'helpful' ? 'border-[#20C997] bg-[#20C997]/15 text-[#20C997]' : 'border-[#91A0B7]/20 text-[#91A0B7]'}`}
                                  >
                                    <ThumbsUp className="h-3 w-3" /> Helpful
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setFbRating('needs_review')}
                                    className={`rounded-md border px-2 py-1 text-[10px] ${fbRating === 'needs_review' ? 'border-[#F5B942] bg-[#F5B942]/15 text-[#F5B942]' : 'border-[#91A0B7]/20 text-[#91A0B7]'}`}
                                  >
                                    Needs Review
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                <select
                                  value={fbStatus}
                                  onChange={(e) => setFbStatus(e.target.value)}
                                  className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-2.5 py-2 text-xs text-[#F3F6FC]"
                                >
                                  <option value="acknowledged">Acknowledged</option>
                                  <option value="resolved">Resolved (Fixed)</option>
                                  <option value="accepted_risk">Accepted Risk</option>
                                  <option value="false_positive">False Positive</option>
                                </select>
                                <select
                                  value={fbSolution}
                                  onChange={(e) => setFbSolution(e.target.value)}
                                  className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-2.5 py-2 text-xs text-[#F3F6FC]"
                                >
                                  <option value="">Chosen solution (optional)</option>
                                  {(f.solutions || []).map((sol: any) => (
                                    <option key={sol.label} value={sol.label}>{sol.label}</option>
                                  ))}
                                </select>
                              </div>

                              <textarea
                                rows={2}
                                value={fbComment}
                                onChange={(e) => setFbComment(e.target.value)}
                                placeholder="Write your feedback, verification notes, or follow-up steps..."
                                className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] p-2.5 text-xs text-[#F3F6FC] focus:border-[#8B7CFF] focus:outline-none"
                              />
                              <button
                                onClick={() => handleSubmitFeedback(f)}
                                disabled={fbSubmitting}
                                className="rounded-lg bg-[#8B7CFF] px-3.5 py-1.5 text-xs font-semibold text-[#080D18] hover:bg-[#a195ff] disabled:opacity-60"
                              >
                                {fbSubmitting ? 'Saving...' : 'Save Feedback to Log'}
                              </button>

                              {fbItems.length > 0 && (
                                <div className="border-t border-[#91A0B7]/10 pt-2.5 space-y-1.5">
                                  {fbItems.slice(0, 3).map((item) => (
                                    <div key={item.id} className="text-[11px] text-[#91A0B7] flex flex-wrap items-center gap-2">
                                      <StatusBadge value={item.triage_status} />
                                      <span className="text-[#F3F6FC]">{item.comment || 'No comment'}</span>
                                      <span className="font-mono text-[10px]">({item.author_email} · {formatRelativeTime(item.created_at)})</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tab 2: Activity Log ("Every Single Move") */}
              {activeTab === 'events' && (
                <div className="panel p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#F3F6FC]">Permanent Change &amp; Event Log</h3>
                      <p className="text-xs text-[#91A0B7]">Every status shift, security header change, latency spike, domain addition, and feedback entry.</p>
                    </div>
                    <select
                      value={eventFilter}
                      onChange={(e) => setEventFilter(e.target.value)}
                      className="rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-2.5 py-1.5 text-xs text-[#F3F6FC]"
                    >
                      <option value="">All Events</option>
                      <option value="security_change">Security Changes</option>
                      <option value="status_change">HTTP Status Changes</option>
                      <option value="latency_shift">Latency Shifts</option>
                      <option value="domain_change">External Domains</option>
                      <option value="resource_change">Payload / Resources</option>
                      <option value="feedback">User Feedback</option>
                      <option value="scan">Deep Scans</option>
                    </select>
                  </div>

                  <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                    {events.length === 0 && <div className="py-8 text-center text-xs text-[#91A0B7]">No events recorded for this filter yet.</div>}
                    {events.map((ev) => (
                      <div key={ev.id} className="rounded-lg border border-[#91A0B7]/12 bg-[#0D1422] p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <GitCommitHorizontal className="h-3.5 w-3.5 text-[#8B7CFF]" />
                            <span className="font-semibold text-[#F3F6FC]">{ev.title}</span>
                            <StatusBadge value={ev.severity} />
                            <span className="rounded bg-[#182438] px-1.5 py-0.5 font-mono text-[9px] text-[#35C6F4]">{ev.event_type}</span>
                          </div>
                          <span className="font-mono text-[10px] text-[#91A0B7] flex items-center gap-1">
                            <Clock className="h-2.5 w-2.5" /> {formatRelativeTime(ev.timestamp)}
                          </span>
                        </div>
                        {ev.detail && <div className="mt-1 text-[11px] text-[#91A0B7]">{ev.detail}</div>}
                        {(ev.before_value || ev.after_value) && (
                          <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px]">
                            <span className="rounded bg-[#F06472]/12 px-1.5 py-0.5 text-[#F06472]">{ev.before_value ?? '—'}</span>
                            <span className="text-[#91A0B7]">→</span>
                            <span className="rounded bg-[#20C997]/12 px-1.5 py-0.5 text-[#20C997]">{ev.after_value ?? '—'}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab 3: Cookies, CORS, Mixed Content & SRI */}
              {activeTab === 'surface' && (
                <div className="space-y-4">
                  <div className="panel p-5">
                    <div className="flex items-center gap-2 mb-3">
                      <Cookie className="h-4 w-4 text-[#F5B942]" />
                      <h3 className="text-sm font-semibold text-[#F3F6FC]">Cookie Security Flags ({sentinel?.cookies?.length || 0})</h3>
                    </div>
                    {(sentinel?.cookies || []).length === 0 ? (
                      <div className="text-xs text-[#20C997]">No Set-Cookie headers emitted by the landing response.</div>
                    ) : (
                      <div className="space-y-2">
                        {sentinel.cookies.map((c: any, idx: number) => (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D1422] p-3 font-mono text-xs">
                            <span className="text-[#F3F6FC] font-semibold">{c.name}</span>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className={c.secure ? 'text-[#20C997]' : 'text-[#F06472]'}>Secure:{String(c.secure)}</span>
                              <span className={c.httponly ? 'text-[#20C997]' : 'text-[#F06472]'}>HttpOnly:{String(c.httponly)}</span>
                              <span className={c.samesite !== 'missing' ? 'text-[#20C997]' : 'text-[#F5B942]'}>SameSite:{c.samesite}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="panel p-5">
                      <h3 className="text-sm font-semibold text-[#F3F6FC] mb-2">CORS Posture</h3>
                      <div className="space-y-1.5 font-mono text-xs text-[#91A0B7]">
                        <div>Allow-Origin: <span className="text-[#F3F6FC]">{sentinel?.cors?.allow_origin || 'Not set (same-origin)'}</span></div>
                        <div>Allow-Credentials: <span className="text-[#F3F6FC]">{sentinel?.cors?.allow_credentials || 'false'}</span></div>
                        <div>Status: <StatusBadge value={sentinel?.cors?.status || 'ok'} /></div>
                      </div>
                    </div>

                    <div className="panel p-5">
                      <h3 className="text-sm font-semibold text-[#F3F6FC] mb-2">Subresource &amp; Form Hygiene</h3>
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#91A0B7]">Mixed-content HTTP assets</span>
                          <span className={`font-mono font-semibold ${(sentinel?.mixed_content?.length || 0) > 0 ? 'text-[#F06472]' : 'text-[#20C997]'}`}>
                            {sentinel?.mixed_content?.length || 0}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#91A0B7]">External scripts missing SRI</span>
                          <span className={`font-mono font-semibold ${(sentinel?.missing_sri?.length || 0) > 0 ? 'text-[#F5B942]' : 'text-[#20C997]'}`}>
                            {sentinel?.missing_sri?.length || 0}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#91A0B7]">Insecure HTTP form actions</span>
                          <span className={`font-mono font-semibold ${(sentinel?.insecure_forms?.length || 0) > 0 ? 'text-[#F06472]' : 'text-[#20C997]'}`}>
                            {sentinel?.insecure_forms?.length || 0}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#91A0B7]">Inline JS event handlers</span>
                          <span className="font-mono font-semibold text-[#35C6F4]">{sentinel?.inline_event_handlers || 0}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 4: Feedback History */}
              {activeTab === 'feedback' && (
                <div className="panel p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#F3F6FC]">Consolidated Engineer Feedback &amp; Triage Log</h3>
                  {feedbackList.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#91A0B7]">No feedback submitted yet. Expand any finding to submit your feedback and choose a fix.</div>
                  ) : (
                    feedbackList.map((f) => (
                      <div key={f.id} className="rounded-xl border border-[#91A0B7]/12 bg-[#0D1422] p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#F3F6FC]">{f.finding_title}</span>
                          <div className="flex items-center gap-2">
                            <StatusBadge value={f.triage_status} />
                            <span className="font-mono text-[10px] text-[#91A0B7]">{formatRelativeTime(f.created_at)}</span>
                          </div>
                        </div>
                        {f.chosen_solution && <div className="mt-1 text-[11px] text-[#20C997]">Selected solution: {f.chosen_solution}</div>}
                        {f.comment && <p className="mt-1 text-[#F3F6FC]/90">{f.comment}</p>}
                        <div className="mt-1 font-mono text-[10px] text-[#91A0B7]">By {f.author_email} · Rating: {f.rating}</div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Tab 5: Live Trends */}
              {activeTab === 'trends' && (
                <div className="panel p-5">
                  <h3 className="text-sm font-semibold text-[#F3F6FC] mb-1">Continuous Live Latency Trend (ms)</h3>
                  <p className="text-xs text-[#91A0B7] mb-3">Real HTTP probe samples recorded over time for {dossier.site.host}</p>
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={samples}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(145,160,183,0.08)" />
                        <XAxis dataKey="time" stroke="#91A0B7" fontSize={10} />
                        <YAxis stroke="#91A0B7" fontSize={10} />
                        <Tooltip contentStyle={{ backgroundColor: '#182438', border: '1px solid rgba(145,160,183,0.2)', borderRadius: 8, fontSize: 12 }} />
                        <Area type="monotone" dataKey="latency_ms" name="Latency (ms)" stroke="#8B7CFF" fill="#8B7CFF" fillOpacity={0.2} strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
