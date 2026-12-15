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
import { message } from "@repo/core";
import { computed, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import { InfoFilled } from "@element-plus/icons-vue";
import {
  applyPolicyCenterModule,
  deletePolicyCenterKey,
  listPolicyCenterAudit,
  listPolicyCenterModules,
  listPolicyCenterRows,
  savePolicyCenterKey,
  savePolicyCenterModule,
  validatePolicyCenter,
} from "../../../../api/systemApi";
import type {
  PolicyCenterApplyResult,
  PolicyCenterAuditEntry,
  PolicyCenterModule,
  PolicyCenterRow,
} from "../../../../api/systemApi";
import { TABLE_TOOLBAR, useFirstLoadGuard } from "../shared/policyTable";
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
/** 当前模块表单值（键 → 编辑态值，布尔以 boolean 承载） */
const form = reactive<Record<string, unknown>>({});
/** 正在保存的模块键；null 表示没有保存进行中 */
const savingModule = ref<string | null>(null);
/** 最近一次保存回执（按模块键记最后一次） */
const lastResult = ref<PolicyCenterApplyResult | null>(null);

const moduleOptions = computed(() =>
  modules.value.map((m) => ({ label: m.displayName, value: m.name })),
);

const currentModule = computed(
  () => modules.value.find((m) => m.name === activeModule.value) ?? null,
);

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

/** 把后端配置灌进表单（掩码的 ****** 视为未回显，留空等待填写） */
function fillForm(config: Record<string, unknown>): void {
  for (const key of Object.keys(form)) delete form[key];
  for (const [key, value] of Object.entries(config)) {
    form[key] = value === "******" ? "" : value;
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
    syncFormFromModule();
    try {
      const audit = await listPolicyCenterAudit(100);
      auditEntries.value = audit.data ?? [];
    } catch {
      auditEntries.value = [];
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

/** 删除单个键并回落默认（确认后执行） */
async function handleDeleteKey(key: string): Promise<void> {
  const module = activeModule.value;
  if (!module) return;
  try {
    await message.confirm(
      t("policy.pcenter.deleteBody", { key }),
      t("policy.common.deleteConfirm"),
      t("policy.common.remove"),
      t("policy.common.cancel"),
      "warning",
    );
  } catch {
    return;
  }
  try {
    const res = await deletePolicyCenterKey(module, key);
    lastResult.value = res.data ?? null;
    message.success(t("policy.pcenter.deleted"));
    await load();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.deleteFailed"));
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
    await load();
  } catch (error) {
    message.error(error instanceof Error ? error.message : t("policy.pcenter.saveFailed"));
  }
}

/** 是否密钥键（与后端掩码口径一致） */
function isSecretKey(key: string): boolean {
  return /key|secret|password|token/i.test(key) && !/tokenName|cookieName|alias/i.test(key);
}

/** 字段说明（suffix 提示；无说明时不渲染图标） */
function fieldHint(key: string): string {
  return t(`policy.pcenter.fields.${key}`, { default: "" }) || "";
}

/** 供父级深链：选中模块并灌表单（模块不存在时忽略） */
function selectModule(name: string): void {
  if (modules.value.some((m) => m.name === name)) {
    activeModule.value = name;
    syncFormFromModule();
    lastResult.value = null;
  }
}

defineExpose({ reload: load, selectModule });

void load();
</script>

<template>
  <div class="pcenter">
    <div class="pcenter__bar">
      <ReSelect
        v-model="activeModule"
        :options="moduleOptions"
        :placeholder="t('policy.pcenter.pickModule')"
        aria-label="策略模块"
        style="width: 240px"
        @change="handleModuleChange"
      />
      <span v-if="currentModule" class="pcenter__module-name">{{ currentModule.displayName }}</span>
      <span class="pcenter__spacer" />
      <ReButton layout="square" icon="Refresh" :loading="loading" :tip="t('policy.hero.refresh')" :aria-label="t('policy.hero.refresh')" @click="load" />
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
        <el-form-item :label="key">
          <template v-if="isBoolValue(form[key])">
            <ReSegmented
              v-model="form[key]"
              :options="[
                { label: t('policy.common.enable'), value: true },
                { label: t('policy.common.disabled'), value: false },
              ]"
              @change="(v) => handleQuickSave(key, v)"
            />
          </template>
          <ReInput
            v-else
            v-model="form[key]"
            :type="isSecretKey(key) ? 'password' : 'text'"
            :placeholder="isSecretKey(key) ? t('policy.pcenter.secretPlaceholder') : ''"
            show-password
            clearable
          >
            <template v-if="fieldHint(key)" #suffix>
              <el-tooltip :content="fieldHint(key)" placement="top">
                <InfoFilled class="pcenter__hint-icon" />
              </el-tooltip>
            </template>
          </ReInput>
          <ReButton
            layout="square"
            icon="Delete"
            type="danger"
            :tip="t('policy.common.remove')"
            :aria-label="t('policy.pcenter.deleteKey', { key })"
            @click="handleDeleteKey(key)"
          />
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
        <template #registered="{ row }">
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
        <template #applied="{ row }">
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
    </div>
  </div>
</template>

<style scoped lang="scss">
.pcenter {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pcenter__bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pcenter__module-name {
  color: var(--text-secondary);
  font-size: 13px;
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

.pcenter__hint-icon {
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
