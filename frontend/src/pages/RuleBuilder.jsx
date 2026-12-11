import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  getWorkflows,
  compileWorkflow,
  startExecution,
  listExecutions,
  stopExecution,
  getExecutionById,
  getExecutionLogs,
  publishSensorEvent,
} from "../services/api";

const FIELD_DEFAULTS = {
  temperature: { label: "Temperature", unit: "°C", sample: 82 },
  humidity: { label: "Humidity", unit: "%", sample: 65 },
  pressure: { label: "Pressure", unit: "bar", sample: 11.4 },
  vibration: { label: "Vibration", unit: "mm/s", sample: 7.2 },
};

const VALID_NODE_TYPES = new Set(["trigger", "condition", "action"]);
const SUPPORTED_ACTIONS = ["send_alert", "log_event", "update_result"];
const TERMINAL_STATUSES = new Set(["COMPLETED", "FAILED", "STOPPED"]);

function mapBackendStatus(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.toUpperCase();
  if (s === "RUNNING") return "running";
  if (s === "COMPLETED") return "success";
  if (s === "FAILED") return "failed";
  if (s === "STOPPED") return "stopped";
  if (s === "CREATED" || s === "COMPILED") return "pending";
  return null;
}

function TriggerNode({ data = {} }) {
  return (
    <div style={{ width: 210, padding: 14, background: "#fff", border: "2px solid #0891b2", borderRadius: 12, boxShadow: "0 4px 12px rgba(15,23,42,0.08)", fontFamily: '"Segoe UI", Arial, sans-serif' }}>
      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#cffafe", color: "#0e7490" }}>TRIGGER</span>
      <h4 style={{ margin: "10px 0 6px", fontSize: 15, color: "#0f172a" }}>{data.label || "IoT Sensor Stream"}</h4>
      <div style={{ background: "#f8fafc", padding: 8, borderRadius: 8, fontSize: 12, color: "#475569" }}>Event: <strong>{data.event || "sensor_data"}</strong></div>
      <Handle type="source" position={Position.Right} style={{ background: "#0891b2", width: 10, height: 10 }} />
    </div>
  );
}

function ActionNode({ data = {} }) {
  return (
    <div style={{ width: 210, padding: 14, background: "#fff", border: "2px solid #dc2626", borderRadius: 12, boxShadow: "0 4px 12px rgba(15,23,42,0.08)", fontFamily: '"Segoe UI", Arial, sans-serif' }}>
      <Handle type="target" position={Position.Left} style={{ background: "#dc2626", width: 10, height: 10 }} />
      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#fee2e2", color: "#b91c1c" }}>ACTION</span>
      <h4 style={{ margin: "10px 0 6px", fontSize: 15, color: "#0f172a" }}>{data.label || "Dispatch Alert"}</h4>
      <div style={{ background: "#fef2f2", padding: 8, borderRadius: 8, fontSize: 12, color: "#991b1b" }}>Action: <strong>{data.action || "send_alert"}</strong></div>
    </div>
  );
}

const PRESETS = {
  turbine: {
    name: "Turbine Overheat Protection",
    nodes: [
      { id: "trigger-1", type: "trigger", position: { x: 40, y: 150 }, data: { label: "Turbine Telemetry Stream", event: "sensor_data" } },
      { id: "condition-1", type: "condition", position: { x: 320, y: 140 }, data: { label: "High Temperature Check", field: "temperature", operator: ">", value: 75 } },
      { id: "action-1", type: "action", position: { x: 640, y: 70 }, data: { label: "Send Overheat Alert", action: "send_alert", params: { severity: "critical", message: "Turbine > 75°C" } } },
      { id: "action-2", type: "action", position: { x: 640, y: 230 }, data: { label: "Log Normal Reading", action: "log_event", params: { level: "info" } } },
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
      { id: "trigger-m1", type: "trigger", position: { x: 40, y: 140 }, data: { label: "Motor Telemetry Stream", event: "sensor_data" } },
      { id: "condition-m1", type: "condition", position: { x: 320, y: 130 }, data: { label: "Vibration Spike Check", field: "vibration", operator: ">=", value: 6 } },
      { id: "action-m1", type: "action", position: { x: 640, y: 130 }, data: { label: "Trigger Vibration Alert", action: "send_alert", params: { severity: "warning" } } },
    ],
    edges: [
      { id: "em-t1-c1", source: "trigger-m1", target: "condition-m1" },
      { id: "em-c1-a1", source: "condition-m1", sourceHandle: "true", target: "action-m1" },
    ],
  },
};

function evalCond(reading, op, val) {
  if (op === ">") return reading > val;
  if (op === ">=") return reading >= val;
  if (op === "<") return reading < val;
  if (op === "<=") return reading <= val;
  if (op === "==") return reading === val;
  if (op === "!=") return reading !== val;
  return false;
}

function validateGraph(name, nodes, edges) {
  const errs = [];
  if (!name?.trim()) errs.push("Workflow name is required.");
  if (!nodes.length) errs.push("At least one node is required.");
  const ids = new Set();
  let triggers = 0;
  let actions = 0;
  for (const n of nodes) {
    if (!n?.id || ids.has(n.id)) errs.push(`Invalid or duplicate node id: ${n?.id}`);
    ids.add(n.id);
    if (!VALID_NODE_TYPES.has(n.type)) errs.push(`Invalid node type: ${n.type}`);
    if (n.type === "trigger") {
      triggers++;
      if (!n.data?.event?.trim()) errs.push(`Trigger ${n.id} needs an event name.`);
    } else if (n.type === "condition") {
      if (!n.data?.field?.trim()) errs.push(`Condition ${n.id} needs a field.`);
      if (!Number.isFinite(Number(n.data?.value))) errs.push(`Condition ${n.id} needs a numeric value.`);
    } else if (n.type === "action") {
      actions++;
      if (!SUPPORTED_ACTIONS.includes(n.data?.action)) errs.push(`Unsupported action on ${n.id}.`);
    }
  }
  if (!triggers) errs.push("Add at least one Trigger node.");
  if (!actions) errs.push("Add at least one Action node.");
  for (const e of edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) errs.push(`Edge ${e.id} has missing endpoint.`);
  }
  return errs;
}

function serializeGraph(name, nodes, edges) {
  return {
    name: name.trim(),
    nodes: nodes.map((n) => {
      const position = { x: Math.round(n.position?.x || 0), y: Math.round(n.position?.y || 0) };
      if (n.type === "trigger") return { id: n.id, type: "trigger", position, data: { event: String(n.data?.event || "sensor_data").trim(), label: n.data?.label || "Trigger" } };
      if (n.type === "condition") return { id: n.id, type: "condition", position, data: { field: String(n.data?.field || "temperature").trim().toLowerCase(), operator: n.data?.operator || ">", value: Number(n.data?.value ?? 0), label: n.data?.label || "Condition" } };
      return { id: n.id, type: "action", position, data: { action: n.data?.action || "send_alert", params: n.data?.params || {}, label: n.data?.label || "Action" } };
    }),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}) })),
  };
}

function simulateGraph(nodes, edges, simField, simValue, simActive) {
  const activeEdgeIds = new Set();
  const reachedActions = [];
  if (!simActive) return { activeEdgeIds, reachedActions };

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outMap = new Map();
  edges.forEach((e) => {
    if (!outMap.has(e.source)) outMap.set(e.source, []);
    outMap.get(e.source).push(e);
  });

  const queue = nodes.filter((n) => n.type === "trigger").map((n) => n.id);
  const visited = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodeMap.get(id);
    if (!node) continue;
    if (node.type === "action") {
      reachedActions.push(node.data?.label || node.id);
      continue;
    }
    const nextEdges = outMap.get(id) || [];
    if (node.type === "trigger") {
      nextEdges.forEach((e) => { activeEdgeIds.add(e.id); queue.push(e.target); });
    } else if (node.type === "condition" && String(node.data?.field || "").toLowerCase() === simField) {
      const ok = evalCond(Number(simValue), node.data?.operator, Number(node.data?.value));
      nextEdges.forEach((e) => {
        const branch = e.sourceHandle === "false" ? "false" : "true";
        if ((ok && branch === "true") || (!ok && branch === "false")) {
          activeEdgeIds.add(e.id);
          queue.push(e.target);
        }
      });
    }
  }
  return { activeEdgeIds, reachedActions };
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
  const [savedWorkflows, setSavedWorkflows] = useState([]);
const [loadingWorkflows, setLoadingWorkflows] = useState(false);
  const [isDirty, setIsDirty] = useState(true);
  const [executionId, setExecutionId] = useState(null);
  const [execStatus, setExecStatus] = useState("pending");
  const [execLogs, setExecLogs] = useState([]);
  const [busy, setBusy] = useState(false);

  const inFlightRef = useRef(false);
  const executeInFlightRef = useRef(false);
  const timerRef = useRef(null);

  const nodeTypes = useMemo(() => ({ trigger: TriggerNode, condition: RuleNode, action: ActionNode }), []);
  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  const appendLog = useCallback((message, level = "info") => {
    const timestamp = new Date().toLocaleTimeString([], { hour12: false });
    setExecLogs((prev) => [{ timestamp, level, message }, ...prev].slice(0, 40));
  }, []);

  const clearPoll = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fetchSavedWorkflows = useCallback(async () => {
  setLoadingWorkflows(true);

  try {
    const res = await getWorkflows();
    const workflows = Array.isArray(res?.data) ? res.data : [];

    setSavedWorkflows(workflows);
  } catch (err) {
    appendLog(`Failed to load saved workflows: ${err.message}`, "error");
  } finally {
    setLoadingWorkflows(false);
  }
}, [appendLog]);

  const syncExecution = useCallback(async (id) => {
    if (!id || inFlightRef.current) return null;
    inFlightRef.current = true;
    try {
      const [execRes, logsRes] = await Promise.all([getExecutionById(id), getExecutionLogs(id)]);
      const rawStatus = execRes?.data?.status;
      const mapped = mapBackendStatus(rawStatus);
      if (mapped) setExecStatus(mapped);
      const rows = Array.isArray(logsRes?.data) ? logsRes.data : [];
      if (rows.length) {
        setExecLogs(rows.slice().reverse().map((e) => ({
          timestamp: e.at ? new Date(e.at).toLocaleTimeString([], { hour12: false }) : "BACKEND",
          level: e.level || "info",
          message: e.message || JSON.stringify(e),
        })));
      }
      if (rawStatus && TERMINAL_STATUSES.has(rawStatus.toUpperCase())) clearPoll();
      return rawStatus || null;
    } catch (err) {
      appendLog(`Polling error: ${err.message}`, "error");
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, [appendLog, clearPoll]);

  useEffect(() => {
    if (!executionId || execStatus !== "running") {
      clearPoll();
      return undefined;
    }
    let cancelled = false;
    const loop = async () => {
      if (cancelled) return;
      const raw = await syncExecution(executionId);
      if (cancelled || (raw && TERMINAL_STATUSES.has(raw.toUpperCase()))) return;
      timerRef.current = setTimeout(loop, 3000);
    };
    loop();
    return () => { cancelled = true; clearPoll(); };
  }, [executionId, execStatus, syncExecution, clearPoll]);

  useEffect(() => {
  fetchSavedWorkflows();
}, [fetchSavedWorkflows]);

  const sim = useMemo(() => simulateGraph(nodes, edges, simField, simValue, simActive), [nodes, edges, simField, simValue, simActive]);

  const styledEdges = useMemo(() => edges.map((e) => {
    const active = sim.activeEdgeIds.has(e.id);
    const isFalse = e.sourceHandle === "false";
    return {
      ...e,
      animated: simActive && active,
      label: e.sourceHandle ? e.sourceHandle.toUpperCase() : undefined,
      style: active ? { stroke: isFalse ? "#dc2626" : "#15803d", strokeWidth: 3.2 } : { stroke: "#94a3b8", strokeWidth: 2 },
    };
  }), [edges, simActive, sim.activeEdgeIds]);

  const handleNodesChange = useCallback((changes) => {
    onNodesChange(changes);
    if (changes.some((c) => c.type !== "select" && c.type !== "dimensions")) setIsDirty(true);
  }, [onNodesChange]);

  const handleEdgesChange = useCallback((changes) => {
    onEdgesChange(changes);
    if (changes.some((c) => c.type !== "select")) setIsDirty(true);
  }, [onEdgesChange]);

  const onConnect = useCallback((conn) => {
    setEdges((eds) => addEdge(conn, eds));
    setIsDirty(true);
  }, [setEdges]);

  const loadPreset = (key) => {
    const p = PRESETS[key];
    setWorkflowName(p.name);
    setNodes(p.nodes);
    setEdges(p.edges);
    setSelectedNodeId(p.nodes[1]?.id || p.nodes[0]?.id || null);
    setSavedWorkflowId(null);
    setIsDirty(true);
  };

  const addNode = (type) => {
    const id = `${type}-${Date.now()}`;
    const off = (nodes.length % 4) * 55;
    const data =
      type === "trigger" ? { label: "New Sensor Trigger", event: "sensor_data" }
      : type === "condition" ? { label: "New Condition", field: "pressure", operator: ">", value: 10 }
      : { label: "New Action", action: "send_alert", params: { severity: "warning" } };
    setNodes((nds) => [...nds, { id, type, position: { x: 180 + off, y: 260 + off }, data }]);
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
    setNodes((nds) => nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, [field]: value } } : n)));
    setIsDirty(true);
  };

  const validationErrors = useMemo(() => validateGraph(workflowName, nodes, edges), [workflowName, nodes, edges]);
  const backendPayload = useMemo(() => serializeGraph(workflowName, nodes, edges), [workflowName, nodes, edges]);

  const syncWorkflow = async () => {
    if (validationErrors.length) throw new Error(validationErrors.join(" "));
    if (savedWorkflowId && !isDirty) return savedWorkflowId;
    if (savedWorkflowId && isDirty) {
      await updateWorkflow(savedWorkflowId, backendPayload);
      setIsDirty(false);
      appendLog(`Updated workflow ${savedWorkflowId}`);
      return savedWorkflowId;
    }
    const res = await saveWorkflow(backendPayload);
    const id = res?.data?.id;
    if (!id) throw new Error("Backend did not return workflow ID.");
    setSavedWorkflowId(id);
    setIsDirty(false);
    appendLog(`Saved workflow (id: ${id})`);
    return id;
  };

  const handleCompile = async () => {
    setBusy(true);
    try {
      const id = await syncWorkflow();
      const res = await compileWorkflow(id);
      setExecStatus("success");
      appendLog(`Compiled RxJS pipeline: ${res?.data?.executionOrder?.join(" -> ") || "ok"}`);
    } catch (err) {
      setExecStatus("failed");
      appendLog(`Compile failed: ${err.message}`, "error");
    } finally { setBusy(false); }
  };

  const handleExecute = async () => {
  if (executeInFlightRef.current) return;

  executeInFlightRef.current = true;
  setBusy(true);

  try {
    const id = await syncWorkflow();
    const res = await startExecution(id);
    const execId = res?.data?.id;

    if (!execId) {
      throw new Error("Backend did not return execution ID.");
    }

    setExecutionId(execId);
    setExecStatus(mapBackendStatus(res?.data?.status) || "running");

    appendLog(`Execution started (id: ${execId})`);
    await syncExecution(execId);
  } catch (err) {
    setExecStatus("failed");
    appendLog(`Execution failed: ${err.message}`, "error");
  } finally {
    executeInFlightRef.current = false;
    setBusy(false);
  }
};

  const handleStop = async () => {
    if (!executionId) { appendLog("No active execution to stop.", "warn"); return; }
    setBusy(true);
    try {
      const res = await stopExecution(executionId);
      const raw = res?.data?.status;
      const mapped = mapBackendStatus(raw);
      if (mapped) setExecStatus(mapped);
      appendLog(`Stop response: ${raw || "unknown"}`, "warn");
      await syncExecution(executionId);
      if (raw && TERMINAL_STATUSES.has(raw.toUpperCase())) { clearPoll(); setExecutionId(null); }
    } catch (err) {
      appendLog(`Stop failed: ${err.message}`, "error");
    } finally { setBusy(false); }
  };

  const handleDispatchEvent = async () => {
    setBusy(true);
    try {
      await publishSensorEvent({ type: "sensor_data", data: { [simField]: Number(simValue) } });
      appendLog(`Published /api/events: { ${simField}: ${simValue} }`);
      if (executionId) setTimeout(() => syncExecution(executionId), 600);
    } catch (err) {
      appendLog(`Event publish failed: ${err.message}`, "error");
    } finally { setBusy(false); }
  };

  const copyJson = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(JSON.stringify(backendPayload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      setCopied(false);
      appendLog(`Clipboard copy failed: ${err.message}`, "error");
    }
  };

  return (
    <main className="nf-rb">
      <style>{`
        * { box-sizing: border-box; }
        .nf-rb { min-height: 100vh; background: #f1f5f9; color: #0f172a; font-family: "Segoe UI", Arial, sans-serif; }
        .nf-top { background: #0f172a; color: #f8fafc; padding: 16px 26px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
        .nf-top h1 { margin: 0 0 4px; font-size: 20px; }
        .nf-top p { margin: 0; font-size: 12px; color: #94a3b8; }
        .nf-acts { display: flex; gap: 8px; flex-wrap: wrap; }
        .nf-btn { padding: 8px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 12px; font-weight: 600; cursor: pointer; }
        .nf-btn-p { background: #2563eb; border-color: #2563eb; }
        .nf-btn-d { width: 100%; margin-top: 8px; background: #fee2e2; color: #b91c1c; border: 1px solid #fecaca; }
        .nf-bar { background: #fff; border-bottom: 1px solid #e2e8f0; padding: 12px 26px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
        .nf-ctrl { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; }
        .nf-ctrl select, .nf-ctrl input { padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; }
        .nf-pill { padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; }
        .nf-grid { padding: 20px 26px; display: grid; grid-template-columns: 1fr 320px; gap: 18px; }
        .nf-canvas { height: 500px; background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; }
        .nf-panel { background: #fff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 18px; height: fit-content; }
        .nf-f { margin-bottom: 11px; }
        .nf-f label { display: block; font-size: 11px; text-transform: uppercase; color: #64748b; margin-bottom: 4px; font-weight: 700; }
        .nf-f input, .nf-f select { width: 100%; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; }
        .nf-bot { padding: 0 26px 26px; }
        .nf-json { margin-top: 16px; background: #0f172a; color: #38bdf8; padding: 16px; border-radius: 12px; font-size: 12px; overflow-x: auto; }
        @media (max-width: 920px) { .nf-grid { grid-template-columns: 1fr; } }
      `}</style>

      <header className="nf-top">
        <div>
          <h1>NexusFlow Visual Rule Engine</h1>
          <p>Graph-validated React Flow pipelines with TRUE/FALSE branching &amp; live RxJS execution</p>
        </div>
        <div className="nf-acts">
          <button className="nf-btn" onClick={() => loadPreset("turbine")}>Preset: Turbine</button>
          <button className="nf-btn" onClick={() => loadPreset("motor")}>Preset: Motor</button>
          <select
  className="nf-btn"
  defaultValue=""
  disabled={loadingWorkflows}
  


>
  <option value="">
    {loadingWorkflows ? "Loading workflows..." : "Open Saved Workflow"}
  </option>

  {savedWorkflows.map((workflow) => (
    <option key={workflow.id} value={workflow.id}>
      {workflow.name} ({workflow.id.slice(0, 8)})
    </option>
  ))}
</select>
          <button className="nf-btn" onClick={() => addNode("trigger")}>+ Trigger</button>
          <button className="nf-btn nf-btn-p" onClick={() => addNode("condition")}>+ Condition</button>
          <button className="nf-btn" onClick={() => addNode("action")}>+ Action</button>
          <button className="nf-btn" onClick={() => setShowJson((p) => !p)}>{showJson ? "Hide JSON" : "Workflow JSON"}</button>
          {showJson && <button className="nf-btn" onClick={copyJson}>{copied ? "Copied!" : "Copy JSON"}</button>}
        </div>
      </header>

      <section className="nf-bar">
        <div className="nf-ctrl">
          <strong>Simulator:</strong>
          <select value={simField} onChange={(e) => { setSimField(e.target.value); setSimValue(FIELD_DEFAULTS[e.target.value].sample); }}>
            {Object.entries(FIELD_DEFAULTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <input type="number" value={simValue} onChange={(e) => setSimValue(Number(e.target.value))} style={{ width: 88 }} />
          <span>{FIELD_DEFAULTS[simField].unit}</span>
          <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
            <input type="checkbox" checked={simActive} onChange={(e) => setSimActive(e.target.checked)} />
            Simulate Path
          </label>
          <button className="nf-btn nf-btn-p" disabled={busy} onClick={handleDispatchEvent}>Send Event (/api/events)</button>
        </div>
        <span className="nf-pill" style={{ background: sim.reachedActions.length ? "#dcfce7" : "#f1f5f9", color: sim.reachedActions.length ? "#15803d" : "#475569" }}>
          {isDirty ? "● Unsaved" : "● Synced"} | {simActive ? (sim.reachedActions.length ? `Reached: ${sim.reachedActions.join(", ")}` : "No Action Reached") : "Simulation Paused"}
        </span>
      </section>

      <div className="nf-grid">
        <section className="nf-canvas">
          <ReactFlow
            nodes={nodes}
            edges={styledEdges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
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
          <h2 style={{ margin: "0 0 12px", fontSize: 15 }}>Node Inspector</h2>
          <div className="nf-f">
            <label>Workflow Name</label>
            <input value={workflowName} onChange={(e) => { setWorkflowName(e.target.value); setIsDirty(true); }} />
          </div>
          {selectedNode ? (
            <>
              <div className="nf-f">
                <label>Label ({selectedNode.type})</label>
                <input value={selectedNode.data.label || ""} onChange={(e) => updateSelectedNode("label", e.target.value)} />
              </div>
              {selectedNode.type === "trigger" && (
                <div className="nf-f">
                  <label>Event Name</label>
                  <input value={selectedNode.data.event || "sensor_data"} onChange={(e) => updateSelectedNode("event", e.target.value)} />
                </div>
              )}
              {selectedNode.type === "condition" && (
                <>
                  <div className="nf-f">
                    <label>Field (data.field)</label>
                    <select value={selectedNode.data.field || "temperature"} onChange={(e) => updateSelectedNode("field", e.target.value)}>
                      {Object.entries(FIELD_DEFAULTS).map(([k, v]) => <option key={k} value={k}>{v.label} ({k})</option>)}
                    </select>
                  </div>
                  <div className="nf-f">
                    <label>Operator (data.operator)</label>
                    <select value={selectedNode.data.operator || ">"} onChange={(e) => updateSelectedNode("operator", e.target.value)}>
                      <option value=">">&gt;</option>
                      <option value=">=">&gt;=</option>
                      <option value="<">&lt;</option>
                      <option value="<=">&lt;=</option>
                      <option value="==">==</option>
                      <option value="!=">!=</option>
                    </select>
                  </div>
                  <div className="nf-f">
                    <label>Threshold (data.value)</label>
                    <input type="number" value={selectedNode.data.value ?? 0} onChange={(e) => updateSelectedNode("value", Number(e.target.value))} />
                  </div>
                </>
              )}
              {selectedNode.type === "action" && (
                <div className="nf-f">
                  <label>Action (data.action)</label>
                  <select value={selectedNode.data.action || "send_alert"} onChange={(e) => updateSelectedNode("action", e.target.value)}>
                    {SUPPORTED_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>
              )}
              <button className="nf-btn nf-btn-d" onClick={deleteSelectedNode}>Delete Selected Node</button>
            </>
          ) : (
            <p style={{ fontSize: 13, color: "#64748b" }}>Select a node on the canvas to edit.</p>
          )}
        </aside>
      </div>

      <section className="nf-bot">
        <WorkflowExecutionPanel workflowName={workflowName} status={execStatus} logs={execLogs} disabled={busy} onCompile={handleCompile} onExecute={handleExecute} onStop={handleStop} />
        {showJson && <pre className="nf-json">{JSON.stringify(backendPayload, null, 2)}</pre>}
      </section>
    </main>
  );
}