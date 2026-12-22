import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Crosshair, GitFork, AlertTriangle, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../contexts/AppContext';
import { LoadingSkeleton, SectionHeader, StatusBadge } from '../components/ui';

const ServiceNode: React.FC<{ data: any; selected: boolean }> = ({ data, selected }) => {
  const healthColor =
    data.health === 'critical' ? '#F06472' : data.health === 'degraded' ? '#F5B942' : '#20C997';
  const borderColor = selected
    ? '#35C6F4'
    : data.health === 'critical'
    ? 'rgba(240, 100, 114, 0.65)'
    : data.health === 'degraded'
    ? 'rgba(245, 185, 66, 0.55)'
    : 'rgba(145, 160, 183, 0.22)';

  return (
    <div
      className="min-w-[186px] rounded-xl bg-[#121C2D] px-3.5 py-2.5 shadow-xl transition-all"
      style={{ border: `1.5px solid ${borderColor}` }}
    >
      <Handle type="target" position={Position.Top} className="!bg-[#35C6F4] !w-2 !h-2 !border-0" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: healthColor }} />
          <span className="text-xs font-semibold text-[#F3F6FC] truncate">{data.name}</span>
        </div>
        <span className="rounded bg-[#0D1422] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#91A0B7]">
          {data.category}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-[#91A0B7]/10 pt-2 font-mono text-[10px]">
        <div>
          <div className="text-[#91A0B7]/70">LAT</div>
          <div className="text-[#F3F6FC]">{data.latency_ms}ms</div>
        </div>
        <div>
          <div className="text-[#91A0B7]/70">ERR</div>
          <div style={{ color: data.error_rate_pct > 2 ? '#F06472' : '#F3F6FC' }}>{data.error_rate_pct}%</div>
        </div>
        <div>
          <div className="text-[#91A0B7]/70">RISK</div>
          <div style={{ color: healthColor }}>{Math.round((data.failure_probability || 0) * 100)}%</div>
        </div>
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-[#8B7CFF] !w-2 !h-2 !border-0" />
    </div>
  );
};

const nodeTypes = { serviceNode: ServiceNode };

export const DependencyMapPage: React.FC = () => {
  const { environment, setSelectedServiceForRCA } = useApp();
  const navigate = useNavigate();

  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [propagation, setPropagation] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const loadGraph = useCallback(async () => {
    try {
      const res = await apiRequest(`/dependencies?environment=${environment}`);
      const rfNodes: Node[] = (res.nodes || []).map((n: any) => ({
        id: n.id,
        type: 'serviceNode',
        position: n.position,
        data: n.data,
      }));
      const rfEdges: Edge[] = (res.edges || []).map((e: any) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        animated: Boolean(e.animated),
        label: e.protocol,
        labelStyle: { fill: '#91A0B7', fontSize: 9, fontFamily: 'JetBrains Mono' },
        labelBgStyle: { fill: '#080D18', fillOpacity: 0.85 },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: e.is_incident_path ? '#F06472' : '#35C6F4',
          width: 14,
          height: 14,
        },
        style: {
          stroke: e.is_incident_path ? '#F06472' : 'rgba(53, 198, 244, 0.35)',
          strokeWidth: e.is_incident_path ? 2.4 : 1.4,
        },
      }));
      setNodes(rfNodes);
      setEdges(rfEdges);
      const defaultOrigin = rfNodes.find((n) => n.id === 'postgres-primary') || rfNodes[0];
      if (defaultOrigin) {
        setSelectedNode(defaultOrigin.data);
      }
    } finally {
      setLoading(false);
    }
  }, [environment]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!selectedNode?.slug) return;
    apiRequest(`/dependencies/propagation/${selectedNode.slug}?environment=${environment}`)
      .then(setPropagation)
      .catch(() => {});
  }, [selectedNode?.slug, environment]);

  if (loading && nodes.length === 0) return <LoadingSkeleton rows={3} height="h-80" />;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Service Dependency Map"
        badge="Failure Propagation Intelligence"
        description="Interactive directed topology graph. Animated red edges indicate active correlated degradation along dependency paths."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Interactive React Flow Graph */}
        <div className="panel h-[600px] overflow-hidden lg:col-span-8 bg-[#080D18]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.16 }}
            onNodeClick={(_evt, node) => setSelectedNode(node.data)}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="rgba(145,160,183,0.08)" gap={24} />
            <Controls />
            <MiniMap
              nodeColor={(n: any) =>
                n.data?.health === 'critical' ? '#F06472' : n.data?.health === 'degraded' ? '#F5B942' : '#20C997'
              }
              maskColor="rgba(8, 13, 24, 0.72)"
            />
          </ReactFlow>
        </div>

        {/* Side Inspector & Failure Propagation Intelligence */}
        <div className="space-y-4 lg:col-span-4">
          {selectedNode && (
            <div className="panel p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <GitFork className="h-4 w-4 text-[#35C6F4]" />
                    <h2 className="text-sm font-semibold text-[#F3F6FC]">{selectedNode.name}</h2>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#91A0B7]">
                    {selectedNode.slug} · {selectedNode.version}
                  </div>
                </div>
                <StatusBadge value={selectedNode.health} />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg bg-[#0D1422] p-2.5">
                  <div className="text-[10px] text-[#91A0B7]">Response Latency</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F3F6FC]">{selectedNode.latency_ms}ms</div>
                </div>
                <div className="rounded-lg bg-[#0D1422] p-2.5">
                  <div className="text-[10px] text-[#91A0B7]">Error Rate</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F06472]">{selectedNode.error_rate_pct}%</div>
                </div>
                <div className="rounded-lg bg-[#0D1422] p-2.5">
                  <div className="text-[10px] text-[#91A0B7]">Traffic Volume</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#35C6F4]">{selectedNode.rps} rps</div>
                </div>
                <div className="rounded-lg bg-[#0D1422] p-2.5">
                  <div className="text-[10px] text-[#91A0B7]">Anomaly Score</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#8B7CFF]">{selectedNode.anomaly_score}</div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-[11px] text-[#91A0B7]">
                <span>Inbound callers: <strong className="text-[#F3F6FC]">{selectedNode.in_degree}</strong></span>
                <span>Dependencies: <strong className="text-[#F3F6FC]">{selectedNode.out_degree}</strong></span>
              </div>

              <button
                onClick={() => {
                  setSelectedServiceForRCA(selectedNode.slug);
                  navigate('/root-cause');
                }}
                className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#35C6F4]/12 border border-[#35C6F4]/30 py-2 text-xs font-medium text-[#35C6F4] hover:bg-[#35C6F4]/20"
              >
                <Crosshair className="h-3.5 w-3.5" /> Investigate Root Cause
              </button>
            </div>
          )}

          {/* Failure Propagation Intelligence Panel */}
          <div className="panel p-5 max-h-[340px] overflow-y-auto">
            <div className="flex items-center gap-2 mb-1">
              <AlertTriangle className="h-4 w-4 text-[#F5B942]" />
              <h3 className="text-sm font-semibold text-[#F3F6FC]">Failure Propagation Analysis</h3>
            </div>
            <p className="text-[11px] text-[#91A0B7] mb-3">
              Blast radius if <span className="text-[#F3F6FC] font-medium">{propagation?.origin_name || selectedNode?.name}</span> degrades ({propagation?.total_reachable_dependents || 0} reachable callers).
            </p>

            {propagation?.observed_impact?.length > 0 && (
              <div className="mb-3">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#F06472]">
                  Observed Anomalous Dependents
                </div>
                <div className="space-y-2">
                  {propagation.observed_impact.map((item: any) => (
                    <div key={item.service_slug} className="rounded-lg border border-[#F06472]/25 bg-[#F06472]/6 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#F3F6FC]">{item.service_name}</span>
                        <span className="font-mono text-[10px] text-[#F06472]">hop {item.hop_distance}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1 flex-wrap font-mono text-[9px] text-[#91A0B7]">
                        {item.propagation_path.map((p: string, idx: number) => (
                          <React.Fragment key={p}>
                            <span>{p}</span>
                            {idx < item.propagation_path.length - 1 && <ArrowRight className="h-2.5 w-2.5" />}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {propagation?.predicted_risk?.length > 0 && (
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8B7CFF]">
                  Predicted Downstream Risks
                </div>
                <div className="space-y-2">
                  {propagation.predicted_risk.slice(0, 4).map((item: any) => (
                    <div key={item.service_slug} className="rounded-lg border border-[#8B7CFF]/20 bg-[#8B7CFF]/6 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#F3F6FC]">{item.service_name}</span>
                        <span className="font-mono text-[10px] text-[#8B7CFF]">
                          {Math.round(item.estimated_downstream_risk * 100)}% est. risk
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#91A0B7]">
                        Coupling: {item.edge_coupling} · hop {item.hop_distance}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
