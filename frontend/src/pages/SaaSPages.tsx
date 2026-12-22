import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, Globe, KeyRound, Plug, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest, getToken } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const MyWebsitesPage: React.FC = () => {
  const { pushToast } = useApp();
  const [websites, setWebsites] = useState<any[]>([]);
  const [tokenInfo, setTokenInfo] = useState<any>(null);

  const load = useCallback(async () => {
    const res = await apiRequest('/websites/dashboard');
    setWebsites(res.websites || []);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const handleGenerateToken = async (siteId: number) => {
    try {
      const res = await apiRequest(`/websites/${siteId}/verification-token`, { method: 'POST' });
      setTokenInfo(res);
      pushToast('DNS verification TXT record generated', 'success');
    } catch (err: any) {
      pushToast('Failed to generate token', 'error', err.message);
    }
  };

  const handleDelete = async (siteId: number) => {
    try {
      await apiRequest(`/url-analyzer/sites/${siteId}`, { method: 'DELETE' });
      pushToast('Website removed', 'info');
      load();
    } catch (err: any) {
      pushToast('Delete failed', 'error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="My Websites"
        description="Manage connected websites, verify domain ownership, and launch deep RESOLVE™ assessments."
        actions={<Link to="/app/resolve" className="btn-primary px-4 py-2 text-xs">Add &amp; Analyze Website</Link>}
      />

      {tokenInfo && (
        <div className="panel border-[#1759B6] bg-[#EAF2FC] p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#102746] inline-flex items-center gap-1.5"><KeyRound className="h-4 w-4 text-[#1759B6]" /> DNS Ownership Verification for {tokenInfo.domain}</span>
            <button onClick={() => setTokenInfo(null)} className="text-[#1759B6] hover:underline">Dismiss</button>
          </div>
          <p className="text-[#15243A]">{tokenInfo.note}</p>
          <div className="rounded-lg bg-white border border-[#BFDBFE] p-3 font-mono text-[11px] space-y-1">
            <div><strong>Record Type:</strong> TXT</div>
            <div><strong>Name:</strong> {tokenInfo.txt_record_name}</div>
            <div><strong>Value:</strong> {tokenInfo.txt_record_value}</div>
          </div>
        </div>
      )}

      {websites.length === 0 ? (
        <EmptyState title="No websites connected" description="Use Analyze & RESOLVE™ to scan and connect your first website." icon={<Globe className="h-6 w-6" />} />
      ) : (
        <div className="panel overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FB] text-[11px] font-medium text-[#66758A]">
              <tr>
                <th className="px-5 py-3">Website</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Ownership</th>
                <th className="px-3 py-3 text-right">Health</th>
                <th className="px-3 py-3 text-right">Latency</th>
                <th className="px-3 py-3 text-center">Grade</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {websites.map((w) => (
                <tr key={w.id} className="hover:bg-[#F6F8FB]">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#102746]">{w.host}</div>
                    <div className="font-mono text-[11px] text-[#66758A] truncate max-w-xs">{w.url}</div>
                  </td>
                  <td className="px-3 py-3.5"><StatusBadge value={w.status} /></td>
                  <td className="px-3 py-3.5"><StatusBadge value={w.domain_verified ? 'verified' : w.verification_status} /></td>
                  <td className="px-3 py-3.5 text-right font-mono">{w.health_score}/100</td>
                  <td className="px-3 py-3.5 text-right font-mono">{w.latest_latency_ms ?? 0}ms</td>
                  <td className="px-3 py-3.5 text-center font-mono font-semibold text-[#1759B6]">{w.security_grade}</td>
                  <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                    <button onClick={() => handleGenerateToken(w.id)} className="btn-secondary px-2.5 py-1 text-[11px]">Verify DNS</button>
                    <Link to={`/app/resolve?url=${encodeURIComponent(w.url)}`} className="btn-primary px-2.5 py-1 text-[11px] inline-block">Analyze</Link>
                    <button onClick={() => handleDelete(w.id)} className="p-1 text-[#66758A] hover:text-[#D84B53]" title="Remove"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const ReportsPage: React.FC = () => {
  const { pushToast } = useApp();
  const [assessments, setAssessments] = useState<any[]>([]);

  useEffect(() => {
    apiRequest('/resolve/assessments').then((r) => setAssessments(r.assessments || [])).catch(() => {});
  }, []);

  const download = async (id: number, host: string, fmt: 'html' | 'md' | 'json') => {
    const token = getToken();
    const res = await fetch(`/api/resolve/assessments/${id}/report?format=${fmt}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return pushToast('Export failed', 'error');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cascadeiq_${host}.${fmt}`;
    if (fmt === 'html') {
      window.open(a.href, '_blank');
    } else {
      a.click();
    }
    pushToast(`Report ready (${fmt.toUpperCase()})`, 'success');
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Reports" description="Export executive website intelligence reports as printable PDF (HTML), Markdown, or JSON." />
      {assessments.length === 0 ? (
        <EmptyState title="No reports generated yet" description="Run a website assessment in Analyze & RESOLVE™ to generate downloadable reports." />
      ) : (
        <div className="panel divide-y divide-[#E2E8F0]">
          {assessments.map((a) => (
            <div key={a.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold text-[#102746]">{a.host}</span>
                  <StatusBadge value={a.overall_status} />
                </div>
                <div className="mt-1 text-xs text-[#66758A]">Health {a.health_score} · Security {a.security_score} · Perf {a.performance_score} · {formatRelativeTime(a.created_at)}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => download(a.id, a.host, 'html')} className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"><Download className="h-3.5 w-3.5" /> Print / PDF</button>
                <button onClick={() => download(a.id, a.host, 'md')} className="btn-secondary px-3 py-1.5 text-xs">Markdown</button>
                <button onClick={() => download(a.id, a.host, 'json')} className="btn-secondary px-3 py-1.5 text-xs">JSON</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const IntegrationsPage: React.FC = () => {
  const { pushToast } = useApp();
  const [items, setItems] = useState<any[]>([]);

  const load = () => apiRequest('/integrations').then((r) => setItems(r.integrations || [])).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const toggle = async (it: any) => {
    await apiRequest(`/integrations/${it.provider}`, { method: 'PATCH', body: JSON.stringify({ is_enabled: !it.is_enabled }) });
    pushToast(`${it.name} ${!it.is_enabled ? 'enabled (pending credentials)' : 'disabled'}`, 'info');
    load();
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Integrations" description="Connect authorized repositories, OpenTelemetry, Lighthouse/PageSpeed, Prometheus, and Slack." />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {items.map((it) => (
          <div key={it.provider} className="panel p-6 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Plug className="h-4 w-4 text-[#1759B6]" />
                  <h3 className="text-sm font-semibold text-[#102746]">{it.name}</h3>
                </div>
                <StatusBadge value={it.status} />
              </div>
              <div className="mt-1 text-xs font-medium text-[#1759B6]">{it.category}</div>
              <p className="mt-2 text-xs text-[#66758A]">{it.config?.note}</p>
            </div>
            <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3">
              <span className="text-[11px] font-mono text-[#66758A]">{it.config?.endpoint || it.config?.scope || 'Credentials via env'}</span>
              <button onClick={() => toggle(it)} className={it.is_enabled ? 'btn-secondary px-3 py-1.5 text-xs' : 'btn-primary px-3 py-1.5 text-xs'}>
                {it.is_enabled ? 'Disable' : 'Enable'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const NotificationsPage: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const load = () => apiRequest('/notifications').then((r) => setItems(r.notifications || [])).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const readAll = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Notifications" description="System, security, and verification alerts." actions={<button onClick={readAll} className="btn-secondary px-3.5 py-2 text-xs">Mark all read</button>} />
      {items.length === 0 ? (
        <EmptyState title="You're all caught up" description="No notifications at this time." icon={<CheckCircle2 className="h-6 w-6" />} />
      ) : (
        <div className="panel divide-y divide-[#E2E8F0]">
          {items.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.is_read ? 'opacity-70' : 'bg-[#EAF2FC]/40'}`}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#102746]">{n.title}</span>
                  <StatusBadge value={n.severity} />
                </div>
                <p className="mt-1 text-xs text-[#66758A]">{n.message}</p>
              </div>
              <span className="font-mono text-[11px] text-[#66758A] shrink-0">{formatRelativeTime(n.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AccountSettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { pushToast } = useApp();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [title, setTitle] = useState(user?.title || '');
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/auth/profile', { method: 'PATCH', body: JSON.stringify({ full_name: fullName, title }) });
      pushToast('Profile updated', 'success');
    } catch (err: any) {
      pushToast('Update failed', 'error', err.message);
    }
  };

  const changePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify({ current_password: curPwd, new_password: newPwd }) });
      setCurPwd('');
      setNewPwd('');
      pushToast('Password changed successfully', 'success');
    } catch (err: any) {
      pushToast('Change failed', 'error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Profile & Account Settings" description="Manage your profile identity, password security, and role access." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={saveProfile} className="panel p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#102746] inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#1759B6]" /> Profile Details</h2>
          <div><label className="mb-1 block text-xs text-[#66758A]">Email</label><input disabled value={user?.email || ''} className="w-full rounded-lg border border-[#E2E8F0] bg-[#F6F8FB] px-3 py-2 text-sm text-[#66758A]" /></div>
          <div><label className="mb-1 block text-xs text-[#66758A]">Full Name</label><input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm" /></div>
          <div><label className="mb-1 block text-xs text-[#66758A]">Role Title</label><input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm" /></div>
          <button type="submit" className="btn-primary px-4 py-2 text-xs">Save Profile</button>
        </form>

        <form onSubmit={changePwd} className="panel p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#102746]">Change Password</h2>
          <div><label className="mb-1 block text-xs text-[#66758A]">Current Password</label><input required type="password" value={curPwd} onChange={(e) => setCurPwd(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm" /></div>
          <div><label className="mb-1 block text-xs text-[#66758A]">New Password (min 8 chars)</label><input required type="password" minLength={8} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm" /></div>
          <button type="submit" className="btn-primary px-4 py-2 text-xs">Update Password</button>
        </form>
      </div>
    </div>
  );
};
