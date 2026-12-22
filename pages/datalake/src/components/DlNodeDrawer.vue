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
import ReDrawer from "@repo/ui/re-drawer";
import type { DlSubscription } from "../types/datalake";
import type { NodeDrawerForm, NodeInitial, StageItem } from "../utils/flowStage";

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
  form.collectorType = props.item && props.item.kind === "collector" ? (props.item.raw.label || "").replace(/^(被动|主动)\s*/, "") : (init.impl ?? "");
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
          <label class="nd-field">
            <span>实现（DSL 里的 name）</span>
            <input v-model="form.impl" data-nd="impl" type="text" autocomplete="off" placeholder="如 null / json / trim / quality-gate" />
          </label>
        </template>

        <!-- Sink -->
        <label v-if="kind === 'sink'" class="nd-field">
          <span>Sink 类型（DSL 里的 type）</span>
          <input v-model="form.sinkType" data-nd="sinkType" type="text" autocomplete="off" placeholder="如 realtime / history / statistic" />
        </label>

        <!-- 采集器 -->
        <template v-if="kind === 'collector'">
          <div class="nd-field">
            <span>采集方式</span>
            <div class="nd-chips" role="group" aria-label="采集方式">
              <button type="button" class="nd-chip" :aria-pressed="form.collectorKind === 'passive'" @click="form.collectorKind = 'passive'">被动</button>
              <button type="button" class="nd-chip" :aria-pressed="form.collectorKind === 'active'" @click="form.collectorKind = 'active'">主动</button>
            </div>
          </div>
          <label class="nd-field">
            <span>类型</span>
            <input v-model="form.collectorType" data-nd="collectorType" type="text" autocomplete="off" placeholder="如 HTTP / TCP / MQTT" />
          </label>
          <label class="nd-field">
            <span>源标识（逗号分隔）</span>
            <input v-model="form.sourcesText" data-nd="sources" type="text" autocomplete="off" placeholder="如 order.created, payment.settled" />
          </label>
        </template>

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
.nd-error { margin: 0; font-size: 11.5px; font-weight: 600; color: var(--status-error); }
.nd-foot { display: flex; align-items: center; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border-subtle); }
.nd-sp { flex: 1 1 auto; }
</style>
