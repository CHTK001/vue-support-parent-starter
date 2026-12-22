<script setup lang="ts">
/**
 * 节点编辑抽屉：真实 ReDrawer（@repo/ui/re-drawer，koi 主题）。
 *
 * 四种节点共用同一抽屉：
 *  - 处理节点（stage）：所属阶段 + 实现（name）+ 参数 JSON → 写回管线 DSL；
 *  - Sink：类型 + 参数 JSON → 写回管线 DSL 的 stages.default.sink；
 *  - 采集器（collector）：被动/主动 + 类型 + 源标识 + 参数 JSON → 写回服务 collectors；
 *  - 订阅客户端（subscriber）：只读信息 + 启用/禁用（调订阅启停接口）。
 * 新建模式复用同一抽屉，并在顶部提供「处理节点 / Sink / 采集器」类型切换——点节点与点「添加节点」都走这里。
 */
import { computed, reactive, ref, watch } from "vue";
import { ElButton } from "element-plus";
import { getConfig } from "@repo/config";
import ReDrawer from "@repo/ui/re-drawer";
import ReSelect, { type ReOption } from "@repo/ui/re-select";
import { createDatalakeApi } from "../api/datalakeApi";
import type { DatalakeSink, DatalakeStage, DlSpiItem, DlSubscription } from "../types/datalake";
import type { NodeDrawerForm, NodeInitial, StageItem } from "../utils/flowStage";
import { spiDisplayName } from "../utils/flowStage";

const visible = defineModel<boolean>({ default: false });

const props = withDefaults(
  defineProps<{
    mode?: "edit" | "create";
    kind?: "collector" | "stage" | "sink" | "subscriber";
    item?: StageItem | null;
    initial?: NodeInitial | null;
    defaultStage?: string;
    stageOptions?: Array<{ key: string; label: string }>;
    subscriber?: DlSubscription | null;
    saving?: boolean;
    /** 可选后端基址（嵌入宿主时由页面传入，默认走宿主 http.baseUrl） */
    apiBase?: string;
  }>(),
  {
    mode: "edit",
    kind: "stage",
    item: null,
    initial: null,
    defaultStage: "cleaner",
    stageOptions: () => [],
    subscriber: null,
    saving: false,
    apiBase: "",
  },
);

const emit = defineEmits<{
  submit: [form: NodeDrawerForm];
  remove: [];
  toggleSubscriber: [enabled: boolean];
}>();

const form = reactive({
  stage: "cleaner",
  impl: "",
  sinkType: "",
  collectorKind: "passive" as "passive" | "active",
  collectorType: "HTTP",
  sourcesText: "",
  configText: "{}",
});
const error = ref("");
const createKind = ref<"stage" | "sink" | "collector">("stage");

const isCreate = computed(() => props.mode === "create");
/** 当前生效的节点类型：编辑取 props.kind，新建取顶部类型开关 */
const kind = computed<"collector" | "stage" | "sink" | "subscriber">(() => (isCreate.value ? createKind.value : props.kind));

const CREATE_KINDS: Array<{ key: "stage" | "sink" | "collector"; label: string }> = [
  { key: "stage", label: "处理节点" },
  { key: "sink", label: "Sink" },
  { key: "collector", label: "采集器" },
];

const title = computed(() => {
  if (kind.value === "subscriber") return "订阅客户端";
  const verb = isCreate.value ? "添加" : "编辑";
  const noun = kind.value === "stage" ? "处理节点" : kind.value === "sink" ? "Sink" : "采集器";
  return `${verb}${noun}`;
});

const eyebrow = computed(() => {
  const k = kind.value === "stage" ? "处理节点" : kind.value === "sink" ? "Sink" : kind.value === "collector" ? "采集器" : "订阅客户端";
  return `ReDrawer · ${isCreate.value ? "新建" : "编辑"} · ${k}`;
});

const subtitle = computed(() => {
  if (kind.value === "subscriber") return "订阅客户端由 SPI 装配，这里只维护启用状态并查看投递位点。";
  if (kind.value === "collector") return isCreate.value ? "保存后立即写入服务的 collectors 列表。" : "保存后写回服务定义，运行中的采集器需重启服务后生效。";
  if (kind.value === "sink") return isCreate.value ? "Sink 将追加到管线 DSL 的 stages.default.sink。" : "保存后写回管线 DSL，并自动保留一条编排版本。";
  return isCreate.value ? "新节点会插入到所选处理段的末尾，并立即出现在编排图上。" : "保存后写回管线 DSL，并自动保留一条编排版本。";
});

const primaryText = computed(() => {
  if (kind.value === "subscriber") return props.subscriber?.enabled === false ? "启用订阅" : "禁用订阅";
  return isCreate.value ? "确认添加" : "保存更改";
});

const canRemove = computed(() => !isCreate.value && kind.value !== "subscriber" && Boolean(props.item) && !props.item?.placeholder);

/* ---------- 远程 SPI 目录（ReSelect 的 data 传函数即远程模式：加载 / 防抖 / 竞态丢弃由组件处理） ---------- */
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const remoteError = ref("");
let stagesPromise: Promise<DatalakeStage[]> | null = null;
let collectorsPromise: Promise<DlSpiItem[]> | null = null;
let sinksPromise: Promise<ReOption[]> | null = null;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 当前值不在远程列表里（历史配置 / decision 自定实现）时补到首位，保证回显不丢 */
function withCurrent(options: ReOption[], current: string): ReOption[] {
  const value = (current ?? "").trim();
  if (!value || options.some((option) => String(option.value) === value)) return options;
  return [{ label: spiDisplayName(value), value }, ...options];
}

/** 处理段实现：GET /v2/datalake/stages（按当前阶段过滤，available=false 置灰并标注） */
async function fetchStages(): Promise<DatalakeStage[]> {
  if (!stagesPromise) {
    stagesPromise = api.listStages().catch((error) => {
      stagesPromise = null;
      throw error;
    });
  }
  return stagesPromise;
}

async function stageLoader(params?: Record<string, unknown>): Promise<ReOption[]> {
  const stage = String(params?.stage ?? form.stage ?? "");
  try {
    const rows = await fetchStages();
    remoteError.value = "";
    const options: ReOption[] = rows
      .filter((row) => row.stage === stage)
      .map((row) => {
        const unavailable = row.available === false;
        return {
          label: unavailable ? `${spiDisplayName(row.type)}（不可用）` : spiDisplayName(row.type),
          value: row.type,
          disabled: unavailable,
          description: unavailable ? "宿主未装配运行依赖，引用后会被跳过" : (row.impl ? String(row.impl).split(".").pop() : ""),
        };
      });
    return withCurrent(options, form.impl);
  } catch (error) {
    remoteError.value = errorText(error);
    return withCurrent([], form.impl);
  }
}

/** Sink 类型：GET /v2/datalake/spi?kind=sink（SPI 名归一为 DSL 的 type）+ GET /v2/datalake/sinks（运行期注册名） */
async function fetchSinkOptions(): Promise<ReOption[]> {
  if (!sinksPromise) {
    sinksPromise = Promise.all([api.getSpi("sink"), api.listSinks().catch(() => [] as DatalakeSink[])])
      .then(([spi, runtime]) => {
        const registered = (runtime ?? []).map((row) => String(row.type || "").trim()).filter(Boolean);
        const byLower = new Map(registered.map((type) => [type.toLowerCase(), type]));
        const names = new Map<string, string>();
        for (const type of registered) names.set(type, type);
        for (const item of spi.sinks ?? []) {
          const raw = String(item.name || "").trim();
          if (!raw) continue;
          const lower = raw.toLowerCase();
          const base = lower.endsWith("sink") ? lower.slice(0, -4) : lower;
          const canonical = byLower.get(lower) ?? byLower.get(base) ?? base;
          if (canonical && !names.has(canonical)) names.set(canonical, canonical);
        }
        return [...names.keys()].sort((a, b) => a.localeCompare(b)).map((value) => ({ label: spiDisplayName(value), value }));
      })
      .catch((error) => {
        sinksPromise = null;
        throw error;
      });
  }
  return sinksPromise;
}

async function sinkLoader(): Promise<ReOption[]> {
  try {
    const options = await fetchSinkOptions();
    remoteError.value = "";
    return withCurrent(options, form.sinkType);
  } catch (error) {
    remoteError.value = errorText(error);
    return withCurrent([], form.sinkType);
  }
}

/** 采集器类型：GET /v2/datalake/spi?kind=collector（被动含内置 HTTP + note=passive；主动取 note=active） */
async function collectorOptionsFor(kind: "passive" | "active"): Promise<ReOption[]> {
  if (!collectorsPromise) {
    collectorsPromise = api.getSpi("collector")
      .then((catalog) => catalog.collectors ?? [])
      .catch((error) => {
        collectorsPromise = null;
        throw error;
      });
  }
  const items = await collectorsPromise;
  const seen = new Set<string>();
  const options: ReOption[] = [];
  for (const item of items) {
    const name = String(item.name || "").trim();
    if (!name) continue;
    const hit = kind === "active"
      ? item.note === "active"
      : item.source === "builtin" || item.note === "passive";
    if (!hit || seen.has(name)) continue;
    seen.add(name);
    options.push({ label: spiDisplayName(name), value: name });
  }
  return options;
}

async function collectorLoader(params?: Record<string, unknown>): Promise<ReOption[]> {
  const kind = String(params?.kind ?? form.collectorKind) === "active" ? "active" : "passive";
  try {
    const options = await collectorOptionsFor(kind);
    remoteError.value = "";
    return withCurrent(options, form.collectorType);
  } catch (error) {
    remoteError.value = errorText(error);
    return withCurrent([], form.collectorType);
  }
}

function setImpl(value: string | number | Array<string | number> | null | undefined): void {
  form.impl = value === null || value === undefined ? "" : String(value);
}
function setSinkType(value: string | number | Array<string | number> | null | undefined): void {
  form.sinkType = value === null || value === undefined ? "" : String(value);
}
function setCollectorType(value: string | number | Array<string | number> | null | undefined): void {
  form.collectorType = value === null || value === undefined ? "" : String(value);
}

/** 切换被动/主动采集方式时，把不在新目录里的旧类型换成该目录的默认项（主动优先 SCRIPT） */
async function pickCollectorKind(next: "passive" | "active"): Promise<void> {
  if (form.collectorKind === next) return;
  form.collectorKind = next;
  try {
    const options = await collectorOptionsFor(next);
    const values = options.map((option) => String(option.value));
    if (!values.includes(form.collectorType)) {
      form.collectorType = next === "active"
        ? (values.includes("SCRIPT") ? "SCRIPT" : (values[0] ?? "SCRIPT"))
        : (values.includes("HTTP") ? "HTTP" : (values[0] ?? "HTTP"));
    }
  } catch {
    /* 远程目录取不到时保留当前类型，加载失败提示由 collectorLoader 给出 */
  }
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

function resetForKind(next: "stage" | "sink" | "collector"): void {
  error.value = "";
  if (next === "stage") {
    form.impl = "";
    form.configText = "{}";
  } else if (next === "sink") {
    form.sinkType = "";
    form.configText = "{}";
  } else {
    form.collectorKind = "passive";
    form.collectorType = "HTTP";
    form.sourcesText = "";
    form.configText = "{}";
  }
}

function pickCreateKind(next: "stage" | "sink" | "collector"): void {
  if (createKind.value === next) return;
  createKind.value = next;
  resetForKind(next);
}

function fill(): void {
  error.value = "";
  remoteError.value = "";
  const init = props.initial ?? {};
  if (isCreate.value) {
    createKind.value = props.kind === "sink" || props.kind === "collector" ? props.kind : "stage";
    form.stage = props.defaultStage || "cleaner";
    resetForKind(createKind.value);
    return;
  }
  form.stage = init.stage || props.item?.stage || "cleaner";
  form.impl = init.impl || (props.item && props.item.kind === "stage" && !props.item.placeholder ? props.item.label : "");
  form.sinkType = props.item?.label ?? "";
  form.collectorKind = init.collectorKind === "active" ? "active" : "passive";
  form.collectorType = props.item && props.item.kind === "collector" ? (props.item.label || "").replace(/^(被动|主动)\s*/, "") : (init.impl ?? "");
  form.sourcesText = (init.sources ?? []).join(", ");
  form.configText = pretty(init.config ?? {});
}

watch(
  () => [visible.value, props.item?.id, props.mode, props.kind] as const,
  ([open]) => { if (open) fill(); },
  { immediate: true },
);

function parseConfig(): Record<string, unknown> | null {
  const text = form.configText.trim() || "{}";
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    error.value = "参数需要是合法的 JSON 对象，例如 { \"capacity\": 8192 }";
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    error.value = "参数需要是 JSON 对象（不能是数组或纯值）";
    return null;
  }
  return parsed as Record<string, unknown>;
}

function submit(): void {
  error.value = "";
  if (kind.value === "subscriber") {
    emit("toggleSubscriber", props.subscriber?.enabled === false);
    return;
  }
  const config = parseConfig();
  if (!config) return;
  if (kind.value === "stage") {
    const impl = form.impl.trim();
    if (!impl) { error.value = "请填写实现（DSL 里的 name，如 null / json / trim）"; return; }
    emit("submit", { kind: "stage", stage: form.stage, impl, sinkType: "", collectorKind: "passive", collectorType: "", sourcesText: "", config });
    return;
  }
  if (kind.value === "sink") {
    const sinkType = form.sinkType.trim();
    if (!sinkType) { error.value = "请填写 Sink 类型（如 realtime / history / statistic）"; return; }
    emit("submit", { kind: "sink", stage: "", impl: "", sinkType, collectorKind: "passive", collectorType: "", sourcesText: "", config });
    return;
  }
  const collectorType = form.collectorType.trim();
  if (!collectorType) { error.value = "请填写采集器类型（如 HTTP / TCP）"; return; }
  emit("submit", { kind: "collector", stage: "", impl: "", sinkType: "", collectorKind: form.collectorKind, collectorType, sourcesText: form.sourcesText, config });
}

function remove(): void {
  emit("remove");
}

function close(): void {
  visible.value = false;
}
</script>

<template>
  <ReDrawer v-model="visible" :title="title" size="440px" :footer-hidden="true" close-only :close-on-click-modal="true">
    <div class="nd" :data-nd-mode="mode" :data-nd-kind="kind">
      <div class="nd-head">
        <span class="nd-badge">{{ eyebrow }}</span>
        <p class="nd-sub">{{ subtitle }}</p>
      </div>

      <div class="nd-body">
        <!-- 新建模式：节点类型切换（处理节点 / Sink / 采集器） -->
        <div v-if="isCreate" class="nd-field">
          <span>节点类型</span>
          <div class="nd-chips" role="group" aria-label="节点类型">
            <button
              v-for="opt in CREATE_KINDS"
              :key="opt.key"
              type="button"
              class="nd-chip"
              data-nd="kind-chip"
              :data-kind="opt.key"
              :aria-pressed="createKind === opt.key"
              @click="pickCreateKind(opt.key)"
            >{{ opt.label }}</button>
          </div>
        </div>

        <!-- 处理节点 -->
        <template v-if="kind === 'stage'">
          <div class="nd-field">
            <span>所属阶段<template v-if="!isCreate">（可移动到其它处理段）</template></span>
            <div class="nd-chips" role="group" aria-label="所属阶段">
              <button
                v-for="opt in (stageOptions.length ? stageOptions : [{ key: 'cleaner', label: '清洗' }])"
                :key="opt.key"
                type="button"
                class="nd-chip"
                data-nd="stage-chip"
                :data-stage="opt.key"
                :aria-pressed="form.stage === opt.key"
                @click="form.stage = opt.key"
              >{{ opt.label }}</button>
            </div>
          </div>
          <div class="nd-field" data-nd-field="impl">
            <span>实现（远程 SPI 加载 · 写入 DSL 的 name）</span>
            <ReSelect
              :model-value="form.impl"
              data-nd="impl"
              :data="stageLoader"
              :params="{ stage: form.stage }"
              :history="false"
              :clearable="false"
              filterable
              allow-create
              placeholder="选择或输入 SPI 实现（显示中文名，写入英文 name）"
              aria-label="处理节点实现（远程 SPI）"
              @update:model-value="setImpl"
            />
          </div>
        </template>

        <!-- Sink -->
        <div v-if="kind === 'sink'" class="nd-field" data-nd-field="sinkType">
          <span>Sink 类型（远程 SPI 加载 · 写入 DSL 的 type）</span>
          <ReSelect
            :model-value="form.sinkType"
            data-nd="sinkType"
            :data="sinkLoader"
            :history="false"
            :clearable="false"
            filterable
            placeholder="选择 SPI Sink（显示中文名，写入英文 type）"
            aria-label="Sink 类型（远程 SPI）"
            @update:model-value="setSinkType"
          />
        </div>

        <!-- 采集器 -->
        <template v-if="kind === 'collector'">
          <div class="nd-field">
            <span>采集方式</span>
            <div class="nd-chips" role="group" aria-label="采集方式">
              <button type="button" class="nd-chip" :aria-pressed="form.collectorKind === 'passive'" @click="pickCollectorKind('passive')">被动</button>
              <button type="button" class="nd-chip" :aria-pressed="form.collectorKind === 'active'" @click="pickCollectorKind('active')">主动</button>
            </div>
          </div>
          <div class="nd-field" data-nd-field="collectorType">
            <span>类型（远程 SPI 加载）</span>
            <ReSelect
              :model-value="form.collectorType"
              data-nd="collectorType"
              :data="collectorLoader"
              :params="{ kind: form.collectorKind }"
              :history="false"
              :clearable="false"
              filterable
              :placeholder="form.collectorKind === 'active' ? '选择主动采集器 SPI（显示中文名）' : '选择被动采集器 SPI（显示中文名）'"
              aria-label="采集器类型（远程 SPI）"
              @update:model-value="setCollectorType"
            />
          </div>
          <label class="nd-field">
            <span>源标识（逗号分隔）</span>
            <input v-model="form.sourcesText" data-nd="sources" type="text" autocomplete="off" placeholder="如 order.created, payment.settled" />
          </label>
        </template>

        <p v-if="remoteError" class="nd-tip nd-remote-error" role="alert" data-nd="remote-error">远程 SPI 目录加载失败：{{ remoteError }}</p>

        <!-- 订阅客户端：只读信息 -->
        <template v-if="kind === 'subscriber'">
          <dl class="nd-facts">
            <div><dt>客户端</dt><dd>{{ item?.label || "—" }}</dd></div>
            <div><dt>主题</dt><dd>{{ subscriber?.topics?.length ? subscriber.topics.join(" · ") : "全部主题" }}</dd></div>
            <div><dt>位点</dt><dd>{{ subscriber?.offset ?? 0 }}</dd></div>
            <div><dt>状态</dt><dd :class="subscriber?.enabled === false ? 'is-off' : 'is-on'">{{ subscriber?.enabled === false ? "已禁用" : "启用中" }}</dd></div>
          </dl>
          <p class="nd-tip">订阅客户端由宿主 SPI 注册，禁用后 realtime Sink 不再向它广播；位点保留，可随时重新启用。</p>
        </template>

        <!-- 参数 JSON（订阅客户端除外） -->
        <label v-if="kind !== 'subscriber'" class="nd-field">
          <span>参数（JSON 对象{{ kind === 'stage' ? '，不含 name' : kind === 'sink' ? '，不含 type' : '' }}）</span>
          <textarea v-model="form.configText" data-nd="config" rows="6" spellcheck="false" :placeholder="kind === 'collector' ? '{ &quot;capacity&quot;: 8192 }' : '{ }'" />
        </label>

        <p v-if="error" class="nd-error" role="alert" data-nd="error">{{ error }}</p>
      </div>

      <footer class="nd-foot">
        <ElButton v-if="canRemove" type="danger" plain data-nd="remove" :loading="saving" @click="remove">删除</ElButton>
        <span class="nd-sp" />
        <ElButton data-nd="cancel" @click="close">取消</ElButton>
        <ElButton type="primary" data-nd="primary" :loading="saving" @click="submit">{{ primaryText }}</ElButton>
      </footer>
    </div>
  </ReDrawer>
</template>

<style scoped>
.nd { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.nd-head { display: flex; flex-direction: column; gap: 6px; }
.nd-badge {
  align-self: flex-start;
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px;
  border-radius: 6px; background: var(--brand-50); border: 1px solid var(--brand-300);
  color: var(--brand-600); font-family: var(--font-family-mono); font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em;
}
.nd-sub { margin: 0; font-size: 12px; line-height: 1.55; color: var(--text-tertiary); }
.nd-body { display: flex; flex-direction: column; gap: 12px; }
.nd-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
.nd-field > span { font-size: 11.5px; letter-spacing: 0.02em; }
.nd-field input[type="text"], .nd-field textarea {
  width: 100%; padding: 8px 10px;
  border: 1px solid var(--border-default); border-radius: var(--radius-md);
  background: var(--bg-fill); color: var(--text-primary);
  font-weight: 500; outline: none;
  transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
}
.nd-field :deep(.re-select) { width: 100%; }
.nd-field input[type="text"]:focus, .nd-field textarea:focus { border-color: var(--brand-400); background: var(--bg-container); box-shadow: var(--focus-ring); }
.nd-field textarea { font-family: var(--font-family-mono); font-size: 12px; line-height: 1.55; resize: vertical; min-height: 108px; }
.nd-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.nd-chip {
  height: 28px; padding: 0 11px;
  border: 1px solid var(--border-default); border-radius: 999px;
  background: var(--bg-container); color: var(--text-secondary);
  font-size: 12px; font-weight: 600; cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.nd-chip:hover { border-color: var(--brand-300); color: var(--brand-600); }
.nd-chip[aria-pressed="true"] { border-color: var(--brand-400); background: var(--brand-50); color: var(--brand-600); }
.nd-facts { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; }
.nd-facts div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.nd-facts dt { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); }
.nd-facts dd { margin: 0; font-size: 12.5px; font-weight: 650; color: var(--text-primary); word-break: break-all; }
.nd-facts dd.is-on { color: var(--status-success); }
.nd-facts dd.is-off { color: var(--text-tertiary); }
.nd-tip { margin: 0; font-size: 11.5px; line-height: 1.6; color: var(--text-tertiary); }
.nd-remote-error { color: var(--status-error); font-weight: 600; }
.nd-error { margin: 0; font-size: 11.5px; font-weight: 600; color: var(--status-error); }
.nd-foot { display: flex; align-items: center; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border-subtle); }
.nd-sp { flex: 1 1 auto; }
</style>
