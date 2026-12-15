<script setup lang="ts">
/**
 * Codec 算法管理（只读）
 *
 * 数据来自 /v2/codec/**：能力清单（方向/密钥形状/前缀/兼容口径）+ 预检实跑结论。
 * 页面只读：不切换默认算法、不轮换密钥；预检密钥仅显式填入后现跑现弃，不落库、不回显。
 * 顶部不挂页头；工具栏按钮右对齐；行内操作统一 square。
 */
import { message } from "@repo/core";
import { computed, onMounted, ref } from "vue";
import { listCodecCapabilities, precheckCodec, type CodecCapabilityRow, type CodecPrecheckRow } from "../api/codecApi";
import { getHttpCodecRuntime } from "@repo/core";
import type { ReTableColumn, ReTableLoadParams, RePageResult, ReTableSearchFilter } from "@repo/ui/re-table";
import ReTable from "@repo/ui/re-table";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReTag from "@repo/ui/re-tag";
import ReDialog from "@repo/ui/re-dialog";
import ReErrorState from "@repo/ui/re-error-state";
import ReLoading from "@repo/ui/re-loading";

const tableRef = ref<InstanceType<typeof ReTable> | null>(null);
const capabilities = ref<CodecCapabilityRow[]>([]);
const bootstrapped = ref(false);
const loadError = ref<string | null>(null);
const reloadTick = ref(0);

const query = ref<{
  page: number;
  pageSize: number;
  keyword?: string;
  direction?: string;
  recommended?: string;
  feature?: string;
  currentOnly?: boolean;
}>({ page: 1, pageSize: 20 });

const directionOptions = [
  { label: "双向", value: "BIDIRECTIONAL" },
  { label: "分侧", value: "ASYMMETRIC_SPLIT" },
  { label: "握手双向", value: "HANDSHAKE_BIDIRECTIONAL" },
  { label: "仅编码", value: "ENCODING_ONLY" },
];
const recommendedOptions = [
  { label: "推荐", value: "RECOMMENDED" },
  { label: "仅兼容", value: "LEGACY_ONLY" },
  { label: "中性", value: "NEUTRAL" },
];
const featureOptions = [
  { label: "流式", value: "stream" },
  { label: "随机 IV", value: "randomIv" },
  { label: "认证", value: "authenticated" },
  { label: "兼容只读", value: "legacyRead" },
  { label: "握手", value: "requiresHandshake" },
  { label: "需提供者", value: "requiresProvider" },
];

const searchFilters = computed<ReTableSearchFilter[]>(() => [
  { key: "keyword", label: "关键字", type: "input", placeholder: "算法名 / 别名 / 提供者 / 说明 / 密钥形状" },
  { key: "direction", label: "方向", type: "select", placeholder: "全部方向", options: directionOptions, attrs: { clearable: true } },
  { key: "recommended", label: "口径", type: "select", placeholder: "全部口径", options: recommendedOptions, attrs: { clearable: true } },
  { key: "feature", label: "特性", type: "select", placeholder: "全部特性", options: featureOptions, attrs: { clearable: true } },
  {
    key: "currentOnly",
    label: "当前算法",
    type: "select",
    placeholder: "全部算法",
    options: [
      { label: "仅当前算法", value: 1 },
      { label: "全部算法", value: 0 },
    ],
    attrs: { clearable: true },
  },
]);

const recommendedText: Record<string, string> = {
  RECOMMENDED: "推荐",
  LEGACY_ONLY: "仅兼容",
  NEUTRAL: "中性",
};

const directionText: Record<string, string> = {
  BIDIRECTIONAL: "双向",
  ASYMMETRIC_SPLIT: "分侧",
  HANDSHAKE_BIDIRECTIONAL: "握手双向",
  ENCODING_ONLY: "仅编码",
};

function recommendedTone(value: string): "success" | "warning" | "info" {
  if (value === "RECOMMENDED") return "success";
  if (value === "LEGACY_ONLY") return "warning";
  return "info";
}

const currentCodecType = computed(() => getHttpCodecRuntime().type);
function isCurrentCodec(row: CodecCapabilityRow): boolean {
  const type = currentCodecType.value.toLowerCase();
  return row.type.toLowerCase() === type || (row.aliases ?? []).some((a) => a.toLowerCase() === type);
}

async function loadCapabilities(): Promise<CodecCapabilityRow[]> {
  const res = await listCodecCapabilities();
  const rows = (res?.data ?? []) as CodecCapabilityRow[];
  capabilities.value = rows;
  return rows;
}

async function loadTable({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  const p = (params ?? {}) as {
    keyword?: string;
    direction?: string;
    recommended?: string;
    feature?: string;
    currentOnly?: boolean | string | number;
  };
  const keyword = String(p.keyword ?? "").trim().toLowerCase();
  const direction = String(p.direction ?? "").trim();
  const recommended = String(p.recommended ?? "").trim();
  const feature = String(p.feature ?? "").trim();
  const currentOnly = p.currentOnly === true || p.currentOnly === "true" || p.currentOnly === 1 || p.currentOnly === "1";
  let rows = capabilities.value;
  if (!bootstrapped.value || loadError.value) {
    try {
      rows = await loadCapabilities();
      loadError.value = null;
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : "算法清单加载失败";
      if (!bootstrapped.value) {
        bootstrapped.value = true;
      }
      return { data: [], total: 0 };
    }
    bootstrapped.value = true;
  }
  if (keyword) {
    rows = rows.filter((r) =>
      r.type.toLowerCase().includes(keyword)
      || (r.aliases ?? []).some((a) => a.toLowerCase().includes(keyword))
      || (r.requiresProvider ?? "").toLowerCase().includes(keyword)
      || (r.keyShape ?? "").toLowerCase().includes(keyword)
      || (r.note ?? "").toLowerCase().includes(keyword)
      || (r.framePrefix ?? "").toLowerCase().includes(keyword),
    );
  }
  if (direction) rows = rows.filter((r) => r.direction === direction);
  if (recommended) rows = rows.filter((r) => r.recommended === recommended);
  if (feature) {
    rows = rows.filter((r) => {
      if (feature === "stream") return !!r.stream;
      if (feature === "randomIv") return !!r.randomIv;
      if (feature === "authenticated") return !!r.authenticated;
      if (feature === "legacyRead") return !!r.legacyRead;
      if (feature === "requiresHandshake") return !!r.requiresHandshake;
      if (feature === "requiresProvider") return !!r.requiresProvider;
      return true;
    });
  }
  if (currentOnly) rows = rows.filter((r) => isCurrentCodec(r));
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize) as never[], total: rows.length };
}

function reload() {
  bootstrapped.value = false;
  loadError.value = null;
  reloadTick.value += 1;
  void tableRef.value?.reload();
}

function handleReset() {
  query.value = { page: 1, pageSize: 20 };
  void tableRef.value?.reload();
}

/* ---------- 预检弹窗 ---------- */
const precheckOpen = ref(false);
const precheckTarget = ref<CodecCapabilityRow | null>(null);
const precheckKey = ref("");
const precheckRunning = ref(false);
const precheckResult = ref<CodecPrecheckRow | null>(null);
const precheckError = ref<string | null>(null);

function needsSecret(row: CodecCapabilityRow): boolean {
  return ["aes", "aes-gcm", "des", "sm4"].includes(row.type);
}

function openPrecheck(row: CodecCapabilityRow) {
  precheckTarget.value = row;
  precheckKey.value = "";
  precheckResult.value = null;
  precheckError.value = null;
  precheckOpen.value = true;
}

async function runPrecheck() {
  const target = precheckTarget.value;
  if (!target) return;
  if (needsSecret(target) && !precheckKey.value.trim()) {
    message.warning("该算法预检需要填写密钥（仅内存使用，不落库）");
    return;
  }
  precheckRunning.value = true;
  precheckError.value = null;
  try {
    const res = await precheckCodec(target.type, precheckKey.value.trim() || undefined);
    precheckResult.value = (res?.data ?? null) as CodecPrecheckRow | null;
    if (!precheckResult.value) {
      precheckError.value = "预检未返回结论";
    }
  } catch (e) {
    precheckError.value = e instanceof Error ? e.message : "预检请求失败";
  } finally {
    precheckRunning.value = false;
  }
}

function closePrecheck() {
  precheckOpen.value = false;
  precheckKey.value = "";
  precheckResult.value = null;
  precheckError.value = null;
}

const statusTone = computed(() => {
  const status = precheckResult.value?.status;
  if (!precheckResult.value) return "info" as const;
  if (precheckResult.value.available) return "success" as const;
  if (status === "PROVIDER_MISSING") return "warning" as const;
  return "error" as const;
});

const columns: ReTableColumn[] = [
  { prop: "type", label: "算法", width: 130, slot: "type" },
  { prop: "direction", label: "方向", width: 100, slot: "direction" },
  { prop: "keyShape", label: "密钥形状", minWidth: 220, slot: "keyShape" },
  { prop: "framePrefix", label: "帧前缀", width: 90, slot: "prefix" },
  { prop: "flags", label: "特性", width: 190, slot: "flags" },
  { prop: "recommended", label: "口径", width: 100, slot: "recommended" },
  { prop: "note", label: "说明", minWidth: 240, slot: "note" },
  { prop: "action", label: "操作", width: 100, slot: "action", fixed: "right", align: "center" },
];

onMounted(() => {
  void loadCapabilities()
    .then(() => {
      bootstrapped.value = true;
      loadError.value = null;
    })
    .catch((e: unknown) => {
      bootstrapped.value = true;
      loadError.value = e instanceof Error ? e.message : "算法清单加载失败";
    });
});
</script>

<template>
  <div class="system-page codec-manage">
    <div v-if="!bootstrapped" class="codec-boot" role="status" aria-busy="true">
      <ReLoading :loading="true" text="正在加载算法清单…" />
    </div>
    <ReErrorState
      v-else-if="loadError && !capabilities.length"
      type="error"
      title="算法清单加载失败"
      :description="loadError"
      show-retry
      @retry="reload"
    />
    <ReTable
      v-else
      ref="tableRef"
      table-id="system-codec"
      :search="{ filters: searchFilters, title: '搜索', btnMode: 'text' }"
      v-model:search-model="query"
      @search-reset="handleReset"
      :loader="loadTable"
      :columns="columns"
      :pagination="true"
      :params="query"
      :layout-table="{ fill: false, minHeight: 420 }"
      row-key="type"
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
    >
      <template #toolbar>
        <span class="codec-toolbar-note">只读管理面 · 预检密钥仅内存使用</span>
        <ReButton icon="Refresh" @click="reload">刷新</ReButton>
      </template>
      <template #empty>
        <div class="codec-empty">
          <span class="codec-empty__title">没有匹配的算法</span>
          <span class="codec-empty__desc">换个关键字，或刷新清单后重试。</span>
          <ReButton icon="Refresh" @click="reload">刷新</ReButton>
        </div>
      </template>
      <template #type="{ row }">
        <span class="codec-type">{{ (row as CodecCapabilityRow).type }}</span>
        <span v-if="(row as CodecCapabilityRow).aliases?.length" class="codec-alias">
          （{{ (row as CodecCapabilityRow).aliases.join(", ") }}）
        </span>
        <ReTag v-if="isCurrentCodec(row as CodecCapabilityRow)" size="small" type="primary" class="codec-current">当前使用</ReTag>
      </template>
      <template #direction="{ row }">
        <ReTag size="small">{{ directionText[(row as CodecCapabilityRow).direction] ?? (row as CodecCapabilityRow).direction }}</ReTag>
      </template>
      <template #keyShape="{ row }">
        <span>{{ (row as CodecCapabilityRow).keyShape || "—" }}</span>
      </template>
      <template #prefix="{ row }">
        <span v-if="(row as CodecCapabilityRow).framePrefix" class="codec-prefix">{{ (row as CodecCapabilityRow).framePrefix }}</span>
        <span v-else class="codec-muted">无</span>
      </template>
      <template #flags="{ row }">
        <span class="codec-flags">
          <ReTag v-if="(row as CodecCapabilityRow).stream" size="small" type="success">流式</ReTag>
          <ReTag v-if="(row as CodecCapabilityRow).randomIv" size="small">随机 IV</ReTag>
          <ReTag v-if="(row as CodecCapabilityRow).authenticated" size="small" type="warning">认证</ReTag>
          <ReTag v-if="(row as CodecCapabilityRow).legacyRead" size="small" type="info">兼容只读</ReTag>
          <ReTag v-if="(row as CodecCapabilityRow).requiresHandshake" size="small" type="warning">握手</ReTag>
          <ReTag v-if="(row as CodecCapabilityRow).requiresProvider" size="small" type="danger">
            需 {{ (row as CodecCapabilityRow).requiresProvider }}
          </ReTag>
        </span>
      </template>
      <template #recommended="{ row }">
        <ReTag size="small" :type="recommendedTone((row as CodecCapabilityRow).recommended)">
          {{ recommendedText[(row as CodecCapabilityRow).recommended] ?? (row as CodecCapabilityRow).recommended }}
        </ReTag>
      </template>
      <template #note="{ row }">
        <span class="codec-note">{{ (row as CodecCapabilityRow).note || "—" }}</span>
      </template>
      <template #action="{ row }">
        <ReButton layout="square" icon="Check" tip="预检" aria-label="预检" @click="openPrecheck(row as CodecCapabilityRow)" />
      </template>
    </ReTable>

    <ReDialog
      v-model="precheckOpen"
      title="算法预检"
      width="520px"
      @close="closePrecheck"
    >
      <div v-if="precheckTarget" class="codec-precheck">
        <div class="codec-precheck__head">
          <span class="codec-type">{{ precheckTarget.type }}</span>
          <ReTag size="small" :type="recommendedTone(precheckTarget.recommended)">
            {{ recommendedText[precheckTarget.recommended] ?? precheckTarget.recommended }}
          </ReTag>
        </div>
        <p class="codec-precheck__shape">{{ precheckTarget.keyShape }}</p>
        <div v-if="needsSecret(precheckTarget)" class="codec-precheck__field">
          <label class="codec-precheck__label" for="codec-precheck-key">预检密钥（仅本次内存使用，不落库、不回显）</label>
          <ReInput
            id="codec-precheck-key"
            v-model="precheckKey"
            type="password"
            placeholder="填写口令后点「开始预检」"
            autocomplete="off"
          />
        </div>
        <p v-else-if="precheckTarget.type === 'keylog'" class="codec-precheck__hint">
          keylog 预检走构建与帧形状校验；完整互通需成对密钥在进程内自洽验证。
        </p>
        <div v-if="precheckError" class="codec-precheck__error" role="alert">
          {{ precheckError }}
          <div class="codec-precheck__next">请检查后端凭据配置或稍后刷新清单后重试；预检仅验证当前算法能力，不会落库或切换默认算法。</div>
        </div>
        <div v-else-if="precheckResult" class="codec-precheck__result">
          <div class="codec-precheck__line">
            <span>状态</span>
            <ReTag size="small" :type="statusTone">{{ precheckResult.status }}</ReTag>
            <span class="codec-muted">{{ precheckResult.available ? "可用" : "不可用" }}</span>
          </div>
          <div v-if="precheckResult.errorCode" class="codec-precheck__line">
            <span>错误码</span><code>{{ precheckResult.errorCode }}</code>
          </div>
          <p class="codec-precheck__detail">{{ precheckResult.detail }}</p>
          <p v-if="!precheckResult.available" class="codec-precheck__next">
            下一步：{{
              precheckResult.status === "PROVIDER_MISSING"
                ? "请先在部署侧补齐该算法所需提供者，再重新预检。"
                : "请核对密钥形状与后端配置，修正后重新预检；不要据此直接切换默认算法。"
            }}
          </p>
          <p v-else class="codec-precheck__next">预检通过仅表示当前环境可用，不会落库或切换默认算法。</p>
        </div>
      </div>
      <template #footer>
        <div class="codec-precheck__actions">
          <ReButton @click="closePrecheck">关闭</ReButton>
          <ReButton type="primary" icon="Check" :loading="precheckRunning" @click="runPrecheck">开始预检</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
.codec-manage {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.codec-boot {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
}
.codec-toolbar-note {
  color: var(--text-secondary);
  font-size: 13px;
}
.codec-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 16px;
  color: var(--text-secondary);
}
.codec-empty__title {
  color: var(--text-primary);
  font-weight: 600;
}
.codec-type {
  font-weight: 600;
  color: var(--brand-500);
}
.codec-current {
  margin-left: 6px;
}
.codec-alias,
.codec-muted {
  color: var(--text-tertiary);
  font-size: 12px;
}
.codec-prefix {
  font-family: var(--font-mono, Consolas, monospace);
  color: var(--text-primary);
}
.codec-flags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
.codec-note {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
.codec-precheck {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.codec-precheck__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.codec-precheck__shape {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
.codec-precheck__hint {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.5;
}
.codec-precheck__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.codec-precheck__label {
  color: var(--text-secondary);
  font-size: 13px;
}
.codec-precheck__error {
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--status-error, var(--text-primary));
  font-size: 13px;
  line-height: 1.5;
}
.codec-precheck__result {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-elevated);
}
.codec-precheck__line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}
.codec-precheck__line code {
  font-family: var(--font-mono, Consolas, monospace);
  color: var(--text-primary);
}
.codec-precheck__detail {
  margin: 0;
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.6;
}
.codec-precheck__next {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.55;
}
.codec-precheck__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
