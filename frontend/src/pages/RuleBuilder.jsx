import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  addEdge,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import RuleNode from "../components/RuleNode";
import WorkflowExecutionPanel from "../components/WorkflowExecutionPanel";
import {
  saveWorkflow,
  updateWorkflow,
  compileWorkflow,
  startExecution,
  stopExecution,
  getExecutionById,
  getExecutionLogs,
  publishSensorEvent,
} from "../services/api";

const FIELD_DEFAULTS = {
  temperature: { label: "Temperature", unit: "°C", value: 75, sample: 82 },
  humidity: { label: "Humidity", unit: "%", value: 80, sample: 65 },
  pressure: { label: "Pressure", unit: "bar", value: 10, sample: 11.4 },
  vibration: { label: "Vibration", unit: "mm/s", value: 6, sample: 7.2 },
};

const SUPPORTED_ACTIONS = ["send_alert", "log_event", "update_result"];

function TriggerNode({ data = {} }) {
  return (
    <div style={{
      width: 215,
      padding: 14,
      background: "#ffffff",
      border: "2px solid #0891b2",
      borderRadius: 12,
      boxShadow: "0 4px 14px rgba(15, 23, 42, 0.08)",
      fontFamily: '"Segoe UI", Arial, sans-serif',
    }}>
      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#cffafe", color: "#0e7490" }}>
        TRIGGER
      </span>
      <h4 style={{ margin: "10px 0 6px", fontSize: 15, color: "#0f172a" }}>
        {data.label || "IoT Sensor Stream"}
      </h4>
      <div style={{ background: "#f8fafc", padding: 8, borderRadius: 8, fontSize: 12, color: "#475569" }}>
        Event: <strong>{data.event || "sensor_data"}</strong>
      </div>
      <Handle type="source" position={Position.Right} style={{ background: "#0891b2", width: 10, height: 10 }} />
    </div>
  );
}

function ActionNode({ data = {} }) {
  return (
    <div style={{
      width: 215,
      padding: 14,
      background: "#ffffff",
      border: "2px solid #dc2626",
      borderRadius: 12,
      boxShadow: "0 4px 14px rgba(15, 23, 42, 0.08)",
      fontFamily: '"Segoe UI", Arial, sans-serif',
    }}>
      <Handle type="target" position={Position.Left} style={{ background: "#dc2626", width: 10, height: 10 }} />
      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#fee2e2", color: "#b91c1c" }}>
        ACTION
      </span>
      <h4 style={{ margin: "10px 0 6px", fontSize: 15, color: "#0f172a" }}>
        {data.label || "Dispatch Alert"}
      </h4>
      <div style={{ background: "#fef2f2", padding: 8, borderRadius: 8, fontSize: 12, color: "#991b1b" }}>
        Action: <strong>{data.action || "send_alert"}</strong>
      </div>
    </div>
  );
}

const PRESETS = {
  turbine: {
    name: "Turbine Overheat Protection",
    nodes: [
      {
        id: "trigger-1",
        type: "trigger",
        position: { x: 40, y: 150 },
        data: { label: "Turbine Telemetry Stream", event: "sensor_data" },
      },
      {
        id: "condition-1",
        type: "condition",
        position: { x: 320, y: 140 },
        data: { label: "High Temperature Check", field: "temperature", operator: ">", value: 75 },
      },
      {
        id: "action-1",
        type: "action",
        position: { x: 640, y: 70 },
        data: { label: "Send Overheat Alert", action: "send_alert", params: { severity: "critical", message: "Turbine temperature exceeded 75°C" } },
      },
      {
        id: "action-2",
        type: "action",
        position: { x: 640, y: 230 },
        data: { label: "Log Normal Reading", action: "log_event", params: { level: "info", message: "Temperature within safe range" } },
      },
    ],
    edges: [
      { id: "e-t1-c1", source: "trigger-1", target: "condition-1" },
      { id: "e-c1-a1", source: "condition-1", sourceHandle: "true", target: "action-1" },
      { id: "e-c1-a2", source: "condition-1", sourceHandle: "false", target: "action-2" },
    ],
  },
  motor: {
    name: "Motor Vibration Guard",
    nodes: [
      {
        id: "trigger-m1",
        type: "trigger",
        position: { x: 40, y: 140 },
        data: { label: "Motor Telemetry Stream", event: "sensor_data" },
      },
      {
        id: "condition-m1",
        type: "condition",
        position: { x: 320, y: 130 },
        data: { label: "Vibration Spike Check", field: "vibration", operator: ">=", value: 6 },
      },
      {
        id: "action-m1",
        type: "action",
        position: { x: 640, y: 130 },
        data: { label: "Trigger Vibration Alert", action: "send_alert", params: { severity: "warning", message: "Motor vibration exceeded 6 mm/s" } },
      },
    ],
    edges: [
      { id: "em-t1-c1", source: "trigger-m1", target: "condition-m1" },
      { id: "em-c1-a1", source: "condition-m1", sourceHandle: "true", target: "action-m1" },
    ],
  },
};

function evaluateCondition(reading, operator, value) {
  switch (operator) {
    case ">": return reading > value;
    case ">=": return reading >= value;
    case "<": return reading < value;
    case "<=": return reading <= value;
    case "==": return reading === value;
    case "!=": return reading !== value;
    default: return false;
  }
}

function serializeWorkflowGraph(name, nodes, edges) {
  const cleanNodes = nodes.map((node) => {
    if (node.type === "trigger") {
      return {
        id: node.id,
        type: "trigger",
        data: {
          event: node.data.event || "sensor_data",
          label: node.data.label || "Sensor Trigger",
        },
      };
    }
    if (node.type === "condition") {
      return {
        id: node.id,
        type: "condition",
        data: {
          field: String(node.data.field || "temperature").toLowerCase(),
          operator: node.data.operator || ">",
          value: Number(node.data.value ?? 0),
          label: node.data.label || "Condition",
        },
      };
    }
    return {
      id: node.id,
      type: "action",
      data: {
        action: node.data.action || "send_alert",
        params: node.data.params || {},
        label: node.data.label || "Action",
      },
    };
  });

  const cleanEdges = edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}),
  }));

  return { name, nodes: cleanNodes, edges: cleanEdges };
}

export default function RuleBuilder() {
  const [workflowName, setWorkflowName] = useState(PRESETS.turbine.name);
  const [nodes, setNodes, onNodesChange] = useNodesState(PRESETS.turbine.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(PRESETS.turbine.edges);
  const [selectedNodeId, setSelectedNodeId] = useState("condition-1");
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const [simField, setSimField] = useState("temperature");
  const [simValue, setSimValue] = useState(82);
  const [simActive, setSimActive] = useState(true);

  const [savedWorkflowId, setSavedWorkflowId] = useState(null);
  const [isDirty, setIsDirty] = useState(true);
  const [executionId, setExecutionId] = useState(null);
  const [execStatus, setExecStatus] = useState("pending");
  const [execLogs, setExecLogs] = useState([]);
  const [busy, setBusy] = useState(false);

  const nodeTypes = useMemo(
    () => ({ trigger: TriggerNode, condition: RuleNode, action: ActionNode }),
    []
  );

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  const appendLog = useCallback((message, level = "info") => {
    const timestamp = new Date().toLocaleTimeString([], { hour12: false });
    setExecLogs((prev) => [{ timestamp, level, message }, ...prev].slice(0, 40));
  }, []);

  const syncExecutionFromBackend = useCallback(async (id) => {
    if (!id) return;
    try {
      const [execRes, logsRes] = await Promise.all([
        getExecutionById(id),
        getExecutionLogs(id),
      ]);
      const backendStatus = (execRes?.data?.status || execRes?.status || "").toLowerCase();
      if (backendStatus) {
        setExecStatus(backendStatus === "completed" ? "success" : backendStatus);
      }
      const backendLogs = Array.isArray(logsRes?.data) ? logsRes.data : [];
      if (backendLogs.length > 0) {
        setExecLogs(
          backendLogs
            .slice()
            .reverse()
            .map((entry) => ({
              timestamp: entry.at
                ? new Date(entry.at).toLocaleTimeString([], { hour12: false })
                : "BACKEND",
              level: entry.level || "info",
              message: entry.message || JSON.stringify(entry),
            }))
        );
      }
    } catch {
      // Preserve last known state if backend polling fails temporarily
    }
  }, []);

  useEffect(() => {
    if (!executionId || execStatus !== "running") return undefined;
    syncExecutionFromBackend(executionId);
    const timer = setInterval(() => syncExecutionFromBackend(executionId), 3000);
    return () => clearInterval(timer);
  }, [executionId, execStatus, syncExecutionFromBackend]);

  const conditionResults = useMemo(() => {
    const map = new Map();
    if (!simActive) return map;
    nodes.forEach((n) => {
      if (n.type === "condition" && n.data.field === simField) {
        map.set(n.id, evaluateCondition(Number(simValue), n.data.operator, Number(n.data.value)));
      }
    });
    return map;
  }, [nodes, simActive, simField, simValue]);

  const styledEdges = useMemo(
    () =>
      edges.map((edge) => {
        const branch = edge.sourceHandle === "false" ? "false" : "true";
        const condMatch = conditionResults.get(edge.source);
        const isActiveBranch =
          simActive &&
          condMatch !== undefined &&
          ((condMatch && branch === "true") || (!condMatch && branch === "false"));

        return {
          ...edge,
          animated: true,
          label: edge.sourceHandle ? edge.sourceHandle.toUpperCase() : undefined,
          style: isActiveBranch
            ? {
                stroke: branch === "true" ? "#15803d" : "#dc2626",
                strokeWidth: 3.2,
              }
            : { stroke: "#2563eb", strokeWidth: 2 },
        };
      }),
    [edges, simActive, conditionResults]
  );

  const onConnect = useCallback(
    (connection) => {
      setEdges((eds) => addEdge(connection, eds));
      setIsDirty(true);
    },
    [setEdges]
  );

  const loadPreset = (key) => {
    const preset = PRESETS[key];
    setWorkflowName(preset.name);
    setNodes(preset.nodes);
    setEdges(preset.edges);
    setSelectedNodeId(preset.nodes[1]?.id || preset.nodes[0]?.id || null);
    setSavedWorkflowId(null);
    setIsDirty(true);
  };

  const addNode = (type) => {
    const id = `${type}-${Date.now()}`;
    const offset = (nodes.length % 4) * 55;
    let data;
    if (type === "trigger") {
      data = { label: "New Sensor Trigger", event: "sensor_data" };
    } else if (type === "condition") {
      data = { label: "New Condition", field: "pressure", operator: ">", value: 10 };
    } else {
      data = { label: "New Action", action: "send_alert", params: { severity: "warning" } };
    }
    setNodes((nds) => [...nds, { id, type, position: { x: 180 + offset, y: 260 + offset }, data }]);
    setSelectedNodeId(id);
    setIsDirty(true);
  };

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
    setIsDirty(true);
  };

  const updateSelectedNode = (field, value) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((node) =>
        node.id === selectedNodeId ? { ...node, data: { ...node.data, [field]: value } } : node
      )
    );
    setIsDirty(true);
  };

  const backendPayload = useMemo(
    () => serializeWorkflowGraph(workflowName, nodes, edges),
    [workflowName, nodes, edges]
  );

  const syncWorkflowToBackend = async () => {
    if (savedWorkflowId && !isDirty) return savedWorkflowId;
    if (savedWorkflowId && isDirty) {
      await updateWorkflow(savedWorkflowId, backendPayload);
      setIsDirty(false);
      appendLog(`Updated workflow ${savedWorkflowId} in backend`);
      return savedWorkflowId;
    }
    const res = await saveWorkflow(backendPayload);
    const id = res?.data?.id || res?.id;
    setSavedWorkflowId(id);
    setIsDirty(false);
    appendLog(`Saved new workflow to backend (id: ${id})`);
    return id;
  };

  const handleCompile = async () => {
    setBusy(true);
    try {
      const id = await syncWorkflowToBackend();
      const res = await compileWorkflow(id);
      const order = res?.data?.executionOrder?.join(" -> ") || "compiled";
      setExecStatus("success");
      appendLog(`Compiled RxJS pipeline: ${order}`);
    } catch (err) {
      setExecStatus("failed");
      appendLog(`Compile failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleExecute = async () => {
    setBusy(true);
    try {
      const id = await syncWorkflowToBackend();
      const res = await startExecution(id);
      const execId = res?.data?.id || res?.id;
      setExecutionId(execId);
      setExecStatus("running");
      appendLog(`Started backend execution (id: ${execId})`);
      await syncExecutionFromBackend(execId);
    } catch (err) {
      setExecStatus("failed");
      appendLog(`Execution start failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (!executionId) {
      setExecStatus("stopped");
      appendLog("Execution stopped.", "warn");
      return;
    }
    setBusy(true);
    try {
      await stopExecution(executionId);
      await syncExecutionFromBackend(executionId);
      setExecStatus("stopped");
      setExecutionId(null);
    } catch (err) {
      appendLog(`Stop failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchLiveEvent = async () => {
    setBusy(true);
    try {
      await publishSensorEvent({
        type: "sensor_data",
        data: { [simField]: Number(simValue) },
      });
      appendLog(`Published /api/events: { ${simField}: ${simValue} }`);
      if (executionId) {
        setTimeout(() => syncExecutionFromBackend(executionId), 600);
      }
    } catch (err) {
      appendLog(`Event publish failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const copyWorkflowJson = () => {
    navigator.clipboard?.writeText(JSON.stringify(backendPayload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const matchedCount = [...conditionResults.values()].filter(Boolean).length;

  return (
    <main className="nf-rb">
      <style>{`
        * { box-sizing: border-box; }
        .nf-rb { min-height: 100vh; background: #f1f5f9; color: #0f172a; font-family: "Segoe UI", Arial, sans-serif; }
        .nf-topbar { background: #0f172a; color: #f8fafc; padding: 16px 26px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
        .nf-topbar h1 { margin: 0 0 4px; font-size: 20px; }
        .nf-topbar p { margin: 0; font-size: 12px; color: #94a3b8; }
        .nf-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .nf-btn { padding: 8px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 12px; font-weight: 600; cursor: pointer; }
        .nf-btn:hover { background: #334155; }
        .nf-btn-primary { background: #2563eb; border-color: #2563eb; }
        .nf-btn-danger { width: 100%; margin-top: 8px; background: #fee2e2; color: #b91c1c; border: 1px solid #fecaca; }
        .nf-simbar { background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 12px 26px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
        .nf-sim-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; }
        .nf-sim-controls select, .nf-sim-controls input { padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; }
        .nf-pill { padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; }
        .nf-pill-alert { background: #dcfce7; color: #15803d; }
        .nf-pill-idle { background: #f1f5f9; color: #475569; }
        .nf-body { padding: 20px 26px; display: grid; grid-template-columns: 1fr 320px; gap: 18px; }
        .nf-canvas { height: 500px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; }
        .nf-panel { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px; height: fit-content; }
        .nf-panel h2 { margin: 0 0 12px; font-size: 15px; }
        .nf-field { margin-bottom: 11px; }
        .nf-field label { display: block; font-size: 11px; text-transform: uppercase; color: #64748b; margin-bottom: 4px; font-weight: 700; }
        .nf-field input, .nf-field select { width: 100%; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; }
        .nf-bottom { padding: 0 26px 26px; }
        .nf-json { margin-top: 16px; background: #0f172a; color: #38bdf8; padding: 16px; border-radius: 12px; font-size: 12px; overflow-x: auto; }
        @media (max-width: 920px) { .nf-body { grid-template-columns: 1fr; } }
      `}</style>

      <header className="nf-topbar">
        <div>
          <h1>NexusFlow Visual Rule Engine</h1>
          <p>Exact React Flow graph serialization with TRUE/FALSE branching &amp; live RxJS execution</p>
        </div>
        <div className="nf-actions">
          <button className="nf-btn" onClick={() => loadPreset("turbine")}>Preset: Turbine Branching</button>
          <button className="nf-btn" onClick={() => loadPreset("motor")}>Preset: Motor Guard</button>
          <button className="nf-btn" onClick={() => addNode("trigger")}>+ Trigger</button>
          <button className="nf-btn nf-btn-primary" onClick={() => addNode("condition")}>+ Condition</button>
          <button className="nf-btn" onClick={() => addNode("action")}>+ Action</button>
          <button className="nf-btn" onClick={() => setShowJson((p) => !p)}>
            {showJson ? "Hide JSON" : "Workflow JSON"}
          </button>
          {showJson && (
            <button className="nf-btn" onClick={copyWorkflowJson}>
              {copied ? "Copied!" : "Copy JSON"}
            </button>
          )}
        </div>
      </header>

      <section className="nf-simbar">
        <div className="nf-sim-controls">
          <strong>Event Tester:</strong>
          <select
            value={simField}
            onChange={(e) => {
              const f = e.target.value;
              setSimField(f);
              setSimValue(FIELD_DEFAULTS[f].sample);
            }}
          >
            {Object.entries(FIELD_DEFAULTS).map(([key, item]) => (
              <option key={key} value={key}>{item.label}</option>
            ))}
          </select>
          <input
            type="number"
            value={simValue}
            onChange={(e) => setSimValue(Number(e.target.value))}
            style={{ width: 90 }}
          />
          <span>{FIELD_DEFAULTS[simField].unit}</span>
          <button className="nf-btn nf-btn-primary" disabled={busy} onClick={handleDispatchLiveEvent}>
            Send Live Event (/api/events)
          </button>
        </div>

        <span className={`nf-pill ${matchedCount > 0 ? "nf-pill-alert" : "nf-pill-idle"}`}>
          {isDirty ? "● Unsaved Graph Changes" : "● Synced with Backend"} | {matchedCount} TRUE Match
        </span>
      </section>

      <div className="nf-body">
        <section className="nf-canvas">
          <ReactFlow
            nodes={nodes}
            edges={styledEdges}
            nodeTypes={nodeTypes}
            onNodesChange={(changes) => {
              onNodesChange(changes);
              if (changes.some((c) => c.type === "remove")) setIsDirty(true);
            }}
            onEdgesChange={(changes) => {
              onEdgesChange(changes);
              if (changes.some((c) => c.type === "remove")) setIsDirty(true);
            }}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            fitView
          >
            <Background gap={18} color="#cbd5e1" />
            <Controls />
            <MiniMap />
          </ReactFlow>
        </section>

        <aside className="nf-panel">
          <h2>Node Inspector</h2>

          <div className="nf-field">
            <label>Workflow Name</label>
            <input
              type="text"
              value={workflowName}
              onChange={(e) => {
                setWorkflowName(e.target.value);
                setIsDirty(true);
              }}
            />
          </div>

          {selectedNode ? (
            <>
              <div className="nf-field">
                <label>Node Label ({selectedNode.type})</label>
                <input
                  type="text"
                  value={selectedNode.data.label || ""}
                  onChange={(e) => updateSelectedNode("label", e.target.value)}
                />
              </div>

              {selectedNode.type === "trigger" && (
                <div className="nf-field">
                  <label>Event Name</label>
                  <input
                    type="text"
                    value={selectedNode.data.event || "sensor_data"}
                    onChange={(e) => updateSelectedNode("event", e.target.value)}
                  />
                </div>
              )}

              {selectedNode.type === "condition" && (
                <>
                  <div className="nf-field">
                    <label>Field (data.field)</label>
                    <select
                      value={selectedNode.data.field || "temperature"}
                      onChange={(e) => updateSelectedNode("field", e.target.value)}
                    >
                      {Object.entries(FIELD_DEFAULTS).map(([key, item]) => (
                        <option key={key} value={key}>{item.label} ({key})</option>
                      ))}
                    </select>
                  </div>

                  <div className="nf-field">
                    <label>Operator (data.operator)</label>
                    <select
                      value={selectedNode.data.operator || ">"}
                      onChange={(e) => updateSelectedNode("operator", e.target.value)}
                    >
                      <option value=">">&gt;</option>
                      <option value=">=">&gt;=</option>
                      <option value="<">&lt;</option>
                      <option value="<=">&lt;=</option>
                      <option value="==">==</option>
                      <option value="!=">!=</option>
                    </select>
                  </div>

                  <div className="nf-field">
                    <label>Threshold Value (data.value)</label>
                    <input
                      type="number"
                      value={selectedNode.data.value ?? 0}
                      onChange={(e) => updateSelectedNode("value", Number(e.target.value))}
                    />
                  </div>
                </>
              )}

              {selectedNode.type === "action" && (
                <div className="nf-field">
                  <label>Action Type (data.action)</label>
                  <select
                    value={selectedNode.data.action || "send_alert"}
                    onChange={(e) => updateSelectedNode("action", e.target.value)}
                  >
                    {SUPPORTED_ACTIONS.map((act) => (
                      <option key={act} value={act}>{act}</option>
                    ))}
                  </select>
                </div>
              )}

              <button className="nf-btn nf-btn-danger" onClick={deleteSelectedNode}>
                Delete Selected Node
              </button>
            </>
          ) : (
            <p style={{ fontSize: 13, color: "#64748b" }}>
              Select any Trigger, Condition, or Action node on the canvas to edit it.
            </p>
          )}
        </aside>
      </div>

      <section className="nf-bottom">
        <WorkflowExecutionPanel
          workflowName={workflowName}
          status={execStatus}
          logs={execLogs}
          disabled={busy}
          onCompile={handleCompile}
          onExecute={handleExecute}
          onStop={handleStop}
        />

        {showJson && (
          <pre className="nf-json">{JSON.stringify(backendPayload, null, 2)}</pre>
        )}
      </section>
    </main>
  );
}