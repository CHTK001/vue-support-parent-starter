<script setup lang="ts">
/**
 * 日志事件详情面板：完整字段（时间/级别/应用/实例/线程/Logger/TraceId）+ 消息 / 堆栈 / MDC。
 *
 * 链路追踪详情渲染共用本组件：
 * - 树表「事件行展开详情」（TraceView 的详情行，横跨整行渲染）；
 * - 时间轴行 / 流程图节点点击后的右侧抽屉详情。
 *
 * event 为空时渲染占位空态（流程图尚未选中节点的场景）。
 */
import LevelTag from "./LevelTag.vue";
import CopyButton from "./CopyButton.vue";
import { formatTs } from "../utils/format";
import { effectiveTraceId, traceProviderOf } from "../utils/traceId";
import type { LoggerEvent } from "../api/logger";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";

const props = defineProps<{
  /** 事件本体；空时渲染占位 */
  event?: LoggerEvent | null;
  /** 所属链路 id（展示用；缺省回落事件自身 traceId） */
  traceId?: string;
  /** 相对链路首条事件的偏移（毫秒）；未提供不渲染 */
  relativeMs?: number;
  /** 与链路内上一条事件的间隔（毫秒）；未提供不渲染 */
  gapMs?: number | null;
  /** 提供时在标识行渲染「查看链路」入口（检索/控制台页用；链路页本身不传） */
  onOpenTrace?: (traceId: string) => void;
}>();

/** 相对 / 间隔毫秒 → 人类可读（<=1s 显示毫秒，否则秒，保留两位） */
function msLabel(value?: number | null): string {
  const v = Number(value ?? 0);
  if (!Number.isFinite(v)) return "-";
  if (Math.abs(v) < 1000) return `${Math.round(v)}ms`;
  return `${(v / 1000).toFixed(2)}s`;
}

/** MDC 键值对（详情展示用） */
function mdcEntries(event?: LoggerEvent | null): Array<[string, string]> {
  const mdc = event?.mdc;
  if (!mdc || typeof mdc !== "object") return [];
  return Object.entries(mdc).map(([key, value]) => [key, value == null ? "" : String(value)]);
}
</script>

<template>
  <div v-if="event" class="event-detail">
    <div class="detail-grid">
      <div class="detail-item">
        <span class="detail-label">时间</span>
        <span>{{ formatTs(event.ts, true) }}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">级别</span>
        <LevelTag :level="event.level" />
      </div>
      <div class="detail-item">
        <span class="detail-label">应用</span>
        <span>{{ event.app || "-" }}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">实例</span>
        <span>{{ event.instance || "-" }}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">线程</span>
        <span>{{ event.thread || "-" }}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Logger</span>
        <span class="mono">{{ event.logger || "-" }}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Logger Trace ID</span>
        <span class="mono">{{ traceId || event.traceId || "-" }}</span>
        <CopyButton v-if="traceId || event.traceId" :text="String(traceId || event.traceId || '')" label="Trace ID" />
      </div>
      <div v-if="event.skywalkingTraceId" class="detail-item">
        <span class="detail-label">SkyWalking Trace ID</span>
        <span class="mono">{{ event.skywalkingTraceId }}</span>
        <CopyButton :text="String(event.skywalkingTraceId)" label="SkyWalking Trace ID" />
      </div>
      <div v-if="event.skywalkingSegmentId" class="detail-item">
        <span class="detail-label">SkyWalking Segment ID</span>
        <span class="mono">{{ event.skywalkingSegmentId }}</span>
      </div>
      <div v-if="event.skywalkingSpanId != null" class="detail-item">
        <span class="detail-label">SkyWalking Span ID</span>
        <span class="mono">{{ event.skywalkingSpanId }}</span>
      </div>
      <div v-if="event.otelTraceId" class="detail-item">
        <span class="detail-label">OTel Trace ID</span>
        <span class="mono">{{ event.otelTraceId }}</span>
        <CopyButton :text="String(event.otelTraceId)" label="OTel Trace ID" />
      </div>
      <div v-if="event.otelSpanId" class="detail-item">
        <span class="detail-label">OTel Span ID</span>
        <span class="mono">{{ event.otelSpanId }}</span>
      </div>
      <button
        v-if="onOpenTrace && effectiveTraceId(event)"
        type="button"
        class="detail-trace-link"
        :title="`查看链路（${traceProviderOf(event) || 'logger'}）`"
        @click="onOpenTrace(effectiveTraceId(event))"
      >
        查看链路 →
      </button>
      <div v-if="relativeMs !== undefined" class="detail-item">
        <span class="detail-label">相对首条</span>
        <span class="mono">+{{ msLabel(relativeMs) }}</span>
      </div>
      <div v-if="gapMs !== undefined && gapMs !== null" class="detail-item">
        <span class="detail-label">距上一条</span>
        <span class="mono">+{{ msLabel(gapMs) }}</span>
      </div>
    </div>
    <div class="detail-block">
      <span class="detail-label">消息</span>
      <pre class="detail-pre">{{ event.message || "-" }}</pre>
    </div>
    <div v-if="event.stacktrace" class="detail-block">
      <span class="detail-label">堆栈</span>
      <pre class="detail-pre detail-stack">{{ event.stacktrace }}</pre>
    </div>
    <div v-if="mdcEntries(event).length > 0" class="detail-block">
      <span class="detail-label">MDC</span>
      <div class="mdc-chips">
        <ReTag v-for="pair in mdcEntries(event)" :key="pair[0]" size="small" effect="plain" class="mdc-chip">
          {{ pair[0] }}={{ pair[1] }}
        </ReTag>
      </div>
    </div>
  </div>
  <ReEmpty v-else layout="el" description="点击流程图节点查看事件详情" :image-size="60" />
</template>

<style scoped>
/* 详情容器：树表场景由页面 :deep 追加左缩进体现层级，这里只给基础内距 */
.event-detail {
  padding: 6px 10px;
}

.detail-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 24px;
  margin-bottom: 8px;
}

.detail-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-primary);
}

.detail-label {
  font-size: 12px;
  color: var(--text-muted);
}

.detail-label::after {
  content: ":";
}

.mono {
  font-family: var(--font-mono);
}

.detail-block {
  margin-bottom: 8px;
}

.detail-pre {
  margin: 4px 0 0;
  padding: 8px 10px;
  background: var(--bg-sunken);
  border-radius: 6px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow: auto;
}

.detail-stack {
  color: var(--log-level-error);
}

.mdc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.mdc-chip {
  font-family: var(--font-mono);
}

.detail-trace-link {
  margin-top: 8px;
  padding: 2px 10px;
  border: 1px solid var(--border-light);
  border-radius: 999px;
  background: var(--bg-card);
  color: var(--brand-500);
  font-size: 12px;
  cursor: pointer;
}

.detail-trace-link:hover {
  background: var(--brand-50);
}
</style>
