/**
 * 软件安装进度帧的纯逻辑归一。
 */
export const INSTALL_MODULE = "software";
export const INSTALL_EVENT = "install-progress";
export const INSTALL_TASK_PREFIX = "software:";

const STATUS_INSTALLED = 2;
const STATUS_UNINSTALLED = 5;

export interface InstallProgressFrame {
  recordId: string;
  taskId: string;
  softwareId: string;
  userId: string;
  deviceId: string;
  operation: string;
  operationText: string;
  title: string;
  statusCode: number;
  statusText: string;
  progress: number;
  message: string;
  finished: boolean;
  success: boolean;
}

const OPERATION_LABELS: Record<string, string> = {
  install: "安装",
  uninstall: "卸载",
  upgrade: "升级",
  update: "升级",
  rollback: "回滚",
};

function normalizeOperation(raw: unknown): string {
  const op = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return op === "update" ? "upgrade" : op || "install";
}

function normalizeProgress(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
}

export function parseInstallProgress(raw: unknown): InstallProgressFrame | null {
  if (!raw || typeof raw !== "object") return null;
  const message = raw as Record<string, unknown>;
  const data = message.data && typeof message.data === "object"
    ? message.data as Record<string, unknown> : message;
  const recordId = firstText(data.recordId, data.dataId, message.dataId);
  if (!recordId) return null;
  const softwareId = firstText(data.softwareId, "");
  const operation = normalizeOperation(data.operation);
  const operationText = OPERATION_LABELS[operation] ?? "操作";
  const statusCode = typeof data.statusCode === "number" ? data.statusCode : -1;
  const progress = normalizeProgress(data.progress ?? data.percentage);
  const finished = typeof data.finished === "boolean"
    ? data.finished
    : statusCode === STATUS_INSTALLED || statusCode === STATUS_UNINSTALLED || statusCode === 3 || statusCode === 7;
  const success = finished && (statusCode === STATUS_INSTALLED || statusCode === STATUS_UNINSTALLED);
  return {
    recordId,
    taskId: INSTALL_TASK_PREFIX + recordId,
    softwareId,
    userId: firstText(data.userId, ""),
    deviceId: firstText(data.deviceId, ""),
    operation,
    operationText,
    title: softwareId ? `${operationText} ${softwareId}` : operationText,
    statusCode,
    statusText: firstText(data.statusText, ""),
    progress,
    message: firstText(data.message, ""),
    finished,
    success,
  };
}

export function frameFingerprint(frame: InstallProgressFrame): string {
  return [frame.recordId, frame.statusCode, frame.progress, frame.finished ? 1 : 0,
    frame.success ? 1 : 0, frame.statusText, frame.message].join("\u0001");
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}
