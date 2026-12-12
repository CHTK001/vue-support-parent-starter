/**
 * 链路标识解析：与后端 `MemoryLoggerEventStore.effectiveTraceId` 同口径——
 * OpenTelemetry > SkyWalking > Logger 自有 traceId。
 *
 * 后端 `query(traceId)` 与 `traces` 聚合都按 effectiveTraceId 命中，
 * 前端展示与跳转也必须走同一顺序，否则 OTel 链路在检索页点「查看链路」
 * 会用 Logger 自有 traceId 去查、查不到，或反之。
 */
import type { LoggerEvent } from "../api/logger";

/** 事件的有效链路标识（OTel 优先）；都没有返回空串 */
export function effectiveTraceId(event: LoggerEvent | null | undefined): string {
  if (!event) return "";
  const otel = String(event.otelTraceId ?? "").trim();
  if (otel) return otel;
  const sw = String(event.skywalkingTraceId ?? "").trim();
  if (sw) return sw;
  return String(event.traceId ?? "").trim();
}

/** 事件的标识来源文案（与后端 accumulateTrace 的 provider 口径一致） */
export function traceProviderOf(event: LoggerEvent | null | undefined): "opentelemetry" | "skywalking" | "logger" | "" {
  if (!event) return "";
  if (String(event.otelTraceId ?? "").trim()) return "opentelemetry";
  if (String(event.skywalkingTraceId ?? "").trim()) return "skywalking";
  if (String(event.traceId ?? "").trim()) return "logger";
  return "";
}

/** 摘要行的链路来源（后端已按 effectiveTraceId 聚合，traceProvider 字段为权威） */
export function summaryProvider(summary: { traceProvider?: string } | null | undefined): string {
  return String(summary?.traceProvider ?? "").trim().toLowerCase();
}
