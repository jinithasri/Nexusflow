import React from "react";

const STATUS_STYLES = {
  pending: { bg: "#f1f5f9", color: "#475569", label: "PENDING" },
  running: { bg: "#dbeafe", color: "#1d4ed8", label: "RUNNING" },
  success: { bg: "#dcfce7", color: "#15803d", label: "SUCCESS" },
  failed: { bg: "#fee2e2", color: "#b91c1c", label: "FAILED" },
  stopped: { bg: "#fef3c7", color: "#b45309", label: "STOPPED" },
};

export default function WorkflowExecutionPanel({
  workflowName = "Turbine Overheat Protection",
  status = "pending",
  logs = [],
  onCompile,
  onExecute,
  onStop,
  disabled = false,
}) {
  const badge = STATUS_STYLES[status] || STATUS_STYLES.pending;
  const isRunning = status === "running";

  return (
    <section
      style={{
        background: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: 12,
        padding: 18,
        marginTop: 16,
        fontFamily: '"Segoe UI", Arial, sans-serif',
        boxShadow: "0 4px 12px rgba(15, 23, 42, 0.04)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div>
          <h3 style={{ margin: "0 0 4px", fontSize: 16, color: "#0f172a" }}>
            Workflow Execution Control — {workflowName}
          </h3>
          <span
            style={{
              display: "inline-block",
              background: badge.bg,
              color: badge.color,
              padding: "3px 10px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: 0.4,
            }}
          >
            ● {badge.label}
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={disabled}
            onClick={onCompile}
            style={{
              padding: "8px 13px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              color: "#0f172a",
              fontSize: 12,
              fontWeight: 600,
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            Compile Graph
          </button>

          <button
            type="button"
            disabled={disabled || isRunning}
            onClick={onExecute}
            style={{
              padding: "8px 13px",
              borderRadius: 8,
              border: "none",
              background: isRunning ? "#93c5fd" : "#2563eb",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 600,
              cursor: disabled || isRunning ? "not-allowed" : "pointer",
            }}
          >
            Execute Workflow
          </button>

          <button
            type="button"
            disabled={disabled || !isRunning}
            onClick={onStop}
            style={{
              padding: "8px 13px",
              borderRadius: 8,
              border: "none",
              background: isRunning ? "#dc2626" : "#fecaca",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 600,
              cursor: disabled || !isRunning ? "not-allowed" : "pointer",
            }}
          >
            Stop Execution
          </button>
        </div>
      </div>

      <div
        style={{
          background: "#0f172a",
          color: "#e2e8f0",
          borderRadius: 10,
          padding: 12,
          fontSize: 12,
          maxHeight: 160,
          overflowY: "auto",
          fontFamily: "Consolas, monospace",
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: "#94a3b8" }}>
            No execution logs yet. Compile or execute a workflow to stream events.
          </div>
        ) : (
          logs.map((entry, idx) => (
            <div key={idx} style={{ marginBottom: 4 }}>
              <span style={{ color: "#38bdf8" }}>[{entry.timestamp || "LIVE"}]</span>{" "}
              <span
                style={{
                  color:
                    entry.level === "error"
                      ? "#f87171"
                      : entry.level === "warn"
                      ? "#fbbf24"
                      : "#a7f3d0",
                }}
              >
                {entry.message}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}