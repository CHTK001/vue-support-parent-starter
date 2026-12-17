<template>
  <div class="eg">
    <!-- 顶部数字带：门户实现数与令牌隔离数，唯一顶条（不带页头） -->
    <section class="eg-band">
      <div class="eg-band__metrics">
        <div v-for="item in bandMetrics" :key="item.label" class="eg-metric">
          <span class="eg-metric__value">{{ item.value }}</span>
          <span class="eg-metric__label">{{ item.label }}</span>
        </div>
      </div>
      <div class="eg-band__actions">
        <ReInput
          v-model="keyword"
          class="eg-filter"
          placeholder="按实现名筛选"
          clearable
        />
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新读取目录"
          aria-label="重新读取目录"
          :loading="loading"
          @click="loadCatalog()"
        />
      </div>
    </section>

    <ReLoading v-if="loading && !portals.length" :loading="true" text="正在读取门户目录…" />
    <ReErrorState
      v-else-if="error"
      :description="error"
      @retry="loadCatalog()"
    />

    <!-- 门户目录 -->
    <section v-else class="eg-portals">
      <article v-for="portal in filteredPortals" :key="portal.portal" class="eg-card">
        <header class="eg-card__head">
          <span class="eg-card__title">{{ portal.title }}</span>
          <span class="eg-card__key">{{ portal.portal }}</span>
          <span class="eg-card__count">{{ portal.implementations.length }} 个实现</span>
        </header>
        <p class="eg-card__iface" :title="portal.interfaceName">{{ portal.interfaceName }}</p>
        <ul class="eg-list">
          <li
            v-for="impl in portal.implementations"
            :key="portal.portal + ':' + impl.name"
            class="eg-list__row"
          >
            <span class="eg-list__name">{{ impl.name }}</span>
            <span class="eg-list__type" :title="impl.type">{{ shortType(impl.type) }}</span>
            <span
              v-for="cap in impl.capabilities"
              :key="cap"
              class="eg-chip"
            >{{ cap }}</span>
            <span v-if="!impl.capabilities.length" class="eg-chip eg-chip--muted">无能力位</span>
          </li>
          <li v-if="!portal.implementations.length" class="eg-list__empty">该门户未注册任何实现</li>
        </ul>
      </article>
      <p v-if="!filteredPortals.length" class="eg-empty">没有匹配「{{ keyword }}」的实现</p>
    </section>

    <!-- 幂等执行验证：真实跑一次幂等流，结论必须与状态事实一致 -->
    <section class="eg-verify">
      <header class="eg-verify__head">
        <span class="eg-verify__title">幂等执行验证</span>
        <span class="eg-verify__hint">真实执行一次幂等流（键按请求生成，结束即释放）</span>
        <div class="eg-verify__providers">
          <ReButton
            v-for="option in providerOptions"
            :key="option.value"
            :type="provider === option.value ? 'primary' : 'default'"
            :tip="option.tip"
            :aria-label="option.label"
            @click="selectProvider(option.value)"
          >{{ option.label }}</ReButton>
        </div>
      </header>

      <div class="eg-verify__actions">
        <ReButton
          v-for="action in verifyActions"
          :key="action.mode"
          :type="action.type"
          :loading="verifyLoading && pendingMode === action.mode"
          :disabled="verifyLoading"
          @click="runVerify(action.mode)"
        >{{ action.label }}</ReButton>
        <ReButton
          layout="square"
          icon="CopyDocument"
          tip="复制结果 JSON"
          aria-label="复制结果 JSON"
          :disabled="!result"
          @click="copyResult()"
        />
      </div>

      <p v-if="verifyError" class="eg-verify__error">{{ verifyError }}</p>

      <div v-if="result" class="eg-verify__body">
        <dl class="eg-facts">
          <div class="eg-fact">
            <dt>状态</dt>
            <dd class="eg-fact__strong">{{ result.status }}</dd>
          </div>
          <div class="eg-fact">
            <dt>已标记完成</dt>
            <dd>{{ result.processed ? "是" : "否" }}</dd>
          </div>
          <div class="eg-fact">
            <dt>动作执行次数</dt>
            <dd>{{ result.actionRuns }}</dd>
          </div>
          <div class="eg-fact">
            <dt>尝试次数</dt>
            <dd>{{ result.attempts }}</dd>
          </div>
          <div class="eg-fact">
            <dt>耗时</dt>
            <dd>{{ result.elapsedMillis }} ms</dd>
          </div>
          <div class="eg-fact">
            <dt>返回值</dt>
            <dd>{{ result.value ?? "—" }}</dd>
          </div>
          <div class="eg-fact">
            <dt>提供者</dt>
            <dd>{{ result.provider }}（{{ result.providerType }}）</dd>
          </div>
          <div class="eg-fact">
            <dt>抢占令牌</dt>
            <dd>{{ result.tokenFencing ? "支持" : "不支持" }}</dd>
          </div>
        </dl>

        <div class="eg-conclusion" :class="conclusion.ok ? 'is-pass' : 'is-fail'">
          <span class="eg-conclusion__badge">{{ conclusion.ok ? "符合预期" : "不符合预期" }}</span>
          <span class="eg-conclusion__text">{{ conclusion.text }}</span>
        </div>
        <p v-if="result.message" class="eg-verify__message">{{ result.message }}</p>
      </div>
      <p v-else-if="!verifyLoading" class="eg-verify__idle">还没有验证记录，点上面任一个场景跑一次。</p>

      <ul v-if="history.length" class="eg-history">
        <li v-for="item in history" :key="item.at" class="eg-history__row">
          <span class="eg-history__time">{{ item.at }}</span>
          <span class="eg-history__text">{{ item.text }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReLoading from "@repo/ui/re-loading";
import ReErrorState from "@repo/ui/re-error-state";
import {
  loadEngineCatalog,
  verifyIdempotent,
  type EnginePortal,
  type IdempotentProviderMode,
  type IdempotentVerifyMode,
  type IdempotentVerifyResult,
} from "../api/engineApi";

const SUCCESS_CODE = "00000";

const portals = ref<EnginePortal[]>([]);
const loading = ref(false);
const error = ref("");
const keyword = ref("");

const provider = ref<IdempotentProviderMode>("memory");
const verifyLoading = ref(false);
const pendingMode = ref<IdempotentVerifyMode | "">("");
const verifyError = ref("");
const result = ref<IdempotentVerifyResult | null>(null);
const history = ref<{ at: string; text: string }[]>([]);

const providerOptions: { value: IdempotentProviderMode; label: string; tip: string }[] = [
  { value: "memory", label: "memory", tip: "进程内状态（单实例）" },
  { value: "lock", label: "lock", tip: "分布式锁 + 状态（object 锁）" },
  { value: "kv", label: "kv", tip: "键值引擎 CAS + TTL" },
];

const verifyActions: { mode: IdempotentVerifyMode; label: string; type: "primary" | "default" | "success" | "danger" | "warning" }[] = [
  { mode: "success", label: "成功执行", type: "primary" },
  { mode: "duplicate", label: "重复请求", type: "default" },
  { mode: "failure", label: "失败释放", type: "danger" },
  { mode: "timeout", label: "事后超时", type: "warning" },
];

/** 顶部数字带 */
const bandMetrics = computed(() => {
  const list = portals.value;
  return [
    { label: "门户", value: list.length },
    { label: "实现总数", value: list.reduce((sum, item) => sum + item.implementations.length, 0) },
    { label: "抢占令牌", value: fencingCount.value },
  ];
});

/** 支持抢占令牌的实现数 */
const fencingCount = computed(() =>
  portals.value.reduce(
    (sum, portal) => sum + portal.implementations.filter((impl) => impl.capabilities.includes("token-fencing")).length,
    0,
  ),
);

/** 关键字过滤（按实现名，门户无实现时整卡保留在结果里便于看出空态） */
const filteredPortals = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  if (!text) {
    return portals.value;
  }
  return portals.value
    .map((portal) => ({
      ...portal,
      implementations: portal.implementations.filter((impl) => impl.name.toLowerCase().includes(text)),
    }))
    .filter((portal) => portal.implementations.length > 0);
});

/** 验证结论：状态事实必须与该场景的业务结论一致 */
const conclusion = computed(() => {
  const current = result.value;
  if (!current) {
    return { ok: false, text: "" };
  }
  switch (current.mode) {
    case "success":
      return {
        ok: current.status === "SUCCEEDED" && current.processed && current.actionRuns === 1,
        text: "成功场景要求：动作只跑一次、状态 SUCCEEDED、结束后已标记完成。",
      };
    case "duplicate":
      return {
        ok: current.status === "DUPLICATE" && current.processed && current.actionRuns === 1,
        text: "重复场景要求：第二次被拦下（DUPLICATE），动作总共只执行一次。",
      };
    case "failure":
      return {
        ok: current.status === "FAILED" && !current.processed,
        text: "失败场景要求：状态 FAILED、抢占已释放（未标记完成），同键可以重试。",
      };
    case "timeout":
      return {
        ok: current.status === "TIMEOUT" && !current.processed && current.value === "SLOW",
        text: "超时场景要求：动作已完成且结果可读、状态 TIMEOUT、未标记完成（不阻断重试）。",
      };
    default:
      return { ok: false, text: "未知场景。" };
  }
});

function shortType(type: string) {
  if (!type || type === "-") {
    return "无实例";
  }
  const index = type.lastIndexOf(".");
  return index >= 0 ? type.slice(index + 1) : type;
}

async function loadCatalog() {
  loading.value = true;
  error.value = "";
  let lastError = "";
  // 后端重启窗口内会短暂 502/连接被拒，重试一次再报错，避免把瞬时故障渲染成"没有门户"
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await loadEngineCatalog();
      if (response.code === SUCCESS_CODE && response.data) {
        portals.value = response.data;
        loading.value = false;
        return;
      }
      lastError = response.message || "读取门户目录失败";
    } catch (cause) {
      lastError = `读取门户目录失败：${describe(cause)}`;
    }
    if (attempt === 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
  error.value = lastError;
  loading.value = false;
}

function selectProvider(value: IdempotentProviderMode) {
  provider.value = value;
  result.value = null;
  verifyError.value = "";
}

async function runVerify(mode: IdempotentVerifyMode) {
  verifyLoading.value = true;
  pendingMode.value = mode;
  verifyError.value = "";
  try {
    const response = await verifyIdempotent(provider.value, mode);
    if (response.code !== SUCCESS_CODE || !response.data) {
      verifyError.value = response.message || "验证失败";
      return;
    }
    result.value = response.data;
    history.value = [
      {
        at: new Date().toLocaleTimeString(),
        text: `${response.data.provider}/${mode} → ${response.data.status}（processed=${response.data.processed}，动作 ${response.data.actionRuns} 次）`,
      },
      ...history.value,
    ].slice(0, 6);
  } catch (cause) {
    verifyError.value = `验证失败：${describe(cause)}`;
  } finally {
    verifyLoading.value = false;
    pendingMode.value = "";
  }
}

async function copyResult() {
  if (!result.value) {
    return;
  }
  const text = JSON.stringify(result.value, null, 2);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    verifyError.value = "浏览器不允许写入剪贴板";
  }
}

function describe(cause: unknown) {
  if (cause instanceof Error && cause.message) {
    return cause.message;
  }
  return "网络异常或服务暂不可用";
}

onMounted(loadCatalog);
</script>

<style scoped>
.eg {
  display: flex;
  flex: 1 1 auto;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
  padding: 12px;
  overflow: hidden;
}

.eg-band {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 16px;
  padding: 10px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.eg-band__metrics {
  display: flex;
  flex: 1 1 auto;
  gap: 24px;
}

.eg-metric {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.eg-metric__value {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}

.eg-metric__label {
  font-size: 12px;
  color: var(--text-tertiary);
}

.eg-band__actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

.eg-filter {
  width: 200px;
}

.eg-portals {
  display: grid;
  flex: 1 1 auto;
  min-height: 0;
  align-content: start;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 12px;
  overflow-y: auto;
}

.eg-card {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.eg-card__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.eg-card__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.eg-card__key {
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 11px;
  line-height: 18px;
}

.eg-card__count {
  margin-left: auto;
  font-size: 12px;
  color: var(--text-tertiary);
}

.eg-card__iface {
  margin: 0;
  color: var(--text-tertiary);
  font-family: var(--font-family-mono, monospace);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.eg-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.eg-list__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
}

.eg-list__name {
  min-width: 68px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}

.eg-list__type {
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--text-tertiary);
  font-family: var(--font-family-mono, monospace);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.eg-list__empty,
.eg-empty {
  padding: 8px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.eg-chip {
  padding: 0 6px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 18px;
}

.eg-chip--muted {
  border-style: dashed;
  color: var(--text-tertiary);
}

.eg-verify {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.eg-verify__head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.eg-verify__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.eg-verify__hint {
  color: var(--text-tertiary);
  font-size: 12px;
}

.eg-verify__providers {
  display: flex;
  margin-left: auto;
  gap: 6px;
}

.eg-verify__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.eg-verify__error {
  margin: 0;
  color: var(--status-danger);
  font-size: 12px;
}

.eg-verify__message,
.eg-verify__idle {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
}

.eg-verify__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.eg-facts {
  display: grid;
  margin: 0;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px 16px;
}

.eg-fact {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.eg-fact dt {
  color: var(--text-tertiary);
  font-size: 12px;
}

.eg-fact dd {
  margin: 0;
  color: var(--text-primary);
  font-size: 13px;
}

.eg-fact__strong {
  font-weight: 600;
}

.eg-conclusion {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
}

.eg-conclusion.is-pass {
  background: var(--sev-p3-bg);
  color: var(--sev-p3-text);
}

.eg-conclusion.is-fail {
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
}

.eg-conclusion__badge {
  font-weight: 600;
}

.eg-history {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.eg-history__row {
  display: flex;
  gap: 10px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.eg-history__time {
  font-family: var(--font-family-mono, monospace);
}
</style>
