import { http, unwrapResult } from "@repo/utils";

const BASE = "/ms/monitor/tshark";
const unwrap = <T>(response: any): T => unwrapResult<T>(response);

export interface TsharkRuntimeStatus {
  state: "CHECKING" | "MISSING" | "DOWNLOADING" | "EXTRACTING" | "READY" | "FAILED";
  progress: number;
  message: string;
  ready: boolean;
  captureReady: boolean;
  binPath: string;
  version: string;
  source: string;
  updatedAt: number;
}

export const checkTshark = () => http().get(`${BASE}/check`).then(r => unwrap<boolean>(r));
export const getTsharkStatus = () => http().get(`${BASE}/status`).then(r => unwrap<TsharkRuntimeStatus>(r));
export const installTshark = () => http().post(`${BASE}/install`).then(r => unwrap<TsharkRuntimeStatus>(r));
export const openTsharkInstallStream = (options: Record<string, any> = {}) =>
  http().get(`${BASE}/install/stream`).sse<any>({ reconnect: true, ...options });
export const getTsharkInterfaces = () => http().get(`${BASE}/interfaces`).then(r => unwrap<string[]>(r));
export const startTsharkCapture = (data: any) =>
  http().post(`${BASE}/capture`).data(data).then(r => unwrap<any>(r));
export const stopTsharkCapture = (id: number) =>
  http().post(`${BASE}/capture/${id}/stop`).then(r => unwrap<any>(r));
export const delTsharkSession = (id: number) =>
  http().delete(`${BASE}/sessions/${id}`).then(r => unwrap<any>(r));
export const getTsharkSessions = (page = 1, size = 10, source = "") =>
  http().get(`${BASE}/sessions?page=${page}&size=${size}${source ? `&source=${encodeURIComponent(source)}` : ""}`)
    .then(r => unwrap<any>(r));
export const importTsharkPcap = (file: File, name = "") => {
  const form = new FormData();
  form.append("file", file, file.name);
  if (name) form.append("name", name);
  return http().post(`${BASE}/pcap/import`).data(form).then(r => unwrap<any>(r));
};
export const uploadTsharkTlsKeylog = (sessionId: number, file: File) => {
  const form = new FormData();
  form.append("file", file, file.name);
  return http().post(`${BASE}/sessions/${sessionId}/tls-keylog`).data(form).then(r => unwrap<any>(r));
};
export const getTsharkPackets = (sessionId: number, page = 1, size = 20, keyword = "",
  startTime = "", endTime = "") =>
  http().get(`${BASE}/sessions/${sessionId}/packets?page=${page}&size=${size}` +
    (keyword ? `&keyword=${encodeURIComponent(keyword)}` : "") +
    (startTime ? `&startTime=${encodeURIComponent(startTime)}` : "") +
    (endTime ? `&endTime=${encodeURIComponent(endTime)}` : ""))
    .then(r => unwrap<any>(r));
export const tsharkPcapUrl = (sessionId: number) => `${BASE}/sessions/${sessionId}/pcap`;
export const pauseTsharkCapture = (id: number) =>
  http().post(`${BASE}/capture/${id}/pause`).then(r => unwrap<any>(r));
export const resumeTsharkCapture = (id: number) =>
  http().post(`${BASE}/capture/${id}/resume`).then(r => unwrap<any>(r));
export const exportTsharkPcap = (sessionId: number, displayFilter = "") =>
  http().get(`${BASE}/sessions/${sessionId}/packets/export` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : ""))
    .then(r => r.data as Blob);
export const followTsharkTcpStream = (sessionId: number, packetId: number) =>
  http().get(`${BASE}/sessions/${sessionId}/packets/${packetId}/stream`).then(r => unwrap<any>(r));
export const cleanupTsharkRetention = () =>
  http().get(`${BASE}/sessions/retention/cleanup`).then(r => unwrap<any>(r));
export const getTsharkPacketDetail = (sessionId: number, id: number) =>
  http().get(`${BASE}/sessions/${sessionId}/packets/${id}`).then(r => unwrap<any>(r));
export const getTsharkHttpTransaction = (sessionId: number, packetId: number) =>
  http().get(`${BASE}/sessions/${sessionId}/packets/${packetId}/http-transaction`).then(r => unwrap<any>(r));
export const getTsharkHandshake = (sessionId: number, packetId: number) =>
  http().get(`${BASE}/sessions/${sessionId}/packets/${packetId}/handshake`).then(r => unwrap<any>(r));
export const openTsharkPacketStream = (sessionId: number, options: Record<string, any> = {}) =>
  http().get(`${BASE}/sessions/${sessionId}/packets/stream`).sse<any>({ reconnect: true, ...options });
export const getTsharkProtocolStats = (sessionId: number, displayFilter = "") =>
  http().get(`${BASE}/sessions/${sessionId}/stats/protocol` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : "")).then(r => unwrap<any[]>(r));
export const getTsharkRestoreCapabilities = () =>
  http().get(`${BASE}/restore/capabilities`)
    .then(r => unwrap<Array<{ protocol: string; priority: number; level: string }>>(r));
export const getTsharkTlsKeylog = () =>
  http().get(`${BASE}/tls/keylog`).then(r => unwrap<{ configured: boolean; enabled: boolean; path: string }>(r));
export const getTsharkTopFlows = (sessionId: number, limit = 10, displayFilter = "") =>
  http().get(`${BASE}/sessions/${sessionId}/stats/top?limit=${limit}` +
    (displayFilter ? `&displayFilter=${encodeURIComponent(displayFilter)}` : "")).then(r => unwrap<any[]>(r));
export const getTsharkTimeline = (sessionId: number, bucketSeconds = 10, displayFilter = "") =>
  http().get(`${BASE}/sessions/${sessionId}/stats/timeline?bucketSeconds=${bucketSeconds}` +
    (displayFilter ? `&displayFilter=${encodeURIComponent(displayFilter)}` : "")).then(r => unwrap<any[]>(r));
export const getTsharkAnomalies = (sessionId: number, displayFilter = "") =>
  http().get(`${BASE}/sessions/${sessionId}/stats/anomalies` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : "")).then(r => unwrap<any[]>(r));
