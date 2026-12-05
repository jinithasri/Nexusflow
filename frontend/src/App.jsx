import React, { useEffect, useMemo, useState } from "react";
import Dashboard from "./pages/Dashboard";
import RuleBuilder from "./pages/RuleBuilder";
import Alerts from "./pages/Alerts";
import TelemetryChart from "./components/TelemetryChart";
import DeviceCard from "./components/DeviceCard";
import DeviceFilterBar from "./components/DeviceFilterBar";
import DeviceRegistrationModal from "./components/DeviceRegistrationModal";
import { checkBackendHealth, sendTelemetry } from "./services/api";

const INITIAL_DEVICES = [
  { name: "Turbine Sensor A1", deviceId: "turbine-001", type: "Temperature", value: 82.4, unit: "°C", status: "online", location: "Production Floor" },
  { name: "Storage Humidity B2", deviceId: "storage-002", type: "Humidity", value: 64.0, unit: "%", status: "online", location: "Storage Room" },
  { name: "Pipeline Pressure C3", deviceId: "pipeline-003", type: "Pressure", value: 8.2, unit: "bar", status: "offline", location: "Pipeline Unit" },
  { name: "Motor Vibration D4", deviceId: "motor-004", type: "Vibration", value: 5.6, unit: "mm/s", status: "online", location: "Motor Section" },
];

const UNIT_BY_TYPE = {
  Temperature: "°C",
  Humidity: "%",
  Pressure: "bar",
  Vibration: "mm/s",
};

export default function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [apiOnline, setApiOnline] = useState(false);

  const [devices, setDevices] = useState(INITIAL_DEVICES);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);

  useEffect(() => {
    checkBackendHealth()
      .then(() => setApiOnline(true))
      .catch(() => setApiOnline(false));
  }, []);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((dev) => {
      const matchesQuery =
        !q ||
        dev.deviceId.toLowerCase().includes(q) ||
        dev.name.toLowerCase().includes(q) ||
        (dev.location || "").toLowerCase().includes(q);
      const matchesType = selectedType === "All" || dev.type === selectedType;
      const matchesStatus =
        selectedStatus === "All" ||
        dev.status.toLowerCase() === selectedStatus.toLowerCase();
      return matchesQuery && matchesType && matchesStatus;
    });
  }, [devices, searchQuery, selectedType, selectedStatus]);

  const handleRegisterDevice = async (newDevice) => {
    const unit = UNIT_BY_TYPE[newDevice.deviceType] || "";
    const defaultValue = newDevice.deviceType === "Temperature" ? 28.5 : 50.0;
    const cardItem = {
      name: newDevice.deviceName,
      deviceId: newDevice.deviceId,
      type: newDevice.deviceType,
      value: defaultValue,
      unit,
      status: newDevice.status,
      location: newDevice.location,
    };

    setDevices((prev) => [cardItem, ...prev]);

    if (apiOnline) {
      try {
        await sendTelemetry({
          deviceId: cardItem.deviceId,
          sensorType: cardItem.type,
          value: cardItem.value,
          unit: cardItem.unit,
        });
      } catch {
        // Keep device visible in UI even if backend telemetry call fails
      }
    }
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
            <TelemetryChart initialSensor="temperature" />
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
        onRegister={handleRegisterDevice}
      />
    </div>
  );
}