import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

const WORKFLOW_API_BASE_URL =
  import.meta.env.VITE_WORKFLOW_API_URL || API_BASE_URL;

const createClient = (baseURL) => {
  const client = axios.create({
    baseURL,
    timeout: 10000,
    headers: { "Content-Type": "application/json" },
  });

  client.interceptors.response.use(
    (response) => response.data,
    (error) => {
      const message =
        error.response?.data?.message ||
        error.message ||
        "Network request failed";
      return Promise.reject(new Error(message));
    }
  );

  return client;
};

const apiClient = createClient(API_BASE_URL);
const workflowClient = createClient(WORKFLOW_API_BASE_URL);

// Health & Devices (MongoDB Time-Series API)
export const checkBackendHealth = () => apiClient.get("/");
export const getDevices = () => apiClient.get("/api/devices");

// Telemetry APIs
export const sendTelemetry = ({
  deviceId,
  sensorType,
  value,
  unit,
  timestamp = new Date().toISOString(),
}) =>
  apiClient.post("/api/telemetry", {
    deviceId,
    sensorType,
    value: Number(value),
    unit,
    timestamp,
  });

export const sendTelemetryBatch = (records) =>
  apiClient.post("/api/telemetry/batch", { records });

export const getDeviceTelemetry = (deviceId, limit = 100) =>
  apiClient.get("/api/telemetry", { params: { deviceId, limit } });

export const getTelemetryByTimeRange = (deviceId, startTime, endTime) =>
  apiClient.get("/api/telemetry", {
    params: { deviceId, startTime, endTime },
  });

// Workflow CRUD, Validation & RxJS Compilation
export const saveWorkflow = (workflowPayload) =>
  workflowClient.post("/api/workflows", workflowPayload);

export const getWorkflows = () =>
  workflowClient.get("/api/workflows");

export const getWorkflowById = (workflowId) =>
  workflowClient.get(`/api/workflows/${workflowId}`);

export const updateWorkflow = (workflowId, workflowPayload) =>
  workflowClient.put(`/api/workflows/${workflowId}`, workflowPayload);

export const deleteWorkflow = (workflowId) =>
  workflowClient.delete(`/api/workflows/${workflowId}`);

export const validateWorkflow = (workflowId) =>
  workflowClient.post(`/api/workflows/${workflowId}/validate`);

export const compileWorkflow = (workflowId) =>
  workflowClient.post(`/api/workflows/${workflowId}/compile`);

// Workflow Execution & Event Bus APIs
export const startExecution = (workflowId) =>
  workflowClient.post("/api/executions", { workflowId });

export const listExecutions = () =>
  workflowClient.get("/api/executions");

export const getExecutionById = (executionId) =>
  workflowClient.get(`/api/executions/${executionId}`);

export const stopExecution = (executionId) =>
  workflowClient.post(`/api/executions/${executionId}/stop`);

export const getExecutionLogs = (executionId) =>
  workflowClient.get(`/api/executions/${executionId}/logs`);

export const publishSensorEvent = (eventPayload) =>
  workflowClient.post("/api/events", eventPayload);

// Backwards-compatible alias
export const executeWorkflow = (workflowId) => startExecution(workflowId);

export default apiClient;