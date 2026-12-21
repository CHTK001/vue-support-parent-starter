<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import ReTree from "@repo/ui/re-tree";
import { ReOption } from "@repo/ui/re-kit";
import type { ReTreeItem } from "@repo/ui/re-tree";
import type { LoggerEvent } from "../api/logger";
import { fetchTraceProviders, fetchTraceSpans, type BackendTrace, type TraceSpan } from "../api/trace";
import { buildSpanTree, redactSpanTags, type SpanNode } from "../utils/spanTree";
import CopyButton from "./CopyButton.vue";

/** 单次最多渲染的 Span 数；超出时明确提示，不静默丢数据。 */
const MAX_RENDER_SPANS = 2000;

const props = defineProps<{ loggerTraceId: string; events: LoggerEvent[]; traceProvider?: string }>();
const providers = ref<string[]>([]);
const provider = ref("");
const traceId = ref("");
const providersLoading = ref(false);
const loading = ref(false);
const error = ref("");
const providersError = ref("");
const message = ref("");
const trace = ref<BackendTrace | null>(null);
const selectedSpan = ref<TraceSpan | null>(null);
/** 事件里属于某个链路后端的标识；OpenTelemetry 没有 segment 概念。 */
interface EventTraceIds {
  traceId: string;
  segmentId: string;
  spanId: string;
}

/** 按所选引擎读取事件里的链路标识，不把某个后端的 ID 当成另一个后端的 ID。 */
function eventTraceIds(event: LoggerEvent, providerName: string): EventTraceIds {
  const name = (providerName ?? "").toLowerCase();
  if (name.includes("opentelemetry") || name === "otlp") {
    return {
      traceId: String(event.otelTraceId ?? "").trim(),
      segmentId: "",
      spanId: event.otelSpanId == null ? "" : String(event.otelSpanId).trim(),
    };
  }
  if (name.includes("skywalking")) {
    return {
      traceId: String(event.skywalkingTraceId ?? "").trim(),
      segmentId: String(event.skywalkingSegmentId ?? "").trim(),
      spanId: event.skywalkingSpanId == null ? "" : String(event.skywalkingSpanId).trim(),
    };
  }
  return { traceId: "", segmentId: "", spanId: "" };
}

/** 未选实现时把已安装后端的 id 都列出来，方便直接点选去查 Span。 */
const correlatedIds = computed(() => {
  const names = provider.value ? [provider.value] : providers.value.length ? providers.value : ["skywalking", "opentelemetry"];
  const ids = new Set<string>();
  for (const name of names) {
    for (const event of props.events) {
      const id = eventTraceIds(event, name).traceId;
      if (id) ids.add(id);
    }
  }
  return [...ids];
});
const correlationLabel = computed(() => (provider.value ? `日志记录的 ${provider.value} Trace ID` : "日志记录的链路 Trace ID"));
const allSpans = computed(() => (trace.value?.spans ?? []).filter((span): span is TraceSpan => span != null));
const shownSpans = computed(() => allSpans.value.slice(0, MAX_RENDER_SPANS));
const tree = computed(() => buildSpanTree(shownSpans.value));
const correlatedEvents = computed(() => {
  const span = selectedSpan.value;
  if (!span) return [];
  const name = (provider.value ?? "").toLowerCase();
  const needsSegment = name.includes("skywalking");
  return props.events.filter((event) => {
    const ids = eventTraceIds(event, provider.value);
    if (!ids.traceId || ids.traceId !== String(span.traceId)) return false;
    // SkyWalking 必须 trace + segment + span 三者一致；OpenTelemetry 没有 segment，只比 trace + span。
    if (needsSegment && (!ids.segmentId || ids.segmentId !== String(span.segmentId))) return false;
    if (!needsSegment && ids.segmentId && span.segmentId && ids.segmentId !== String(span.segmentId)) return false;
    return ids.spanId !== "" && span.spanId != null && ids.spanId === String(span.spanId);
  });
});
const redactedTags = computed(() => redactSpanTags(selectedSpan.value?.tags));
const redactedLogs = computed(() => (selectedSpan.value?.logs ?? []).filter((log) => log != null).map((log) => ({
  time: log.time,
  tags: redactSpanTags(log.tags),
})));
let catalogController: AbortController | undefined;
let queryController: AbortController | undefined;
let seq = 0;
let disposed = false;

function cancelQuery(): void {
  seq++;
  queryController?.abort();
  queryController = undefined;
  loading.value = false;
}

watch([provider, traceId], () => {
  cancelQuery();
  trace.value = null;
  selectedSpan.value = null;
  error.value = "";
  message.value = "";
});

async function loadProviders(): Promise<void> {
  catalogController?.abort();
  const controller = new AbortController();
  catalogController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  providersLoading.value = true;
  providersError.value = "";
  try {
    const data = await fetchTraceProviders(controller.signal);
    if (!disposed && catalogController === controller) {
      providers.value = Array.isArray(data) ? data.filter((name): name is string => typeof name === "string" && name.trim() !== "") : [];
      // 优先按摘要的 traceProvider 预选；取不到时回落目录第一个。
      // 旧逻辑 `providers.value.includes(provider.value)` 没判断空串，首挂载时空串必不在列表，
      // 会直接覆盖到第一个——本次把「已选仍在列表」前置，避免已有选择被冲掉。
      const preferred = (props.traceProvider ?? "").trim();
      const preferredHit = providers.value.find((n) => n.toLowerCase() === preferred.toLowerCase());
      if (preferredHit) {
        if (provider.value !== preferredHit) provider.value = preferredHit;
      } else if (!provider.value || !providers.value.includes(provider.value)) {
        provider.value = providers.value[0] ?? "";
      }
      // 按 traceProvider 预填后端 traceId（仅首次/尚未填时），并自动查一次；
      // 已外发的链路 trace 为空时后端会返回 remote 提示，不会误报未采样。
      if (preferred.toLowerCase() === "opentelemetry" && !traceId.value.trim()) {
        const otelId = props.events.map((e) => String((e as LoggerEvent).otelTraceId ?? "").trim()).find(Boolean);
        if (otelId) {
          traceId.value = otelId;
          void nextTick(() => { if (!disposed) void loadSpansNow(); });
        }
      } else if (preferred.toLowerCase() === "skywalking" && !traceId.value.trim()) {
        const swId = props.events.map((e) => String((e as LoggerEvent).skywalkingTraceId ?? "").trim()).find(Boolean);
        if (swId) {
          traceId.value = swId;
          void nextTick(() => { if (!disposed) void loadSpansNow(); });
        }
      }
    }
  } catch (cause) {
    if (!disposed && catalogController === controller) {
      providersError.value = controller.signal.aborted ? "链路实现目录加载超时" : cause instanceof Error ? cause.message : "链路实现目录加载失败";
    }
  } finally {
    window.clearTimeout(timeout);
    if (!disposed && catalogController === controller) providersLoading.value = false;
  }
}

async function loadSpans(): Promise<void> {
  await loadSpansNow();
}

/** 实际查询：预选/自动查询与手动按钮共用，含过期丢弃与超时取消。 */
async function loadSpansNow(): Promise<void> {
  if (!provider.value || !traceId.value.trim()) return;
  cancelQuery();
  const requestSeq = seq;
  const controller = new AbortController();
  queryController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 30000);
  loading.value = true;
  error.value = "";
  message.value = "";
  trace.value = null;
  selectedSpan.value = null;
  try {
    const result = await fetchTraceSpans(provider.value, traceId.value.trim(), controller.signal);
    if (disposed || requestSeq !== seq) return;
    if (!result) {
      error.value = "链路服务返回空结果；日志视图不受影响";
      return;
    }
    message.value = result.message;
    if (result.available) trace.value = result.trace ?? null;
  } catch (cause) {
    if (!disposed && requestSeq === seq) {
      error.value = controller.signal.aborted ? "Span 查询超过 30 秒，已停止等待；日志视图不受影响" : cause instanceof Error ? cause.message : "Span 查询失败";
    }
  } finally {
    window.clearTimeout(timeout);
    if (!disposed && requestSeq === seq) loading.value = false;
  }
}

/** 点日志关联 ID：先回填，再等 provider/ID 的 watcher 清理旧结果后自动查询。 */
function pickTraceId(id: string): void {
  traceId.value = id;
  void nextTick(() => { if (!disposed) void loadSpans(); });
}

function selectSpan(node: ReTreeItem): void {
  selectedSpan.value = asSpanNode(node).span;
}
function asSpanNode(node: unknown): SpanNode { return node as SpanNode; }

onMounted(() => { void loadProviders(); });
onBeforeUnmount(() => {
  disposed = true;
  catalogController?.abort();
  cancelQuery();
});
</script>

<template>
  <section class="span-panel" aria-label="后端真实 Span">
    <p class="span-note">Logger ID：<code>{{ loggerTraceId }}</code>。后端 Trace ID 独立填写；下方关系来自真实 Span，不是日志时序推测。</p>
    <div class="span-query">
      <ReSelect v-model="provider" :loading="providersLoading" placeholder="选择已安装的链路 SPI" aria-label="链路引擎">
        <ReOption v-for="name in providers" :key="name" :label="name" :value="name" />
      </ReSelect>
      <ReInput v-model="traceId" placeholder="后端 Trace ID（非 Logger ID）" aria-label="后端 Trace ID" :maxlength="1024" />
      <ReButton type="primary" :loading="loading" :disabled="!provider || !traceId.trim()" @click="loadSpans">查询 Span</ReButton>
      <ReButton v-if="loading" @click="cancelQuery">停止等待</ReButton>
      <ReButton :disabled="providersLoading" @click="loadProviders">刷新实现</ReButton>
    </div>
    <div v-if="correlatedIds.length" class="span-correlations">
      <span>{{ correlationLabel }}：</span>
      <ReButton v-for="id in correlatedIds" :key="id" text size="small" :title="id" @click="pickTraceId(id)">{{ id }}</ReButton>
    </div>
    <ReErrorState v-if="providersError" size="compact" :description="providersError" retry-text="重试" @retry="loadProviders" />
    <ReEmpty v-else-if="!providersLoading && !providers.length" layout="el" description="未安装支持链路查询的 SPI；日志事件仍可使用，安装实现后刷新即可" :image-size="56" />
    <ReErrorState v-if="error" size="compact" :description="error" retry-text="重试" @retry="loadSpans" />
    <p v-if="message" class="span-note" role="status">{{ message }}</p>
    <p v-if="loading" class="span-note" role="status" aria-live="polite">正在查询后端 Span…</p>
    <template v-if="trace">
      <p class="span-note">后端 Trace ID：<code>{{ trace.traceId }}</code> <CopyButton :text="trace.traceId" label="后端 Trace ID" /> · {{ allSpans.length }} 个 Span · {{ trace.durationMs }} ms</p>
      <p v-if="allSpans.length > MAX_RENDER_SPANS" class="span-note" role="status">
        仅渲染前 {{ MAX_RENDER_SPANS }} 个 Span（共 {{ allSpans.length }} 个）；未渲染的父节点会使对应子树保留为根。
      </p>
      <ReTree :data="tree" node-key="id" :props="{ children: 'children', label: 'label' }" :expand-on-click-node="true" highlight-current @node-click="selectSpan">
        <template #label="{ node }">
          <span class="span-label">
            <ReTag :type="asSpanNode(node).span.error ? 'danger' : 'info'" size="small">{{ asSpanNode(node).span.type }}</ReTag>
            <span>{{ asSpanNode(node).span.serviceName }} · {{ asSpanNode(node).label }}</span>
            <strong>{{ asSpanNode(node).span.durationMs }} ms</strong>
          </span>
        </template>
      </ReTree>
      <p class="span-note">点击 Span 查看标识、引用、标签与采集日志。缺少已采样父节点时保留为根；多父引用不按时间猜测合并。</p>
    </template>
    <section v-if="selectedSpan" class="span-detail" aria-label="Span 详情">
      <dl>
        <dt>Trace ID</dt><dd>{{ selectedSpan.traceId }}</dd>
        <dt>Segment ID / Span ID</dt><dd>{{ selectedSpan.segmentId }} / {{ selectedSpan.spanId }}</dd>
        <dt>段内父 Span ID</dt><dd>{{ selectedSpan.parentSpanId ?? '无' }}</dd>
        <dt>服务 / 实例</dt><dd>{{ selectedSpan.serviceName }} / {{ selectedSpan.instanceName }}</dd>
        <dt>组件 / 分层 / 对端</dt><dd>{{ selectedSpan.component }} / {{ selectedSpan.layer }} / {{ selectedSpan.peer || '-' }}</dd>
        <dt>起止时间 / 耗时</dt><dd>{{ selectedSpan.startTime }} → {{ selectedSpan.endTime }} / {{ selectedSpan.durationMs }} ms</dd>
      </dl>
      <h4>跨段引用（{{ selectedSpan.refs?.length ?? 0 }}）</h4>
      <p v-for="(link, index) in selectedSpan.refs" :key="index" class="span-note">{{ link.type }} · {{ link.traceId }} / {{ link.parentSegmentId }} / {{ link.parentSpanId }}</p>
      <h4>标签与采集日志（敏感键已脱敏）</h4>
      <pre>{{ JSON.stringify({ tags: redactedTags, logs: redactedLogs }, null, 2) }}</pre>
      <h4>当前已加载日志中的精确关联（{{ correlatedEvents.length }}）</h4>
      <p v-for="(event, index) in correlatedEvents" :key="index" class="span-note">{{ event.ts }} · {{ event.level }} · {{ event.message }}</p>
    </section>
  </section>
</template>

<style scoped>
.span-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; overflow: auto; }
.span-query, .span-correlations { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.span-query :deep(.el-select) { width: 200px; }
.span-query :deep(.re-input) { flex: 1; min-width: 200px; }
.span-note { margin: 0; color: var(--text-secondary); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere; }
.span-label { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; }
.span-label > span { overflow: hidden; text-overflow: ellipsis; }
.span-label strong { flex: none; color: var(--text-primary); }
.span-detail { border-top: 1px solid var(--border-light); }
.span-detail dl { display: grid; grid-template-columns: minmax(100px, auto) minmax(0, 1fr); gap: 8px; font-size: 12px; }
.span-detail dt { color: var(--text-secondary); }
.span-detail dd { margin: 0; overflow-wrap: anywhere; }
.span-detail pre { max-height: 360px; overflow: auto; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-primary); background: var(--bg-sunken); font-size: 12px; }
</style>
