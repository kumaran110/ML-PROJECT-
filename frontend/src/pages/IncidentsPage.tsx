import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, X, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { IncidentItem } from '../types';
import { EmptyState, LoadingSkeleton, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const IncidentsPage: React.FC = () => {
  const { environment, pushToast } = useApp();
  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState<IncidentItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSeverity, setNewSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('high');
  const [newService, setNewService] = useState('order-service');
  const [resolutionDraft, setResolutionDraft] = useState('');

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (severityFilter) qs.set('severity', severityFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiRequest(`/incidents?${qs.toString()}`);
      setIncidents(res.incidents || []);
    } finally {
      setLoading(false);
    }
  }, [search, severityFilter, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiRequest(`/services?environment=${environment}`)
      .then((res) => setServices(res.services || []))
      .catch(() => {});
  }, [environment]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest<IncidentItem>('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          description: newDesc,
          severity: newSeverity,
          environment,
          affected_service_slug: newService,
        }),
      });
      pushToast(`Created ${created.incident_code}`, 'success', `Auto-ranked root cause: ${created.probable_root_cause}`);
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      load();
    } catch (err: any) {
      pushToast('Failed to create incident', 'error', err.message);
    }
  };

  const handleUpdate = async (id: number, patch: any) => {
    try {
      const updated = await apiRequest<IncidentItem>(`/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSelected(updated);
      pushToast(`Updated ${updated.incident_code}`, 'success');
      load();
    } catch (err: any) {
      pushToast('Update failed', 'error', err.message);
    }
  };

  if (loading && incidents.length === 0) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Incident Management"
        description="Track, triage, investigate, and resolve active and historical service incidents with automated root-cause scoring."
        actions={
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#35C6F4] px-3.5 py-2 text-xs font-semibold text-[#080D18] hover:bg-[#5AD2F7]"
          >
            <Plus className="h-3.5 w-3.5" /> New Incident
          </button>
        }
      />

      {/* Filter Toolbar */}
      <div className="panel flex flex-wrap items-center gap-3 p-3.5">
        <div className="flex flex-1 min-w-[200px] items-center gap-2 rounded-lg border border-[#91A0B7]/15 bg-[#0D1422] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-[#91A0B7]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, title, or root cause..."
            className="flex-1 bg-transparent text-xs text-[#F3F6FC] placeholder:text-[#91A0B7]/60 focus:outline-none"
          />
        </div>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="rounded-lg border border-[#91A0B7]/18 bg-[#0D1422] px-2.5 py-1.5 text-xs text-[#F3F6FC]"
        >
          <option value="">All Severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-[#91A0B7]/18 bg-[#0D1422] px-2.5 py-1.5 text-xs text-[#F3F6FC]"
        >
          <option value="">All Statuses</option>
          <option value="investigating">Investigating</option>
          <option value="mitigating">Mitigating</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      {/* Table */}
      {incidents.length === 0 ? (
        <EmptyState
          title="No incidents found"
          description="Try relaxing your filters or create a new incident."
          icon={<ShieldAlert className="h-7 w-7" />}
        />
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1422] text-[10px] uppercase tracking-wider text-[#91A0B7]">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-3 py-3">Incident Title</th>
                  <th className="px-3 py-3">Severity</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Affected Service</th>
                  <th className="px-3 py-3">Probable Root Cause</th>
                  <th className="px-3 py-3 text-right">Detected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#91A0B7]/10">
                {incidents.map((inc) => (
                  <tr
                    key={inc.id}
                    onClick={() => {
                      setSelected(inc);
                      setResolutionDraft(inc.resolution_notes || '');
                    }}
                    className="cursor-pointer transition-colors hover:bg-[#182438]/60"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-[#35C6F4]">{inc.incident_code}</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#F3F6FC] max-w-md truncate">{inc.title}</div>
                      <div className="text-[10px] text-[#91A0B7] capitalize">{inc.environment} · Assigned: {inc.assigned_to}</div>
                    </td>
                    <td className="px-3 py-3"><StatusBadge value={inc.severity} /></td>
                    <td className="px-3 py-3"><StatusBadge value={inc.status} /></td>
                    <td className="px-3 py-3 text-[#F3F6FC]">{inc.affected_service_name}</td>
                    <td className="px-3 py-3">
                      <span className="text-[#F3F6FC]">{inc.probable_root_cause}</span>
                      <span className="ml-1.5 font-mono text-[10px] text-[#8B7CFF]">({Math.round(inc.confidence_score * 100)}%)</span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-[#91A0B7]">{formatRelativeTime(inc.detected_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Incident Detail Slide-Over */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={() => setSelected(null)}>
          <div className="h-full w-full max-w-lg overflow-y-auto border-l border-[#91A0B7]/20 bg-[#0D1422] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-xs font-semibold text-[#35C6F4]">{selected.incident_code}</span>
                <h2 className="mt-1 text-lg font-semibold text-[#F3F6FC]">{selected.title}</h2>
              </div>
              <button onClick={() => setSelected(null)} className="text-[#91A0B7] hover:text-[#F3F6FC]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge value={selected.severity} />
              <StatusBadge value={selected.status} />
              <StatusBadge value={selected.environment} />
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[#91A0B7]">{selected.description}</p>

            <div className="mt-5 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-[#121C2D] p-3 border border-[#91A0B7]/12">
                <div className="text-[10px] text-[#91A0B7]">Affected Service</div>
                <div className="mt-1 font-medium text-[#F3F6FC]">{selected.affected_service_name}</div>
              </div>
              <div className="rounded-lg bg-[#121C2D] p-3 border border-[#91A0B7]/12">
                <div className="text-[10px] text-[#91A0B7]">Probable Root Cause</div>
                <div className="mt-1 font-medium text-[#35C6F4]">
                  {selected.probable_root_cause} ({Math.round(selected.confidence_score * 100)}%)
                </div>
              </div>
            </div>

            {/* Status actions */}
            <div className="mt-5">
              <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Update Status</label>
              <div className="flex flex-wrap gap-2">
                {['investigating', 'mitigating', 'resolved', 'closed'].map((st) => (
                  <button
                    key={st}
                    onClick={() => handleUpdate(selected.id, { status: st })}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize ${
                      selected.status === st
                        ? 'border-[#35C6F4] bg-[#35C6F4]/15 text-[#35C6F4]'
                        : 'border-[#91A0B7]/18 bg-[#121C2D] text-[#91A0B7] hover:text-[#F3F6FC]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution Notes */}
            <div className="mt-5">
              <label className="mb-1.5 block text-xs font-medium text-[#91A0B7]">Resolution Notes</label>
              <textarea
                rows={3}
                value={resolutionDraft}
                onChange={(e) => setResolutionDraft(e.target.value)}
                placeholder="Document remediation actions, rollback steps, or post-mortem notes..."
                className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#121C2D] p-2.5 text-xs text-[#F3F6FC] focus:border-[#35C6F4] focus:outline-none"
              />
              <button
                onClick={() => handleUpdate(selected.id, { resolution_notes: resolutionDraft, note: 'Updated resolution notes.' })}
                className="mt-2 rounded-lg bg-[#35C6F4] px-3 py-1.5 text-xs font-semibold text-[#080D18] hover:bg-[#5AD2F7]"
              >
                Save Notes
              </button>
            </div>

            {/* Investigation History */}
            <div className="mt-6 border-t border-[#91A0B7]/12 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#91A0B7] mb-3">Investigation History</h3>
              <div className="space-y-2.5">
                {(selected.history || []).map((h, i) => (
                  <div key={i} className="rounded-lg bg-[#121C2D] border border-[#91A0B7]/10 p-3 text-xs">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-[#8B7CFF]">{h.actor}</span>
                      <span className="font-mono text-[#91A0B7]">{formatRelativeTime(h.at)}</span>
                    </div>
                    <div className="mt-1 text-[#F3F6FC]/90">{h.event}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={() => setCreateOpen(false)}>
          <div className="panel w-full max-w-md p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[#F3F6FC]">Create New Incident</h2>
              <button onClick={() => setCreateOpen(false)} className="text-[#91A0B7] hover:text-[#F3F6FC]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs text-[#91A0B7]">Incident Title</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Checkout p95 latency breach..."
                  className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs text-[#F3F6FC]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#91A0B7]">Severity</label>
                  <select
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value as any)}
                    className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs text-[#F3F6FC]"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#91A0B7]">Affected Service</label>
                  <select
                    value={newService}
                    onChange={(e) => setNewService(e.target.value)}
                    className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] px-3 py-2 text-xs text-[#F3F6FC]"
                  >
                    {services.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#91A0B7]">Description</label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Observed symptoms, affected endpoints, or alert context..."
                  className="w-full rounded-lg border border-[#91A0B7]/20 bg-[#0D1422] p-2.5 text-xs text-[#F3F6FC]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-[#91A0B7]/20 px-3 py-1.5 text-xs text-[#91A0B7]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#35C6F4] px-4 py-1.5 text-xs font-semibold text-[#080D18]"
                >
                  Create &amp; Auto-Rank RCA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
