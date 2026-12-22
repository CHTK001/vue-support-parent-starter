<script setup lang="ts">
/**
 * 统一策略中心页签：模块台账 + 分模块配置表单 + 保存回执。
 *
 * <p>配置统一走后端 {@code /v2/policy-center/**}（common 策略中心），
 * 与既有 {@code /v2/policy/**}（限流/黑白名单业务）并行：本页只管
 * CORS / Codec / 防重放 / 路径穿透 / OAuth / AI 审查六类通用策略，
 * 保存后按后端回执区分「已生效」与「已保存，需重启后生效」，
 * 密钥类字段只写不回显（回显恒为 ******）。</p>
 *
 * <p>状态、校验、请求与保存回执都在本组件内闭环，父级只负责「什么时候挂载我」。</p>
 */
import { message, useSocketService } from "@repo/core";
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSegmented from "@repo/ui/re-segmented";
import { InfoFilled } from "@element-plus/icons-vue";
import {
  applyPolicyCenterModule,
  exportPolicyCenter,
  getPolicyCenterHealth,
  importPolicyCenter,
  listPolicyCenterAudit,
  listPolicyCenterModules,
  listPolicyCenterRows,
  listPolicyCenterSnapshots,
  rollbackPolicyCenter,
  savePolicyCenterKey,
  savePolicyCenterModule,
  snapshotPolicyCenter,
  validatePolicyCenter,
} from "../../../api/policyApi";
import type {
  PolicyCenterApplyResult,
  PolicyCenterAuditEntry,
  PolicyCenterHealthRow,
  PolicyCenterModule,
  PolicyCenterRow,
  PolicyKeyMeta,
} from "../../../api/policyApi";
import { POLICY_CONFIG_LABELS } from "../configLabels";
import { TABLE_TOOLBAR, useFirstLoadGuard } from "../shared/policyTable";
import { emitPolicyLog } from "../log/policyEvents";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import PolicyReplayGraph from "./PolicyReplayGraph.vue";

const { t } = useI18n();
/** 首次加载返回前不展示空态 */
const { ready, markReady } = useFirstLoadGuard();

const modules = ref<PolicyCenterModule[]>([]);
/** 台账行视图：补复合键供 ReTable row-key（module+key 全局唯一）+ 已注册判定 */
interface PolicyCenterRowView extends PolicyCenterRow {
  rowKey: string;
  registered: boolean;
}

const rows = ref<PolicyCenterRowView[]>([]);
/** 变更审计条目（最近在前） */
const auditEntries = ref<PolicyCenterAuditEntry[]>([]);
/** 回放步：0=最新，负数往更旧走（图与审计行双向定位） */
const replayStep = ref(0);
/** 当前回放步对应的审计时刻（无条目时为空） */
const replayCurrentAt = computed(() => {
  const idx = auditEntries.value.length - 1 + replayStep.value;
  return idx >= 0 && idx < auditEntries.value.length ? auditEntries.value[idx].at : "";
});

/** 步进回放（夹在 [-(n-1), 0]） */
function stepReplay(delta: number): void {
  const min = -(auditEntries.value.length - 1);
  replayStep.value = Math.min(0, Math.max(min, replayStep.value + delta));
}

/** 图上点节点 → 定位到审计行时刻并切换步 */
function handleReplaySelect(at: string): void {
  const idx = auditEntries.value.findIndex((e) => e.at === at);
  if (idx >= 0) {
    replayStep.value = idx - (auditEntries.value.length - 1);
  }
}
const loading = ref(false);
const activeModule = ref("");
/** 深链请求的模块（列表尚未加载时暂存，load 完成后补选） */
const pendingModule = ref("");
/** 当前模块表单值（键 → 编辑态值，布尔以 boolean 承载） */
const form = reactive<Record<string, unknown>>({});
/** 正在保存的模块键；null 表示没有保存进行中 */
const savingModule = ref<string | null>(null);
/** 最近一次保存回执（按模块键记最后一次） */
const lastResult = ref<PolicyCenterApplyResult | null>(null);
/** 模块健康（需重启 / 未应用角标；取不到时为空，不伪造 0） */
const health = ref<PolicyCenterHealthRow[]>([]);
/** 快照文件名（新 → 旧） */
const snapshots = ref<string[]>([]);
/** 快照面板开关 */
const snapshotOpen = ref(false);
/** 快照/回滚/导入的在途标记（按钮 loading） */
const snapshotBusy = ref(false);
const importBusy = ref(false);
/** 隐藏的文件选择框（导入用） */
const fileInput = ref<HTMLInputElement | null>(null);

/** 健康角标：需重启数 / 未应用数 */
const healthBadge = computed(() => {
  const restart = health.value.filter((row) => row.requiresRestart).length;
  const failed = health.value.filter((row) => !row.applied && !row.requiresRestart).length;
  return { restart, failed };
});

/** 当前模块的键元数据（后端未提供时为空对象） */
const keyMetas = computed<Record<string, PolicyKeyMeta>>(() => currentModule.value?.keyMetas ?? {});

/** 取某键的编辑器类型：后端元数据优先，否则按布尔/密钥/文本兜底 */
function editorType(key: string): PolicyKeyMeta["type"] {
  const meta = keyMetas.value[key];
  if (meta?.type) return meta.type;
  if (isSecretKey(key)) return "secret";
  return isBoolValue(form[key]) ? "bool" : "text";
}

/** 枚举键的可选值（中文名优先，未中文化保留原值） */
function enumOptions(key: string): { label: string; value: string }[] {
  return (keyMetas.value[key]?.options ?? []).map((value) => ({ label: labelOf(value), value }));
}

/** 字段说明：后端 hint 优先，其次 i18n 词条 */
function hintOf(key: string): string {
  return keyMetas.value[key]?.hint || fieldHint(key);
}

/** 该键是否需要重启（元数据显式 hot=false） */
function needsRestartKey(key: string): boolean {
  return keyMetas.value[key]?.hot === false;
}

const currentModule = computed(
  () => modules.value.find((m) => m.name === activeModule.value) ?? null,
);

/** 配置键中文显示名（给人用，不是机器键）：i18n 词条 → 本包中文化表 → 原始键兜底 */
function labelOf(key: string): string {
  const i18n = t(`policy.pcenter.labels.${key}`, { default: "" });
  if (i18n) return i18n;
  return POLICY_CONFIG_LABELS[key] ?? key;
}

/** 台账/审计里的模块列显示名（未注册的孤儿模块行保留原始键） */
function moduleNameOf(name: string): string {
  return modules.value.find((m) => m.name === name)?.displayName || name;
}

/** 单个模块健康角标：需重启 / 未生效 */
function moduleRestart(name: string): boolean {
  return health.value.some((h) => h.module === name && h.requiresRestart);
}
function moduleFailed(name: string): boolean {
  return health.value.some((h) => h.module === name && !h.applied && !h.requiresRestart);
}

const moduleKeys = computed(() => currentModule.value?.keys ?? []);

/** 台账行列（registered 为前端派生列：模块是否已注册，孤儿行据此标未生效） */
const columns = computed<ReTableColumn[]>(() => [
  { prop: "module", label: t("policy.pcenter.col.module"), width: 150 },
  { prop: "configKey", label: t("policy.pcenter.col.key"), minWidth: 170 },
  { prop: "configValue", label: t("policy.pcenter.col.value"), minWidth: 180, showOverflowTooltip: true },
  { prop: "valueType", label: t("policy.pcenter.col.type"), width: 100, align: "center" },
  { prop: "registered", label: t("policy.pcenter.col.registered"), width: 100, align: "center" },
  { prop: "updatedAt", label: t("policy.pcenter.col.updatedAt"), width: 170 },
]);

/** 审计列 */
const auditColumns = computed<ReTableColumn[]>(() => [
  { prop: "at", label: t("policy.pcenter.audit.col.at"), width: 170 },
  { prop: "module", label: t("policy.pcenter.col.module"), width: 130 },
  { prop: "configKey", label: t("policy.pcenter.col.key"), minWidth: 150 },
  { prop: "action", label: t("policy.pcenter.audit.col.action"), width: 90, align: "center" },
  { prop: "valueSummary", label: t("policy.pcenter.col.value"), minWidth: 160, showOverflowTooltip: true },
  { prop: "applied", label: t("policy.pcenter.audit.col.applied"), width: 100, align: "center" },
]);

/** 布尔字段判定：当前值是布尔或文本 true/false */
function isBoolValue(value: unknown): boolean {
  return typeof value === "boolean" || value === "true" || value === "false";
}

/** 把后端配置灌进表单（掩码的 ****** 视为未回显，留空等待填写；按元数据归一到控件值类型） */
function fillForm(config: Record<string, unknown>): void {
  for (const key of Object.keys(form)) delete form[key];
  const metas = keyMetas.value;
  for (const [key, value] of Object.entries(config)) {
    if (value === "******") {
      form[key] = "";
      continue;
    }
    const type = metas[key]?.type;
    if (type === "bool") {
      form[key] = value === true || value === "true";
      continue;
    }
    if (type === "number") {
      const num = Number(value);
      form[key] = Number.isFinite(num) ? num : value;
      continue;
    }
    form[key] = value;
  }
}

/** 加载模块台账、行台账与审计流水（审计失败不拖垮主列表） */
async function load(): Promise<void> {
  loading.value = true;
  try {
    const [mods, rowList] = await Promise.all([listPolicyCenterModules(), listPolicyCenterRows()]);
    modules.value = mods.data ?? [];
    const registeredNames = new Set(modules.value.map((m) => m.name));
    rows.value = (rowList.data ?? []).map((row) => ({
      ...row,
      rowKey: `${row.module}::${row.configKey}`,
      registered: registeredNames.has(row.module),
    }));
    if (!activeModule.value && modules.value.length > 0) {
      activeModule.value = modules.value[0].name;
    }
    // 深链竞态：模块列表未到达前 selectModule 会落到 pending，这里补上
    if (pendingModule.value && modules.value.some((m) => m.name === pendingModule.value)) {
      activeModule.value = pendingModule.value;
      pendingModule.value = "";
    }
    syncFormFromModule();
    try {
      const audit = await listPolicyCenterAudit(100);
      auditEntries.value = audit.data ?? [];
    } catch {
      auditEntries.value = [];
    }
    try {
      const res = await getPolicyCenterHealth();
      health.value = res.data ?? [];
    } catch {
      // 健康快照取不到不拖垮主列表（角标隐藏，不显示 0 冒充真实值）
      health.value = [];
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.loadFailed"));
  } finally {
    loading.value = false;
    markReady();
  }
}

/** 切模块时把该模块配置灌进表单 */
function syncFormFromModule(): void {
  const mod = currentModule.value;
  fillForm(mod ? mod.config : {});
}

function handleModuleChange(name: string): void {
  activeModule.value = name;
  pendingModule.value = "";
  syncFormFromModule();
  lastResult.value = null;
}

/**
 * 保存当前模块全部键（整模块提交）
 *
 * <p>密钥字段为空时不提交（避免把掩码/空串写成真实密钥）；
 * 保存后按回执更新提示：已生效显示绿色、需重启显示琥珀色。</p>
 */
async function handleSave(): Promise<void> {
  const module = activeModule.value;
  if (!module || savingModule.value) return;
  const payload: Record<string, unknown> = {};
  for (const key of moduleKeys.value) {
    const value = form[key];
    if (value === undefined || value === null) continue;
    if (isSecretKey(key) && String(value).trim() === "") continue;
    // 列表型字段（逗号分隔文本）原样提交，后端负责落盘与归一
    payload[key] = value;
  }
  savingModule.value = module;
  try {
    // 保存前先整模块校验：任一键被拒直接拦下不提交（后端 save 也会再校验一次）
    const check = await validatePolicyCenter({ module, config: payload });
    if (check.data && !check.data.valid) {
      message.error(t("policy.pcenter.validRejected", { msg: check.data.message }));
      savingModule.value = null;
      return;
    }
    const res = await savePolicyCenterModule(module, payload);
    lastResult.value = res.data ?? null;
    const result = res.data;
    const failedKeys = (result?.results ?? [])
      .filter((r) => !r.applied && !r.requiresRestart)
      .map((r) => r.key)
      .filter(Boolean);
    if (result?.anyFailed || failedKeys.length > 0) {
      message.error(
        t("policy.pcenter.partialFailed", {
          keys: failedKeys.join(", "),
          msg: result?.message ?? "",
        }),
      );
    } else if (result?.anyRestart || result?.requiresRestart) {
      message.warning(t("policy.pcenter.savedRestart", { msg: result.message }));
    } else if (result?.applied) {
      message.success(t("policy.pcenter.savedApplied"));
      emitPolicyLog("center", t("policy.log.event.saved"), { module: activeModule.value });
    } else {
      message.error(result?.message ?? t("policy.pcenter.saveNoApply"));
    }
    await load();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.saveFailed"));
  } finally {
    savingModule.value = null;
  }
}

/** 单键快捷保存（开关切换即存） */
async function handleQuickSave(key: string, value: unknown): Promise<void> {
  const module = activeModule.value;
  if (!module) return;
  try {
    const res = await savePolicyCenterKey({ module, key, value });
    lastResult.value = res.data ?? null;
    if (res.data?.requiresRestart) {
      message.warning(t("policy.pcenter.savedRestart", { msg: res.data.message }));
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.saveFailed"));
    syncFormFromModule();
  }
}

/** 重新应用当前模块配置 */
async function handleReapply(): Promise<void> {
  const module = activeModule.value;
  if (!module) return;
  try {
    const res = await applyPolicyCenterModule(module);
    lastResult.value = res.data ?? null;
    message.success(t("policy.pcenter.reapplied"));
    emitPolicyLog("center", t("policy.log.event.applied"), { module });
    await load();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.saveFailed"));
  }
}

/** 是否密钥键（与后端掩码口径一致） */
function isSecretKey(key: string): boolean {
  return /key|secret|password|token/i.test(key) && !/tokenName|cookieName|alias/i.test(key);
}

/** 字段说明（i18n 词条；无词条时由 hintOf 回退后端 hint） */
function fieldHint(key: string): string {
  return t(`policy.pcenter.fields.${key}`, { default: "" }) || "";
}

/** 导出当前台账为 JSON 文件（密钥默认掩码；要明文走 includeSecrets） */
async function handleExport(): Promise<void> {
  try {
    const res = await exportPolicyCenter(false);
    const payload = res.data ?? { rows: [], count: 0, exportedAt: "" };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `policy-center-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
    link.click();
    URL.revokeObjectURL(url);
    message.success(t("policy.pcenter.exported", { count: payload.count }));
    emitPolicyLog("center", t("policy.log.event.exported"), { count: payload.count });
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.exportFailed"));
  }
}

/** 打开系统文件选择框（导入入口） */
function handleImportPick(): void {
  fileInput.value?.click();
}

/** 读取选中的 JSON 并逐行导入（导入前确认，逐行回执汇总） */
async function handleImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  let rows: PolicyCenterRow[] = [];
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as { rows?: PolicyCenterRow[] } | PolicyCenterRow[];
    rows = Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
  } catch {
    message.error(t("policy.pcenter.importParseFailed"));
    return;
  }
  if (rows.length === 0) {
    message.warning(t("policy.pcenter.importEmpty"));
    return;
  }
  try {
    await message.confirm(
      t("policy.pcenter.importBody", { count: rows.length }),
      t("policy.pcenter.importTitle"),
      t("policy.common.save"),
      t("policy.common.cancel"),
      "warning",
    );
  } catch {
    return;
  }
  importBusy.value = true;
  try {
    const res = await importPolicyCenter(rows);
    const data = res.data;
    const failed = (data?.results ?? []).filter((r) => !r.applied && !r.requiresRestart).length;
    if (failed > 0 || data?.anyFailed) {
      message.warning(t("policy.pcenter.importPartial", { failed, total: data?.total ?? rows.length }));
    } else {
      message.success(t("policy.pcenter.imported", { total: data?.total ?? rows.length }));
      emitPolicyLog("center", t("policy.log.event.imported"), { total: data?.total ?? rows.length });
    }
    await load();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.importFailed"));
  } finally {
    importBusy.value = false;
  }
}

/** 打开快照面板并刷新快照列表 */
async function openSnapshots(): Promise<void> {
  snapshotOpen.value = true;
  await refreshSnapshots();
}

/** 拉取快照列表（失败只提示，不关面板） */
async function refreshSnapshots(): Promise<void> {
  try {
    const res = await listPolicyCenterSnapshots();
    snapshots.value = res.data ?? [];
  } catch (error) {
    snapshots.value = [];
    message.error(error instanceof Error ? error.message : t("policy.pcenter.snapshotFailed"));
  }
}

/** 立即留一份快照 */
async function handleSnapshot(): Promise<void> {
  snapshotBusy.value = true;
  try {
    const res = await snapshotPolicyCenter();
    snapshots.value = res.data ?? [];
    message.success(t("policy.pcenter.snapshotTaken"));
    emitPolicyLog("center", t("policy.log.event.snapshot"), { snapshots: (snapshots.value ?? []).length });
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.snapshotFailed"));
  } finally {
    snapshotBusy.value = false;
  }
}

/** 回滚到指定快照（确认后执行，结果逐模块展示） */
async function handleRollback(name: string): Promise<void> {
  try {
    await message.confirm(
      t("policy.pcenter.rollbackBody", { name }),
      t("policy.pcenter.rollbackTitle"),
      t("policy.pcenter.rollback"),
      t("policy.common.cancel"),
      "warning",
    );
  } catch {
    return;
  }
  snapshotBusy.value = true;
  try {
    const res = await rollbackPolicyCenter(name);
    const failed = (res.data?.results ?? []).filter((r) => !r.applied && !r.requiresRestart).length;
    if (failed > 0 || res.data?.anyFailed) {
      message.warning(t("policy.pcenter.rollbackPartial", { failed }));
    } else {
      message.success(t("policy.pcenter.rollbackDone", { name }));
      emitPolicyLog("center", t("policy.log.event.rollback"), { name });
      snapshotOpen.value = false;
    }
    await load();
    await refreshSnapshots();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.rollbackFailed"));
  } finally {
    snapshotBusy.value = false;
  }
}

/** 策略变更 socket 推送 → 静默刷新（他人保存后页面自动跟上，不置 loading） */
let unsubscribePolicy: (() => void) | null = null;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;

function subscribePolicyChanges(): void {
  try {
    const service = useSocketService();
    if (!service) return;
    unsubscribePolicy = service.subscribe("policy", "change", () => {
      // 一次整模块保存会连发多条事件：合并 400ms 只刷一次
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        void load();
      }, 400);
    });
  } catch {
    // 宿主未提供 socket 时不订阅（页面仍可手动刷新）
    unsubscribePolicy = null;
  }
}

onMounted(subscribePolicyChanges);
onBeforeUnmount(() => {
  unsubscribePolicy?.();
  unsubscribePolicy = null;
  if (reloadTimer) clearTimeout(reloadTimer);
});

/** 供父级深链：选中模块并灌表单（模块列表未加载时记 pending，load 完成后补选） */
function selectModule(name: string): void {
  if (modules.value.some((m) => m.name === name)) {
    activeModule.value = name;
    syncFormFromModule();
    lastResult.value = null;
    pendingModule.value = "";
    return;
  }
  pendingModule.value = name;
}

defineExpose({ reload: load, selectModule });

void load();
</script>

<template>
  <div class="pcenter">
    <div class="pcenter__layout">
      <!-- 左侧模块菜单：每个策略模块一个菜单项（组件化），不再用下拉（2026-12-21 定版） -->
      <nav v-if="modules.length" class="pcenter__rail" :aria-label="t('policy.nav.aria')">
        <button
          v-for="m in modules"
          :key="m.name"
          type="button"
          class="pcenter__rail-item"
          :class="{ 'is-active': activeModule === m.name }"
          @click="handleModuleChange(m.name)"
        >
          <span class="pcenter__rail-name">{{ m.displayName }}</span>
          <ReTag v-if="moduleRestart(m.name)" type="warning">{{ t("policy.pcenter.resultRestart") }}</ReTag>
          <ReTag v-else-if="moduleFailed(m.name)" type="danger">{{ t("policy.pcenter.resultFailed") }}</ReTag>
        </button>
      </nav>

      <div class="pcenter__main">
        <div class="pcenter__bar">
          <ReTag v-if="healthBadge.restart > 0" type="warning">
            {{ t("policy.pcenter.healthRestart", { count: healthBadge.restart }) }}
          </ReTag>
          <ReTag v-if="healthBadge.failed > 0" type="danger">
            {{ t("policy.pcenter.healthFailed", { count: healthBadge.failed }) }}
          </ReTag>
          <span class="pcenter__spacer" />
          <ReButton
            layout="square"
            icon="Download"
            :tip="t('policy.pcenter.export')"
            :aria-label="t('policy.pcenter.export')"
            @click="handleExport"
          >
            {{ t("policy.pcenter.export") }}
          </ReButton>
          <ReButton
            layout="square"
            icon="Upload"
            :loading="importBusy"
            :tip="t('policy.pcenter.import')"
            :aria-label="t('policy.pcenter.import')"
            @click="handleImportPick"
          >
            {{ t("policy.pcenter.import") }}
          </ReButton>
          <ReButton
            layout="square"
            icon="Clock"
            :tip="t('policy.pcenter.snapshot')"
            :aria-label="t('policy.pcenter.snapshot')"
            @click="openSnapshots"
          >
            {{ t("policy.pcenter.snapshot") }}
          </ReButton>
          <ReButton layout="square" icon="Refresh" :loading="loading" :tip="t('policy.hero.refresh')" :aria-label="t('policy.hero.refresh')" @click="load" />
          <input ref="fileInput" type="file" accept=".json,application/json" class="pcenter__file" @change="handleImportFile" />
        </div>

    <div v-if="lastResult" class="pcenter__result" :class="{ 'is-restart': lastResult.requiresRestart, 'is-failed': !lastResult.applied && !lastResult.requiresRestart }">
      <ReTag :type="lastResult.requiresRestart ? 'warning' : lastResult.applied ? 'success' : 'danger'">
        {{
          lastResult.requiresRestart
            ? t("policy.pcenter.resultRestart")
            : lastResult.applied
              ? t("policy.pcenter.resultApplied")
              : t("policy.pcenter.resultFailed")
        }}
      </ReTag>
      <span>{{ lastResult.message }}</span>
    </div>

    <el-form v-if="currentModule" label-width="180px" class="pcenter__form">
      <template v-for="key in moduleKeys" :key="key">
        <el-form-item :label="labelOf(key)">
          <template v-if="editorType(key) === 'bool'">
            <ReSegmented
              :model-value="form[key] as string | number | boolean | undefined"
              @update:model-value="(value: string | number | boolean | undefined) => { form[key] = value; }"
              :options="[
                { label: t('policy.common.enable'), value: true },
                { label: t('policy.common.disabled'), value: false },
              ]"
              @change="(v: string | number | boolean) => handleQuickSave(key, v)"
            />
          </template>
          <ReSegmented
            v-else-if="editorType(key) === 'enum'"
            :model-value="form[key] as string | number | boolean | undefined"
            @update:model-value="(value: string | number | boolean | undefined) => { form[key] = value; }"
            :options="enumOptions(key)"
          />
          <ReInputNumber
            v-else-if="editorType(key) === 'number'"
            :model-value="typeof form[key] === 'number' ? form[key] as number : undefined"
            @update:model-value="(value: number | null | undefined) => { form[key] = value; }"
            layout="modern"
            :min="keyMetas[key]?.min ?? undefined"
            :max="keyMetas[key]?.max ?? undefined"
            class="pcenter__control"
          />
          <ReInput
            v-else
            :model-value="typeof form[key] === 'string' ? form[key] as string : undefined"
            @update:model-value="(value: string | number | null | undefined) => { form[key] = value ?? ''; }"
            :type="editorType(key) === 'secret' ? 'password' : 'text'"
            :placeholder="editorType(key) === 'secret'
              ? t('policy.pcenter.secretPlaceholder')
              : editorType(key) === 'list' ? t('policy.pcenter.listPlaceholder') : ''"
            show-password
            clearable
            class="pcenter__control"
          />
          <el-tooltip v-if="hintOf(key)" :content="hintOf(key)" placement="top">
            <el-icon :size="14" class="pcenter__hint-icon"><InfoFilled /></el-icon>
          </el-tooltip>
          <ReTag v-if="needsRestartKey(key)" type="warning">{{ t("policy.pcenter.resultRestart") }}</ReTag>
        </el-form-item>
      </template>
    </el-form>

    <div v-else-if="ready" class="pcenter__empty">{{ t("policy.pcenter.noModule") }}</div>

    <div class="pcenter__actions">
      <ReButton layout="square" icon="Refresh" :tip="t('policy.pcenter.reapply')" :aria-label="t('policy.pcenter.reapply')" @click="handleReapply">
        {{ t("policy.pcenter.reapply") }}
      </ReButton>
      <ReButton
        layout="square"
        type="primary"
        icon="Check"
        :loading="savingModule === activeModule"
        :tip="t('policy.common.save')"
        :aria-label="t('policy.common.save')"
        @click="handleSave"
      >
        {{ t("policy.common.save") }}
      </ReButton>
    </div>

    <div class="pcenter__ledger">
      <div class="pcenter__ledger-title">{{ t("policy.pcenter.ledgerTitle") }}</div>
      <ReTable
        :data="rows"
        :columns="columns"
        :loading="loading"
        :pagination="false"
        :layout-switch="false"
        :toolbar-config="TABLE_TOOLBAR"
        row-key="rowKey"
        table-id="policy-center-rows"
      >
        <template #col-module="{ row }">
          <span>{{ moduleNameOf(row.module) }}</span>
        </template>
        <template #col-configKey="{ row }">
          <span class="pcenter__key-cell">
            <span class="pcenter__key-label">{{ labelOf(row.configKey) }}</span>
            <span class="pcenter__key-raw">{{ row.configKey }}</span>
          </span>
        </template>
        <template #col-registered="{ row }">
          <ReTag v-if="row.registered" type="success">{{ t("policy.pcenter.registeredYes") }}</ReTag>
          <ReTag v-else type="warning">{{ t("policy.pcenter.registeredNo") }}</ReTag>
        </template>
        <template #empty>
          <p v-if="ready">{{ t("policy.pcenter.ledgerEmpty") }}</p>
        </template>
      </ReTable>
    </div>

    <div class="pcenter__ledger">
      <div class="pcenter__ledger-title">{{ t("policy.pcenter.auditTitle") }}</div>
      <PolicyReplayGraph
        v-if="auditEntries.length > 1"
        :entries="auditEntries"
        :step="replayStep"
        @select="handleReplaySelect"
      />
      <div v-if="auditEntries.length > 1" class="pcenter__replay-bar">
        <ReButton layout="square" icon="ArrowLeft" :tip="t('policy.pcenter.replay.prev')" :aria-label="t('policy.pcenter.replay.prev')" @click="stepReplay(-1)" />
        <span class="pcenter__replay-pos">{{ t("policy.pcenter.replay.position", { at: replayCurrentAt }) }}</span>
        <ReButton layout="square" icon="ArrowRight" :tip="t('policy.pcenter.replay.next')" :aria-label="t('policy.pcenter.replay.next')" @click="stepReplay(1)" />
      </div>
      <ReTable
        :data="auditEntries"
        :columns="auditColumns"
        :loading="loading"
        :pagination="false"
        :layout-switch="false"
        :toolbar-config="TABLE_TOOLBAR"
        table-id="policy-center-audit"
        row-key="at"
      >
        <template #col-module="{ row }">
          <span>{{ moduleNameOf(row.module) }}</span>
        </template>
        <template #col-configKey="{ row }">
          <span class="pcenter__key-cell">
            <span class="pcenter__key-label">{{ labelOf(row.configKey) }}</span>
            <span class="pcenter__key-raw">{{ row.configKey }}</span>
          </span>
        </template>
        <template #col-applied="{ row }">
          <ReTag :type="row.applied ? 'success' : row.requiresRestart ? 'warning' : 'danger'">
            {{
              row.applied
                ? t("policy.pcenter.resultApplied")
                : row.requiresRestart
                  ? t("policy.pcenter.resultRestart")
                  : t("policy.pcenter.resultFailed")
            }}
          </ReTag>
        </template>
        <template #empty>
          <p v-if="ready">{{ t("policy.pcenter.auditEmpty") }}</p>
        </template>
      </ReTable>
      </div><!-- /pcenter__ledger -->
    </div><!-- /pcenter__main -->
  </div><!-- /pcenter__layout -->

    <el-dialog v-model="snapshotOpen" :title="t('policy.pcenter.snapshotTitle')" width="560px" append-to-body>
      <p class="pcenter__snap-tip">{{ t("policy.pcenter.snapshotTip") }}</p>
      <div v-if="snapshots.length === 0" class="pcenter__snap-empty">{{ t("policy.pcenter.snapshotEmpty") }}</div>
      <div v-else class="pcenter__snap-list">
        <div v-for="name in snapshots" :key="name" class="pcenter__snap-row">
          <span class="pcenter__snap-name">{{ name }}</span>
          <ReButton
            layout="square"
            type="primary"
            icon="RefreshLeft"
            :loading="snapshotBusy"
            :tip="t('policy.pcenter.rollback')"
            :aria-label="t('policy.pcenter.rollbackTo', { name })"
            @click="handleRollback(name)"
          />
        </div>
      </div>
      <template #footer>
        <div class="pcenter__snap-footer">
          <ReButton
            layout="square"
            type="primary"
            icon="Plus"
            :loading="snapshotBusy"
            :tip="t('policy.pcenter.snapshotTaken')"
            :aria-label="t('policy.pcenter.snapshotNow')"
            @click="handleSnapshot"
          >
            {{ t("policy.pcenter.snapshotNow") }}
          </ReButton>
          <ReButton layout="square" icon="Refresh" :tip="t('policy.hero.refresh')" :aria-label="t('policy.hero.refresh')" @click="refreshSnapshots" />
          <ReButton layout="square" :tip="t('policy.common.cancel')" :aria-label="t('policy.common.cancel')" @click="snapshotOpen = false">
            {{ t("policy.common.cancel") }}
          </ReButton>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.pcenter {
  display: flex;
  flex-direction: column;
}

.pcenter__layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
  min-height: 0;
}

/* 左侧模块菜单：组件化菜单项，替代原来的模块下拉 */
.pcenter__rail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.pcenter__rail-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 6px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.18s ease, color 0.18s ease;
}

.pcenter__rail-item:hover:not(.is-active) {
  background: var(--bg-fill);
  color: var(--text-primary);
}

.pcenter__rail-item.is-active {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-600);
}

.pcenter__rail-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pcenter__main {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.pcenter__bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 台账 / 审计里的键：中文名为主、机器键为副（可追溯，不当作展示主文本） */
.pcenter__key-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.pcenter__key-label {
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pcenter__key-raw {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11px;
  font-family: var(--font-family-mono, monospace);
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media screen and (max-width: 768px) {
  .pcenter__layout { grid-template-columns: 1fr; }
  .pcenter__rail { flex-direction: row; overflow-x: auto; align-items: stretch; }
  .pcenter__rail-item { flex: none; }
}

.pcenter__spacer {
  flex: 1;
}

.pcenter__result {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  font-size: 13px;
  color: var(--text-secondary);

  &.is-restart {
    border-color: var(--sev-p3-border, var(--border-default));
    background: var(--sev-p3-bg, var(--bg-container));
  }

  &.is-failed {
    border-color: var(--sev-p2-border, var(--border-default));
    background: var(--sev-p2-bg, var(--bg-container));
  }
}

.pcenter__form {
  max-width: 760px;
}

.pcenter__control {
  flex: 1 1 auto;
  min-width: 0;
}

.pcenter__file {
  display: none;
}

.pcenter__snap-tip {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--text-tertiary);
}

.pcenter__snap-empty {
  padding: 20px 0;
  text-align: center;
  font-size: 13px;
  color: var(--text-tertiary);
}

.pcenter__snap-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
}

.pcenter__snap-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
}

.pcenter__snap-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pcenter__snap-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.pcenter__hint-icon {
  /* 裸 SVG（未包 el-icon）会按容器撑满，必须显式钉死尺寸；flex 行内也不参与伸缩 */
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  color: var(--text-tertiary);
  cursor: help;
}

.pcenter__empty {
  padding: 28px 0;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 13px;
}

.pcenter__actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.pcenter__ledger-title {
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
</style>
