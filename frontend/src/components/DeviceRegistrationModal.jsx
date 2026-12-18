import React, { useState } from "react";

const UNIT_BY_SENSOR = {
  Temperature: "°C",
  Humidity: "%",
  Pressure: "bar",
  Vibration: "mm/s",
};

const INITIAL_FORM = {
  deviceId: "",
  sensorType: "Temperature",
  value: 28.5,
  unit: "°C",
};

export default function DeviceRegistrationModal({ isOpen, onClose, onRegister }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => {
      const next = { ...prev, [name]: value };
      if (name === "sensorType" && UNIT_BY_SENSOR[value]) {
        next.unit = UNIT_BY_SENSOR[value];
      }
      return next;
    });
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedId = form.deviceId.trim();
    const numericVal = Number(form.value);

    if (!trimmedId) {
      setError("Device ID is required.");
      return;
    }
    if (!Number.isFinite(numericVal)) {
      setError("Initial telemetry value must be a valid number.");
      return;
    }

    setSubmitting(true);
    try {
      await onRegister?.({
        deviceId: trimmedId,
        sensorType: form.sensorType,
        value: numericVal,
        unit: form.unit.trim() || UNIT_BY_SENSOR[form.sensorType] || "",
        timestamp: new Date().toISOString(),
      });
      setForm(INITIAL_FORM);
      onClose?.();
    } catch (err) {
      setError(err?.message || "Failed to send telemetry.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16, fontFamily: '"Segoe UI", Arial, sans-serif' }}>
      <div style={{ background: "#ffffff", width: "100%", maxWidth: 440, borderRadius: 14, padding: 24, boxShadow: "0 20px 45px rgba(15, 23, 42, 0.2)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Register Device via Telemetry</h2>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer", color: "#64748b" }}>×</button>
        </div>

        <p style={{ margin: "0 0 14px", fontSize: 12, color: "#64748b" }}>
          Submits an initial telemetry reading to <code>POST /api/telemetry</code> so the device is persisted in MongoDB Time-Series and returned by <code>GET /api/devices</code>.
        </p>

        {error && (
          <div style={{ background: "#fee2e2", color: "#b91c1c", padding: "8px 12px", borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 }}>Device ID</label>
            <input name="deviceId" placeholder="e.g. turbine-005" value={form.deviceId} onChange={handleChange} style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 }}>Sensor Type</label>
              <select name="sensorType" value={form.sensorType} onChange={handleChange} style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}>
                <option value="Temperature">Temperature</option>
                <option value="Humidity">Humidity</option>
                <option value="Pressure">Pressure</option>
                <option value="Vibration">Vibration</option>
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 }}>Unit</label>
              <input name="unit" value={form.unit} onChange={handleChange} style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }} />
            </div>
          </div>

          <div style={{ marginBottom: 18 }}>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 }}>Initial Reading Value</label>
            <input type="number" step="any" name="value" value={form.value} onChange={handleChange} style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }} />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button type="button" onClick={onClose} style={{ padding: "9px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#f8fafc", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
            <button type="submit" disabled={submitting} style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#2563eb", color: "#ffffff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              {submitting ? "Sending..." : "Submit Telemetry"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}