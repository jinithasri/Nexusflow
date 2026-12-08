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

const VALID_NODE_TYPES = new Set(["trigger", "condition", "action"]);
const SUPPORTED_ACTIONS = ["send_alert", "log_event", "update_result"];
const TERMINAL_BACKEND_STATUSES = new Set(["COMPLETED", "FAILED", "STOPPED"]);

function mapBackendStatusToUi(rawStatus) {
  if (typeof rawStatus !== "string") return null;
  const upper = rawStatus.toUpperCase();
  if (upper === "RUNNING") return "running";
  if (upper === "COMPLETED") return "success";
  if (upper === "FAILED") return "failed";
  if (upper === "STOPPED") return "stopped";
  if (upper === "CREATED" || upper === "COMPILED") return "pending";
  return null;
}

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

function validateGraphBeforeSerialize(name, nodes, edges) {
  const errors = [];
  if (!name || !name.trim()) errors.push("Workflow name is required.");
  if (!Array.isArray(nodes) || nodes.length === 0) errors.push("At least one node is required.");

  const nodeIds = new Set();
  let triggerCount = 0;
  let actionCount = 0;

  for (const node of nodes) {
    if (!node?.id || typeof node.id !== "string") {
      errors.push("Every node must have a valid string ID.");
      continue;
    }
    if (nodeIds.has(node.id)) errors.push(`Duplicate node ID: ${node.id}`);
    nodeIds.add(node.id);

    if (!VALID_NODE_TYPES.has(node.type)) {
      errors.push(`Unsupported node type "${node.type}" on node ${node.id}.`);
      continue;
    }

    if (node.type === "trigger") {
      triggerCount += 1;
      if (!node.data?.event || !String(node.data.event).trim()) {
        errors.push(`Trigger node "${node.id}" requires an event name.`);
      }
    } else if (node.type === "condition") {
      if (!node.data?.field || !String(node.data.field).trim()) {
        errors.push(`Condition node "${node.id}" requires a field.`);
      }
      if (!Number.isFinite(Number(node.data?.value))) {
        errors.push(`Condition node "${node.id}" requires a finite numeric value.`);
      }
    } else if (node.type === "action") {
      actionCount += 1;
      if (!SUPPORTED_ACTIONS.includes(node.data?.action)) {
        errors.push(`Action node "${node.id}" has unsupported action "${node.data?.action}".`);
      }
    }
  }

  if (triggerCount === 0) errors.push("Workflow must include at least one Trigger node.");
  if (actionCount === 0) errors.push("Workflow must include at least one Action node.");

  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references a missing source or target node.`);
    }
  }

  return errors;
}

function serializeWorkflowGraph(name, nodes, edges) {
  const cleanNodes = nodes.map((node) => {
    const pos = node.position
      ? { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      : { x: 0, y: 0 };

    if (node.type === "trigger") {
      return {
        id: node.id,
        type: "trigger",
        position: pos,
        data: {
          event: String(node.data?.event || "sensor_data").trim(),
          label: node.data?.label || "Sensor Trigger",
        },
      };
    }
    if (node.type === "condition") {
      return {
        id: node.id,
        type: "condition",
        position: pos,
        data: {
          field: String(node.data?.field || "temperature").trim().toLowerCase(),
          operator: node.data?.operator || ">",
          value: Number(node.data?.value ?? 0),
          label: node.data?.label || "Condition",
        },
      };
    }
    return {
      id: node.id,
      type: "action",
      position: pos,
      data: {
        action: node.data?.action || "send_alert",
        params: node.data?.params || {},
        label: node.data?.label || "Action",
      },
    };
  });

  const cleanEdges = edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}),
  }));

  return { name: name.trim(), nodes: cleanNodes, edges: cleanEdges };
}

function simulateGraphConnectivity(nodes, edges, simField, simValue, simActive) {
  const activeEdgeIds = new Set();
  const reachedActions = [];
  if (!simActive) return { activeEdgeIds, reachedActions };

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map();
  edges.forEach((edge) => {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source).push(edge);
  });

  const queue = nodes.filter((n) => n.type === "trigger").map((n) => n.id);
  const visited = new Set();

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const node = nodeMap.get(currentId);
    if (!node) continue;

    if (node.type === "action") {
      reachedActions.push(node.data?.label || node.id);
      continue;
    }

    const nextEdges = outgoing.get(currentId) || [];
    if (node.type === "trigger") {
      nextEdges.forEach((edge) => {
        activeEdgeIds.add(edge.id);
        queue.push(edge.target);
      });
    } else if (node.type === "condition") {
      if (String(node.data?.field || "").toLowerCase() !== simField) continue;
      const matched = evaluateCondition(Number(simValue), node.data?.operator, Number(node.data?.value));
      nextEdges.forEach((edge) => {
        const branch = edge.sourceHandle === "false" ? "false" : "true";
        if ((matched && branch === "true") || (!matched && branch === "false")) {
          activeEdgeIds.add(edge.id);
          queue.push(edge.target);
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
  const [isDirty, setIsDirty] = useState(true);
  const [executionId, setExecutionId] = useState(null);
  const [execStatus, setExecStatus] = useState("pending");
  const [execLogs, setExecLogs] = useState([]);
  const [busy, setBusy] = useState(false);

  const pollingInFlightRef = useRef(false);
  const pollTimerRef = useRef(null);

  const nodeTypes = useMemo(
    () => ({ trigger: TriggerNode, condition: RuleNode, action: ActionNode }),
    []
  );

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  const appendLog = useCallback((message, level = "info") => {
    const timestamp = new Date().toLocaleTimeString([], { hour12: false });
    setExecLogs((prev) => [{ timestamp, level, message }, ...prev].slice(0, 40));
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const syncExecutionFromBackend = useCallback(
    async (id) => {
      if (!id || pollingInFlightRef.current) return null;
      pollingInFlightRef.current = true;
      try {
        const [execRes, logsRes] = await Promise.all([
          getExecutionById(id),
          getExecutionLogs(id),
        ]);

        const rawStatus = execRes?.data?.status;
        const mappedStatus = mapBackendStatusToUi(rawStatus);
        if (mappedStatus) {
          setExecStatus(mappedStatus);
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

        if (rawStatus && TERMINAL_BACKEND_STATUSES.has(rawStatus.toUpperCase())) {
          stopPolling();
        }
        return rawStatus || null;
      } catch (err) {
        appendLog(`Execution polling error: ${err.message}`, "error");
        return null;
      } finally {
        pollingInFlightRef.current = false;
      }
    },
    [appendLog, stopPolling]
  );

  useEffect(() => {
    if (!executionId || execStatus !== "running") {
      stopPolling();
      return undefined;
    }

    let cancelled = false;
    const pollLoop = async () => {
      if (cancelled) return;
      const rawStatus = await syncExecutionFromBackend(executionId);
      if (cancelled) return;
      if (rawStatus && TERMINAL_BACKEND_STATUSES.has(rawStatus.toUpperCase())) {
        return;
      }
      pollTimerRef.current = setTimeout(pollLoop, 3000);
    };

    pollLoop();
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [executionId, execStatus, syncExecutionFromBackend, stopPolling]);

  const simulation = useMemo(
    () => simulateGraphConnectivity(nodes, edges, simField, simValue, simActive),
    [nodes, edges, simField, simValue, simActive]
  );

  const styledEdges = useMemo(
    () =>
      edges.map((edge) => {
        const isTraversed = simulation.activeEdgeIds.has(edge.id);
        const branch = edge.sourceHandle === "false" ? "false" : "true";
        return {
          ...edge,
          animated: simActive && isTraversed,
          label: edge.sourceHandle ? edge.sourceHandle.toUpperCase() : undefined,
          style: isTraversed
            ? { stroke: branch === "false" ? "#dc2626" : "#15803d", strokeWidth: 3.2 }
            : { stroke: "#94a3b8", strokeWidth: 2 },
        };
      }),
    [edges, simActive, simulation.activeEdgeIds]
  );

  const handleNodesChange = useCallback(
    (changes) => {
      onNodesChange(changes);
      if (changes.some((c) => c.type !== "select" && c.type !== "dimensions")) {
        setIsDirty(true);
      }
    },
    [onNodesChange]
  );

  const handleEdgesChange = useCallback(
    (changes) => {
      onEdgesChange(changes);
      if (changes.some((c) => c.type !== "select")) {
        setIsDirty(true);
      }
    },
    [onEdgesChange]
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

  const validationErrors = useMemo(
    () => validateGraphBeforeSerialize(workflowName, nodes, edges),
    [workflowName, nodes, edges]
  );

  const backendPayload = useMemo(
    () => serializeWorkflowGraph(workflowName, nodes, edges),
    [workflowName, nodes, edges]
  );

  const syncWorkflowToBackend = async () => {
    if (validationErrors.length > 0) {
      throw new Error(validationErrors.join(" "));
    }
    if (savedWorkflowId && !isDirty) return savedWorkflowId;
    if (savedWorkflowId && isDirty) {
      await updateWorkflow(savedWorkflowId, backendPayload);
      setIsDirty(false);
      appendLog(`Updated workflow ${savedWorkflowId} via PUT /api/workflows/${savedWorkflowId}`);
      return savedWorkflowId;
    }
    const res = await saveWorkflow(backendPayload);
    const id = res?.data?.id;
    if (!id) throw new Error("Backend did not return a workflow ID.");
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
      const execId = res?.data?.id;
      const mapped = mapBackendStatusToUi(res?.data?.status) || "running";
      if (!execId) throw new Error("Backend did not return an execution ID.");
      setExecutionId(execId);
      setExecStatus(mapped);
      appendLog(`Started execution (id: ${execId}, status: ${res?.data?.status || "RUNNING"})`);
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
      appendLog("No active backend execution to stop.", "warn");
      return;
    }
    setBusy(true);
    try {
      const res = await stopExecution(executionId);
      const rawStatus = res?.data?.status;
      const mapped = mapBackendStatusToUi(rawStatus);
      if (mapped) {
        setExecStatus(mapped);
      }
      appendLog(`Stop response from backend: ${rawStatus || "unknown"}`, "warn");
      await syncExecutionFromBackend(executionId);
      if (rawStatus && TERMINAL_BACKEND_STATUSES.has(rawStatus.toUpperCase())) {
        stopPolling();
        setExecutionId(null);
      }
    } catch (err) {
      appendLog(`Stop execution failed: ${err.message}`, "error");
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

  const copyWorkflowJson = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable in this browser context.");
      }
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
          <p>Graph-validated React Flow pipelines with TRUE/FALSE branching &amp; live RxJS execution</p>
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
          <strong>Simulator &amp; Event Tester:</strong>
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
          <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={simActive}
              onChange={(e) => setSimActive(e.target.checked)}
            />
            Simulate Path
          </label>
          <button className="nf-btn nf-btn-primary" disabled={busy} onClick={handleDispatchLiveEvent}>
            Send Live Event (/api/events)
          </button>
        </div>

        <span className={`nf-pill ${simulation.reachedActions.length > 0 ? "nf-pill-alert" : "nf-pill-idle"}`}>
          {isDirty ? "● Unsaved Changes" : "● Synced"} |{" "}
          {simActive
            ? simulation.reachedActions.length > 0
              ? `Reached: ${simulation.reachedActions.join(", ")}`
              : "No Action Reached"
            : "Simulation Paused"}
        </span>
      </section>

      <div className="nf-body">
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
                      {Object.entries(FIELD_DEFAULTS).map((