import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Sparkles, Upload } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { DatasetItem } from '../types';
import { LoadingSkeleton, SectionHeader, StatusBadge, formatRelativeTime } from '../components/ui';

export const DatasetsPage: React.FC = () => {
  const { environment, pushToast } = useApp();
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDatasets = useCallback(async () => {
    try {
      const res = await apiRequest('/datasets');
      const list: DatasetItem[] = res.datasets || [];
      setDatasets(list);
      if (list.length && selectedId === null) {
        setSelectedId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  useEffect(() => {
    if (!selectedId) return;
    apiRequest(`/datasets/${selectedId}/preview?limit=15`)
      .then(setPreview)
      .catch(() => {});
  }, [selectedId]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const created = await apiRequest<DatasetItem>('/datasets/upload', {
        method: 'POST',
        body: form,
      });
      pushToast(`Uploaded ${created.filename}`, 'success', `${created.row_count} rows · ${created.column_count} columns validated`);
      setSelectedId(created.id);
      loadDatasets();
    } catch (err: any) {
      pushToast('Upload rejected', 'error', err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const created = await apiRequest<DatasetItem>('/datasets/generate-synthetic', {
        method: 'POST',
        body: JSON.stringify({
          name: `Synthetic AIOps (${environment})`,
          n_steps: 280,
          environment,
          seed: Math.floor(Math.random() * 9000) + 100,
        }),
      });
      pushToast('Synthetic dataset generated', 'success', `${created.row_count} simulated observations ready for training.`);
      setSelectedId(created.id);
      loadDatasets();
    } catch (err: any) {
      pushToast('Generation failed', 'error', err.message);
    } finally {
      setGenerating(false);
    }
  };

  if (loading && datasets.length === 0) return <LoadingSkeleton rows={3} />;
  const activeDs = preview?.dataset as DatasetItem | undefined;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Dataset Management"
        description="Upload CSV telemetry logs, inspect missing values & summary statistics, or generate labeled synthetic AIOps benchmarks."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".csv" onChange={handleUpload} className="hidden" />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1759B6]/35 bg-[#1759B6]/12 px-3.5 py-2 text-xs font-medium text-[#1759B6] hover:bg-[#1759B6]/20 disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" /> {uploading ? 'Validating CSV...' : 'Upload CSV'}
            </button>
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1759B6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#a195ff] disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" /> {generating ? 'Generating...' : 'Generate Synthetic Data'}
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="panel overflow-hidden lg:col-span-4">
          <div className="border-b border-[#66758A]/10 px-4 py-3 flex items-center gap-2 text-sm font-semibold text-[#102746]">
            <Database className="h-4 w-4 text-[#1759B6]" /> Registered Datasets
          </div>
          <div className="divide-y divide-[#66758A]/10 max-h-[520px] overflow-y-auto">
            {datasets.map((d) => (
              <button
                key={d.id}
                onClick={() => setSelectedId(d.id)}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  selectedId === d.id ? 'bg-[#EAF2FC]' : 'hover:bg-[#EAF2FC]/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#102746] truncate">{d.name}</span>
                  <StatusBadge value={d.source_type === 'simulated' ? 'simulated' : 'active'} />
                </div>
                <div className="mt-1 font-mono text-[10px] text-[#66758A] truncate">{d.filename}</div>
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#66758A]">
                  <span>{d.row_count.toLocaleString()} rows × {d.column_count} cols</span>
                  <span>{formatRelativeTime(d.created_at)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-8">
          {activeDs && (
            <>
              <div className="panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#102746]">{activeDs.name}</h2>
                    <p className="font-mono text-[11px] text-[#66758A]">
                      {activeDs.filename} · {activeDs.version} · {activeDs.row_count.toLocaleString()} rows
                    </p>
                  </div>
                  <StatusBadge value={activeDs.source_type === 'simulated' ? 'simulated' : 'active'} />
                </div>

                {/* Missing value analysis */}
                <div className="mt-3">
                  <h3 className="text-xs font-semibold text-[#102746] mb-2">Missing-Value Audit</h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {Object.entries(activeDs.missing_values || {})
                      .slice(0, 8)
                      .map(([col, info]) => (
                        <div key={col} className="rounded-lg bg-[#F6F8FB] p-2.5 text-[10px]">
                          <div className="font-mono text-[#66758A] truncate">{col}</div>
                          <div className="mt-1 font-mono text-xs font-semibold" style={{ color: info.count > 0 ? '#D99124' : '#17865B' }}>
                            {info.count} ({info.pct}%)
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Preprocessing History */}
                {activeDs.preprocessing_history?.length > 0 && (
                  <div className="mt-4 border-t border-[#66758A]/10 pt-3">
                    <h3 className="text-xs font-semibold text-[#102746] mb-2">Preprocessing &amp; Lineage History</h3>
                    <div className="space-y-1.5">
                      {activeDs.preprocessing_history.map((h, i) => (
                        <div key={i} className="text-[11px] text-[#66758A]">
                          <span className="font-medium text-[#1759B6]">{h.step}:</span> {h.details}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Statistics table */}
              {Object.keys(activeDs.stats || {}).length > 0 && (
                <div className="panel overflow-hidden">
                  <div className="border-b border-[#66758A]/10 px-5 py-3 text-xs font-semibold text-[#102746]">
                    Numeric Summary Statistics
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-[11px]">
                      <thead className="bg-[#F6F8FB] text-[10px] uppercase text-[#66758A]">
                        <tr>
                          <th className="px-4 py-2">Column</th>
                          <th className="px-3 py-2 text-right">Mean</th>
                          <th className="px-3 py-2 text-right">Std</th>
                          <th className="px-3 py-2 text-right">Min</th>
                          <th className="px-3 py-2 text-right">P95</th>
                          <th className="px-3 py-2 text-right">Max</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#66758A]/10">
                        {Object.entries(activeDs.stats).map(([col, s]) => (
                          <tr key={col}>
                            <td className="px-4 py-2 text-[#1759B6]">{col}</td>
                            <td className="px-3 py-2 text-right text-[#102746]">{s.mean}</td>
                            <td className="px-3 py-2 text-right text-[#66758A]">{s.std}</td>
                            <td className="px-3 py-2 text-right text-[#66758A]">{s.min}</td>
                            <td className="px-3 py-2 text-right text-[#D99124]">{s.p95}</td>
                            <td className="px-3 py-2 text-right text-[#102746]">{s.max}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Preview Rows */}
              {preview?.rows?.length > 0 && (
                <div className="panel overflow-hidden">
                  <div className="border-b border-[#66758A]/10 px-5 py-3 text-xs font-semibold text-[#102746]">
                    Data Preview (first {preview.rows.length} rows)
                  </div>
                  <div className="overflow-x-auto max-h-64">
                    <table className="w-full text-left font-mono text-[10px]">
                      <thead className="bg-[#F6F8FB] text-[#66758A]">
                        <tr>
                          {(preview.columns || []).slice(0, 8).map((c: string) => (
                            <th key={c} className="px-3 py-2 whitespace-nowrap">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#66758A]/8">
                        {preview.rows.map((row: any, rIdx: number) => (
                          <tr key={rIdx}>
                            {(preview.columns || []).slice(0, 8).map((c: string) => (
                              <td key={c} className="px-3 py-1.5 whitespace-nowrap text-[#102746]/85">
                                {row[c] === null ? <span className="text-[#D99124]">NaN</span> : String(row[c]).slice(0, 19)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
