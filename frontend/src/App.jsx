import React, { useCallback, useEffect, useMemo, useState } from "react";
import Dashboard from "./pages/Dashboard";
import RuleBuilder from "./pages/RuleBuilder";
import Alerts from "./pages/Alerts";
import TelemetryChart from "./components/TelemetryChart";
import DeviceCard from "./components/DeviceCard";
import DeviceFilterBar from "./components/DeviceFilterBar";
import DeviceRegistrationModal from "./components/DeviceRegistrationModal";
import { checkBackendHealth, getDevices, sendTelemetry } from "./services/api";
import { socket, connectSocket, disconnectSocket } from "./services/socket";

const FALLBACK_DEVICES = [
  { name: "turbine-001", deviceId: "turbine-001", sensorType: "Temperature", type: "Temperature", value: 82.4, unit: "°C", status: "online" },
  { name: "storage-002", deviceId: "storage-002", sensorType: "Humidity", type: "Humidity", value: 64.0, unit: "%", status: "online" },
  { name: "pipeline-003", deviceId: "pipeline-003", sensorType: "Pressure", type: "Pressure", value: 8.2, unit: "bar", status: "offline" },
  { name: "motor-004", deviceId: "motor-004", sensorType: "Vibration", type: "Vibration", value: 5.6, unit: "mm/s", status: "online" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [apiOnline, setApiOnline] = useState(false);

  const [devices, setDevices] = useState(FALLBACK_DEVICES);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await getDevices();
      const rows = Array.isArray(res?.data) ? res.data : [];
      if (rows.length > 0) {
        setDevices(
          rows.map((d) => ({
            name: d.deviceId,
            deviceId: d.deviceId,
            sensorType: d.sensorType || "Sensor",
            type: d.sensorType || "Sensor",
            value: Number(d.value ?? d.latestValue ?? 0),
            unit: d.unit || "",
            status: (d.status || "offline").toLowerCase(),
          }))
        );
      }
    } catch {
      // Keep fallback devices when backend is offline
    }
  }, []);

  useEffect(() => {
    checkBackendHealth()
      .then(() => {
        setApiOnline(true);
        refreshDevices();
      })
      .catch(() => setApiOnline(false));
  }, [refreshDevices]);
useEffect(() => {
  connectSocket();

  const handleTelemetryUpdate = (payload) => {
    const records = Array.isArray(payload) ? payload : [payload];

    console.log("Live telemetry received:", records);

    setDevices((previousDevices) => {
      const updatedDevices = [...previousDevices];

      records.forEach((record) => {
        const existingIndex = updatedDevices.findIndex(
          (device) => device.deviceId === record.deviceId
        );

        const updatedDevice = {
          name: record.deviceId,
          deviceId: record.deviceId,
          sensorType: record.sensorType,
          type: record.sensorType,
          value: Number(record.value),
          unit: record.unit,
          status: "online",
        };

        if (existingIndex >= 0) {
          updatedDevices[existingIndex] = updatedDevice;
        } else {
          updatedDevices.unshift(updatedDevice);
        }
      });

      return updatedDevices;
    });
  };

  socket.on("telemetry:update", handleTelemetryUpdate);

  return () => {
    socket.off("telemetry:update", handleTelemetryUpdate);
    disconnectSocket();
  };
}, []);
  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((dev) => {
      const matchesQuery =
        !q ||
        dev.deviceId.toLowerCase().includes(q) ||
        dev.type.toLowerCase().includes(q);
      const matchesType =
        selectedType === "All" ||
        dev.type.toLowerCase() === selectedType.toLowerCase();
      const matchesStatus =
        selectedStatus === "All" ||
        dev.status.toLowerCase() === selectedStatus.toLowerCase();
      return matchesQuery && matchesType && matchesStatus;
    });
  }, [devices, searchQuery, selectedType, selectedStatus]);

  const handleRegisterTelemetry = async (telemetryRecord) => {
    if (apiOnline) {
      await sendTelemetry(telemetryRecord);
      await refreshDevices();
      return;
    }

    setDevices((prev) => [
      {
        name: telemetryRecord.deviceId,
        deviceId: telemetryRecord.deviceId,
        sensorType: telemetryRecord.sensorType,
        type: telemetryRecord.sensorType,
        value: telemetryRecord.value,
        unit: telemetryRecord.unit,
        status: "online",
      },
      ...prev.filter((d) => d.deviceId !== telemetryRecord.deviceId),
    ]);
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f4f6fa", fontFamily: '"Segoe UI", Arial, sans-serif' }}>
      <nav style={{
        background: "#0f172a",
        color: "#f8fafc",
        padding: "12px 26px",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 12,
        borderBottom: "1px solid #1e293b",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 18, letterSpacing: 0.4, color: "#38bdf8" }}>
            NexusFlow
          </strong>
          <div style={{ display: "flex", gap: 8 }}>
            {[
              { id: "dashboard", label: "Dashboard & Live Charts" },
              { id: "rules", label: "Visual Rule Engine" },
              { id: "alerts", label: "Alerts Console" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "none",
                  background: activeTab === tab.id ? "#2563eb" : "transparent",
                  color: activeTab === tab.id ? "#ffffff" : "#cbd5e1",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <span style={{
          padding: "5px 12px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          background: apiOnline ? "#064e3b" : "#451a03",
          color: apiOnline ? "#6ee7b7" : "#fcd34d",
        }}>
          ● {apiOnline ? "Backend API Connected" : "Live Simulation Mode"}
        </span>
      </nav>

      {activeTab === "dashboard" && (
        <div>
          <Dashboard />
          <section style={{ padding: "0 32px 28px" }}>
            <TelemetryChart devices={devices} />
          </section>
          <section style={{ padding: "0 32px 36px" }}>
            <DeviceFilterBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedType={selectedType}
              onTypeChange={setSelectedType}
              selectedStatus={selectedStatus}
              onStatusChange={setSelectedStatus}
              totalMatched={filteredDevices.length}
              onOpenRegister={() => setIsRegisterOpen(true)}
            />
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 16,
            }}>
              {filteredDevices.map((dev) => (
                <DeviceCard key={dev.deviceId} {...dev} />
              ))}
            </div>
          </section>
        </div>
      )}

      {activeTab === "rules" && <RuleBuilder />}
      {activeTab === "alerts" && <Alerts />}

      <DeviceRegistrationModal
        isOpen={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        onRegister={handleRegisterTelemetry}
      />
    </div>
  );
}