# NexusFlow Frontend Guide & Architecture

## Overview
The NexusFlow frontend is built with **React 19**, **Vite**, **React Flow (`@xyflow/react`)**, **Chart.js (`react-chartjs-2`)**, and **Axios**. It provides three core views for monitoring IoT devices, authoring visual automation rules, and tracking execution alerts.

## Key Modules (`src/`)
- **`App.jsx`**: Top-level navigation shell switching between Dashboard, Rule Builder, and Alerts, with dynamic device hydration via `GET /api/devices`.
- **`services/api.js`**: Centralized Axios client for telemetry, device discovery, workflow CRUD, validation/compilation, execution lifecycle, and durable event publishing.
- **`pages/Dashboard.jsx`**: Real-time IoT device overview paired with `DeviceCard.jsx`, `DeviceFilterBar.jsx`, `TelemetryChart.jsx`, and `DeviceRegistrationModal.jsx`.
- **`pages/RuleBuilder.jsx`**: Interactive React Flow canvas supporting `trigger`, `condition` (`true`/`false` source handles), and `action` nodes, pre-save graph validation, BFS path simulation (`Simulate Path`), workflow compilation, and non-overlapping execution status polling.
- **`pages/Alerts.jsx`**: Live alert console for reviewing triggered workflow notifications and severity levels.
- **`components/WorkflowExecutionPanel.jsx`**: Controls for saving, compiling, starting, stopping, and inspecting workflow execution logs.

## Backend API Integration (`http://localhost:5000`)
- `GET /api/devices` — Dynamic device listing for Dashboard and Telemetry filters.
- `GET /api/telemetry` & `POST /api/telemetry` — Live MongoDB Time-Series history and telemetry ingestion (gracefully falls back to Simulation Mode when offline).
- `POST / GET / PUT /api/workflows` & `POST /api/workflows/:id/compile` — Persist and compile React Flow graphs.
- `POST /api/executions`, `GET /api/executions/:id`, `POST /api/executions/:id/stop`, `GET /api/executions/:id/logs` — Execution lifecycle and log polling.
- `POST /api/events` — Durable sensor event ingestion.

## Local Development
```bash
cd frontend
npm install
npm run dev