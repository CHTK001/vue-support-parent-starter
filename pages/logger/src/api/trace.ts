import { loggerHttp } from "./http";

export interface SpanRef {
  traceId: string;
  parentSegmentId: string;
  parentSpanId: string;
  type: string;
}

export interface TraceSpan {
  traceId: string;
  segmentId: string;
  spanId: string;
  parentSpanId?: string | null;
  serviceName: string;
  instanceName: string;
  endpointName: string;
  layer: string;
  type: string;
  component: string;
  peer: string;
  startTime: number;
  endTime: number;
  durationMs: number;
  error: boolean;
  tags?: Array<{ key: string; value: string }>;
  logs?: Array<{ time: number; tags: Array<{ key: string; value: string }> }>;
  refs?: SpanRef[];
}

export interface BackendTrace {
  traceId: string;
  durationMs: number;
  startTime: number;
  endTime: number;
  spans: TraceSpan[];
}

export interface SpanResult {
  available: boolean;
  message: string;
  trace?: BackendTrace | null;
  /** 引擎模式（agent/remote）；remote 表示已外发，本地恒为空 */
  mode?: string | null;
  /** 后端地址（别透出外发 endpoint），remote 时可能是实际接收端地址 */
  endpoint?: string | null;
  /** 引擎原始状态消息 */
  engineMessage?: string | null;
}

/** 名称来自宿主当前安装的 OtnlEngine SPI，不在前端内置供应商清单。 */
export function fetchTraceProviders(signal?: AbortSignal): Promise<string[]> {
  // 目录探测失败由面板展示并允许重试，不再弹全局 toast（旧后端可能尚无该端点）。
  return loggerHttp.get("/trace/providers", undefined, signal, true);
}

export function fetchTraceSpans(provider: string, traceId: string, signal?: AbortSignal): Promise<SpanResult> {
  return loggerHttp.get("/trace/spans", { provider, traceId }, signal);
}

export interface MethodDiagnosticRequest {
  projectId: number;
  className: string;
  methodName: string;
  maxSamples: number;
  timeoutSeconds: number;
  telnetPort: number;
}

export interface MethodDiagnosticResult {
  success: boolean;
  message: string;
  output: string;
}

export function fetchDiagnosticProviders(signal?: AbortSignal): Promise<string[]> {
  return loggerHttp.get("/trace/diagnostics", undefined, signal, true);
}

export function diagnoseMethod(provider: string, request: MethodDiagnosticRequest, signal?: AbortSignal): Promise<MethodDiagnosticResult> {
  return loggerHttp.post(`/trace/diagnostics?provider=${encodeURIComponent(provider)}`, request, signal);
}
