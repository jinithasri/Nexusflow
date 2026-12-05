import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import { Line } from "react-chartjs-2";
import { getDeviceTelemetry, sendTelemetry } from "../services/api";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const SENSOR_CONFIG = {
  temperature: {
    label: "Temperature",
    deviceId: "turbine-001",
    unit: "°C",
    base: 72,
    threshold: 80,
    color: "#2563eb",
    fill: "rgba(37, 99, 235, 0.12)",
  },
  humidity: {
    label: "Humidity",
    deviceId: "storage-002",
    unit: "%",
    base: 62,
    threshold: 75,
    color: "#0891b2",
    fill: "rgba(8, 145, 178, 0.12)",
  },
  pressure: {
    label: "Pressure",
    deviceId: "pipeline-003",
    unit: "bar",
    base: 8.5,
    threshold: 10.5,
    color: "#7c3aed",
    fill: "rgba(124, 58, 237, 0.12)",
  },
  vibration: {
    label: "Vibration",
    deviceId: "motor-004",
    unit: "mm/s",
    base: 4.8,
    threshold: 6.5,
    color: "#d97706",
    fill: "rgba(217, 119, 6, 0.12)",
  },
};

function formatTime(dateInput) {
  return new Date(dateInput).toLocaleTimeString([], {
    hour12: false,
    minute: "2-digit",
    second: "2-digit",
  });
}

function createInitialSeries(base) {
  const now = Date.now();
  return Array.from({ length: 12 }, (_, idx) => {
    const jitter = Number(((Math.random() - 0.5) * 3).toFixed(1));
    return {
      time: formatTime(now - (11 - idx) * 2000),
      value: Number((base + jitter).toFixed(1)),
    };
  });
}

export default function TelemetryChart({ initialSensor = "temperature" }) {
  const [sensorType, setSensorType] = useState(initialSensor);
  const [isStreaming, setIsStreaming] = useState(true);
  const [dataSource, setDataSource] = useState("simulated");
  const [loading, setLoading] = useState(false);
  const [readings, setReadings] = useState(() =>
    createInitialSeries(SENSOR_CONFIG[initialSensor].base)
  );

  const config = SENSOR_CONFIG[sensorType];

  const loadLiveHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getDeviceTelemetry(config.deviceId, 20);
      const rows = Array.isArray(res?.data) ? res.data : [];
      if (rows.length > 0) {
        const mapped = rows
          .slice()
          .reverse()
          .map((item) => ({
            time: formatTime(item.timestamp || Date.now()),
            value: Number(item.value),
          }));
        setReadings(mapped);
        setDataSource("live");
      } else {
        setReadings(createInitialSeries(config.base));
        setDataSource("simulated");
      }
    } catch {
      setReadings(createInitialSeries(config.base));
      setDataSource("simulated");
    } finally {
      setLoading(false);
    }
  }, [config.deviceId, config.base]);

  useEffect(() => {
    loadLiveHistory();
  }, [loadLiveHistory]);

  useEffect(() => {
    if (!isStreaming) return undefined;
    const timer = setInterval(() => {
      if (dataSource === "live") {
        loadLiveHistory();
        return;
      }
      const nextTime = formatTime(Date.now());
      const delta = (Math.random() - 0.45) * (sensorType === "temperature" ? 4 : 1.2);
      setReadings((prev) => {
        const lastVal = prev[prev.length - 1]?.value ?? config.base;
        const nextVal = Number(Math.max(0, lastVal + delta).toFixed(1));
        return [...prev.slice(-14), { time: nextTime, value: nextVal }];
      });
    }, dataSource === "live" ? 5000 : 2000);

    return () => clearInterval(timer);
  }, [isStreaming, dataSource, sensorType, config.base, loadLiveHistory]);

  const triggerSpike = async () => {
    const spikeValue = Number((config.threshold + 6.4).toFixed(1));
    setReadings((prev) => [
      ...prev.slice(-14),
      { time: formatTime(Date.now()), value: spikeValue },
    ]);

    if (dataSource === "live") {
      try {
        await sendTelemetry({
          deviceId: config.deviceId,
          sensorType: config.label,
          value: spikeValue,
          unit: config.unit,
        });
      } catch {
        // Keep local spike visible if backend write fails
      }
    }
  };

  const stats = useMemo(() => {
    const values = readings.map((r) => r.value);
    const current = values[values.length - 1] ?? 0;
    const min = values.length ? Math.min(...values) : 0;
    const max = values.length ? Math.max(...values) : 0;
    const avg = values.length
      ? (values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(1)
      : "0.0";
    return { current, min, max, avg, breached: current >= config.threshold };
  }, [readings, config.threshold]);

  const chartData = {
    labels: readings.map((r) => r.time),
    datasets: [
      {
        label: `${config.label} (${config.unit})`,
        data: readings.map((r) => r.value),
        borderColor: stats.breached ? "#dc2626" : config.color,
        backgroundColor: stats.breached ? "rgba(220, 38, 38, 0.14)" : config.fill,
        borderWidth: 2.5,
        pointRadius: 3.5,
        tension: 0.35,
        fill: true,
      },
      {
        label: `Alert Threshold (${config.threshold} ${config.unit})`,
        data: readings.map(() => config.threshold),
        borderColor: "#ef4444",
        borderDash: [6, 6],
        borderWidth: 1.5,
        pointRadius: 0,
        fill: false,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    plugins: { legend: { position: "top" } },
    scales: {
      y: { grid: { color: "#e2e8f0" } },
      x: { grid: { display: false } },
    },
  };

  return (
    <section className="nf-chart-card">
      <style>{`
        .nf-chart-card {
          background: #ffffff;
          border: 1px solid #dbe3ef;
          border-radius: 14px;
          padding: 20px;
          font-family: "Segoe UI", Arial, sans-serif;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.05);
        }
        .nf-chart-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 16px;
        }
        .nf-chart-top h2 { margin: 0 0 6px; font-size: 18px; color: #0f172a; }
        .nf-chart-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: #64748b; }
        .nf-source-badge {
          padding: 3px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 700;
        }
        .nf-source-live { background: #dcfce7; color: #15803d; }
        .nf-source-sim { background: #fef3c7; color: #b45309; }
        .nf-chart-controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .nf-chart-controls select, .nf-chart-btn {
          padding: 7px 12px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .nf-chart-btn-spike {
          background: #fee2e2;
          color: #b91c1c;
          border-color: #fecaca;
        }
        .nf-stats-row {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin-bottom: 18px;
        }
        .nf-stat-box {
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          padding: 10px 14px;
        }
        .nf-stat-box span { display: block; font-size: 11px; color: #64748b; font-weight: 600; }
        .nf-stat-box strong { font-size: 18px; color: #0f172a; }
        .nf-chart-canvas { height: 300px; }
        @media (max-width: 700px) {
          .nf-stats-row { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      <div className="nf-chart-top">
        <div>
          <h2>Live Telemetry Stream — {config.deviceId}</h2>
          <div className="nf-chart-meta">
            <span
              className={`nf-source-badge ${
                dataSource === "live" ? "nf-source-live" : "nf-source-sim"
              }`}
            >
              ● {dataSource === "live" ? "LIVE MONGODB" : "SIMULATION MODE"}
            </span>
            <span>
              Status:{" "}
              <strong style={{ color: stats.breached ? "#dc2626" : "#15803d" }}>
                {stats.breached ? "THRESHOLD BREACHED" : "NORMAL"}
              </strong>
            </span>
          </div>
        </div>

        <div className="nf-chart-controls">
          <select value={sensorType} onChange={(e) => setSensorType(e.target.value)}>
            {Object.entries(SENSOR_CONFIG).map(([key, item]) => (
              <option key={key} value={key}>
                {item.label} ({item.deviceId})
              </option>
            ))}
          </select>

          <button className="nf-chart-btn" onClick={loadLiveHistory} disabled={loading}>
            {loading ? "Syncing..." : "Sync Backend"}
          </button>

          <button
            className="nf-chart-btn"
            onClick={() => setIsStreaming((prev) => !prev)}
          >
            {isStreaming ? "Pause Stream" : "Resume Stream"}
          </button>

          <button className="nf-chart-btn nf-chart-btn-spike" onClick={triggerSpike}>
            Simulate Spike
          </button>
        </div>
      </div>

      <div className="nf-stats-row">
        <div className="nf-stat-box">
          <span>CURRENT</span>
          <strong style={{ color: stats.breached ? "#dc2626" : "#0f172a" }}>
            {stats.current} {config.unit}
          </strong>
        </div>
        <div className="nf-stat-box">
          <span>MIN</span>
          <strong>{stats.min} {config.unit}</strong>
        </div>
        <div className="nf-stat-box">
          <span>MAX</span>
          <strong>{stats.max} {config.unit}</strong>
        </div>
        <div className="nf-stat-box">
          <span>AVERAGE</span>
          <strong>{stats.avg} {config.unit}</strong>
        </div>
      </div>

      <div className="nf-chart-canvas">
        <Line data={chartData} options={chartOptions} />
      </div>
    </section>
  );
}