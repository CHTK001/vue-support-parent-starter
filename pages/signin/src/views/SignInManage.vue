<script setup lang="ts">
/**
 * 管理员签到页面
 *
 * <p>上半部分为用户签到汇总列表；下半部分为经验等级与签到积分规则设置。
 * 经验（XP）= 累计签到积分：积分规则决定每次签到获得多少经验，等级规则把累计经验换算成等级。</p>
 */
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import ReCard from "@repo/ui/re-card";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReSectionHead from "@repo/ui/re-section-head";
import ReSegmented from "@repo/ui/re-segmented";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReButton from "@repo/ui/re-button";
import ReDrawer from "@repo/ui/re-drawer";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import { confirmThen, message } from "@repo/core";
import {
  getLevelConfig,
  getPointsRules,
  pageConfigAudit,
  pageUserSummary,
  rollbackConfigAudit,
  saveLevelConfig,
  updatePointsRule,
} from "../api/signinApi";
import type { SignInConfigAuditItem, SignInLevelConfig, SignInLevelRule, SignInPointsRule } from "../api/types";

const { t } = useI18n();

const columns: ReTableColumn[] = [
  { prop: "displayName", label: "用户", minWidth: 180, slot: "displayName" },
  { prop: "level", label: "等级", width: 150, slot: "level" },
  { prop: "signInDays", label: t("pageCommands.signin.signInDays"), width: 140, slot: "signInDays" },
  { prop: "currentStreak", label: t("pageCommands.signin.currentStreak"), width: 120, slot: "currentStreak" },
  { prop: "totalPoints", label: t("pageCommands.signin.totalPoints"), minWidth: 140, slot: "totalPoints" },
  { prop: "lastSignInDate", label: "最近签到", width: 140, slot: "lastSignInDate" },
];

function summaryDisplayName(row: Record<string, unknown>): string {
  const name = row.displayName ?? row.nickname ?? row.userName;
  return typeof name === "string" && name.trim() ? name.trim() : "用户信息不可用";
}

/** 空态里的「刷新」：走表格自身的 reload，保持分页与列配置不变 */
const summaryTableRef = ref<{ reload: () => Promise<void> | void } | null>(null);
async function reloadSummary(): Promise<void> {
  await summaryTableRef.value?.reload();
}

async function loadSummary({ page, pageSize }: ReTableLoadParams): Promise<RePageResult> {
  const res = await pageUserSummary({ page, pageSize });
  const data = res?.data;
  const records = ((data?.records ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
    ...row,
    displayName: summaryDisplayName(row),
  }));
  return {
    total: data?.total ?? 0,
    data: records,
  };
}

/* ================== 经验等级与积分规则 ================== */

const exporting = ref(false);

/** CSV 单元格转义：含逗号/换行/引号时整体加引号并翻倍引号 */
function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * 导出签到汇总为 CSV（前端分页拉全量后聚合）。
 *
 * <p>只写后端真实返回字段；`displayName` 缺失时由 summaryDisplayName 兜底。
 * 超过 10000 行截断并在 toast 与文件名中明示，不静默丢行。</p>
 */
async function exportSummaryCsv() {
  if (exporting.value) return;
  exporting.value = true;
  const pageSize = 200;
  const maxRows = 10000;
  try {
    const rows: Record<string, unknown>[] = [];
    let page = 1;
    let total = 0;
    while (rows.length < maxRows) {
      const res = await pageUserSummary({ page, pageSize });
      const data = res?.data;
      total = data?.total ?? 0;
      const batch = ((data?.records ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
        ...row,
        displayName: summaryDisplayName(row),
      }));
      rows.push(...batch);
      if (batch.length < pageSize || rows.length >= total) break;
      page += 1;
    }
    if (!rows.length) {
      message.warning("当前没有可导出的签到汇总数据");
      return;
    }
    const header = ["用户", "等级", "累计签到天数", "累计积分", "当前连续", "最长连续", "最近签到日期"];
    const lines = [header.map(csvCell).join(",")];
    for (const row of rows.slice(0, maxRows)) {
      lines.push(
        [row.displayName, row.level, row.signInDays, row.totalPoints, row.currentStreak, row.maxStreak, row.lastSignInDate]
          .map(csvCell)
          .join(","),
      );
    }
    // BOM + CRLF：Excel 直接打开不乱码
    const csv = "\ufeff" + lines.join("\r\n");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `签到汇总-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    if (total > rows.length) {
      message.warning(`已导出前 ${rows.length} 行（共 ${total} 行），超出上限已截断`);
    } else {
      message.success(`已导出 ${rows.length} 行签到汇总`);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "导出失败");
  } finally {
    exporting.value = false;
  }
}

const levelConfig = ref<SignInLevelConfig>({ enabled: true, rules: [] });
const pointsRules = ref<SignInPointsRule[]>([]);
const configLoading = ref(false);
const configError = ref(false);
const savingLevel = ref(false);
const savingPoints = ref(false);

/** 配置审计抽屉：分页展示等级/积分规则变更的操作人与前后快照 */
const auditVisible = ref(false);
const auditRows = ref<SignInConfigAuditItem[]>([]);
const auditLoading = ref(false);
const auditFailed = ref(false);
const auditPage = ref(1);
const auditTotal = ref(0);
const auditActionFilter = ref("");

async function loadAudit() {
  auditLoading.value = true;
  auditFailed.value = false;
  try {
    const res = await pageConfigAudit({
      action: auditActionFilter.value || undefined,
      page: auditPage.value,
      pageSize: 20,
    });
    const data = res?.data;
    auditRows.value = (data?.records ?? []) as SignInConfigAuditItem[];
    auditTotal.value = data?.total ?? 0;
  } catch {
    auditFailed.value = true;
  } finally {
    auditLoading.value = false;
  }
}

function openAudit() {
  auditVisible.value = true;
  auditPage.value = 1;
  void loadAudit();
}

function auditActionLabel(action: string): string {
  if (action === "LEVEL_CONFIG") return "等级配置";
  if (action === "POINTS_RULE") return "积分规则";
  if (action === "ROLLBACK") return "回滚";
  return action;
}

/** 该审计行是否可作为回滚目标：只回滚等级配置/积分规则，且必须有变更前快照 */
function auditRollbackable(row: SignInConfigAuditItem): boolean {
  const action = String(row.action ?? "");
  if (action !== "LEVEL_CONFIG" && action !== "POINTS_RULE") return false;
  return !!row.beforeJson && row.beforeJson.trim().length > 2;
}

const auditRollingId = ref<number | string | null>(null);

/** 识别「后端尚无回滚端点」：404/405，或报文明确不支持 */
function isRollbackUnsupported(err: unknown): boolean {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  if (status === 404 || status === 405) return true;
  const text = (err as Error | null)?.message ?? "";
  return /404|405|不支持|not\s*found|not\s*implemented/i.test(text);
}

/**
 * 回滚到该审计版本。
 *
 * <p>后端端点未部署时明确提示「后端未支持」，不写入任何配置；
 * 成功后回读等级配置、积分规则与审计列表。</p>
 */
async function rollbackAudit(row: SignInConfigAuditItem) {
  if (!auditRollbackable(row) || auditRollingId.value !== null) return;
  const label = auditActionLabel(String(row.action ?? ""));
  const confirmed = await confirmThen(
    message.confirm,
    `确定把「${label}」回滚到 ${row.createTime || "该版本"} 的变更前快照？将覆盖当前配置，并写入一条回滚审计。`,
    "回滚配置",
  );
  if (!confirmed) return;
  auditRollingId.value = row.id;
  try {
    await rollbackConfigAudit(row.id);
    message.success("已回滚到该版本，配置与审计已重新加载");
    void loadAudit();
    await loadLevelSettings();
  } catch (e) {
    if (isRollbackUnsupported(e)) {
      message.warning("后端未提供回滚能力（需部署含 POST /signin/config-audit/{id}/rollback 的版本），本次未修改配置");
    } else {
      message.error((e as Error)?.message ?? "回滚失败");
    }
  } finally {
    auditRollingId.value = null;
  }
}

function parseAuditJson(text?: string | null): string {
  if (!text) return "—";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

const enabledOptions = computed(() => [
  { label: t("pageCommands.signin.enabledOn"), value: "on" },
  { label: t("pageCommands.signin.enabledOff"), value: "off" },
]);

const statusOptions = computed(() => [
  { label: t("pageCommands.signin.statusOn"), value: "on" },
  { label: t("pageCommands.signin.statusOff"), value: "off" },
]);

function pointsTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    DAILY_SIGN: t("pageCommands.signin.pointsDailySign"),
    STREAK_BONUS_3: t("pageCommands.signin.pointsStreak3"),
    STREAK_BONUS_7: t("pageCommands.signin.pointsStreak7"),
    STREAK_BONUS_30: t("pageCommands.signin.pointsStreak30"),
  };
  return labels[type] ?? type;
}

/** 统一整理等级规则：按经验门槛升序并重排等级序号 */
function normalizeRules(rules: SignInLevelRule[]): SignInLevelRule[] {
  return rules
    .slice()
    .sort((a, b) => (a.xpThreshold ?? 0) - (b.xpThreshold ?? 0))
    .map((rule, index) => ({
      ...rule,
      levelNo: index + 1,
      xpThreshold: rule.xpThreshold ?? 0,
      title: rule.title ?? "",
      status: rule.status ?? 1,
    }));
}

async function loadLevelSettings() {
  configLoading.value = true;
  configError.value = false;
  try {
    const [configRes, pointsRes] = await Promise.all([getLevelConfig(), getPointsRules()]);
    const config = configRes?.data;
    levelConfig.value = {
      enabled: config?.enabled ?? true,
      rules: normalizeRules(config?.rules ?? []),
    };
    pointsRules.value = (pointsRes?.data ?? []).map((rule) => ({
      ...rule,
      description: rule.description ?? "",
      status: rule.status ?? 1,
    }));
  } catch {
    configError.value = true;
  } finally {
    configLoading.value = false;
  }
}

function addLevelRule() {
  const last = levelConfig.value.rules[levelConfig.value.rules.length - 1];
  const levelNo = levelConfig.value.rules.length + 1;
  levelConfig.value.rules.push({
    id: null,
    levelNo,
    xpThreshold: (last?.xpThreshold ?? 0) + 100,
    title: `Lv.${levelNo}`,
    status: 1,
  });
}

async function removeLevelRule(index: number) {
  if (levelConfig.value.rules.length <= 1) {
    message.warning("至少保留一个等级");
    return;
  }
  const rule = levelConfig.value.rules[index];
  const confirmed = await confirmThen(
    message.confirm,
    `确定删除 Lv.${index + 1}「${rule?.title ?? ""}」？保存前可重新添加。`,
    "删除等级",
  );
  if (!confirmed) return;
  levelConfig.value.rules.splice(index, 1);
  levelConfig.value.rules.forEach((item, ruleIndex) => {
    item.levelNo = ruleIndex + 1;
  });
}

async function handleSaveLevels() {
  if (savingLevel.value) return;
  const rules = normalizeRules(levelConfig.value.rules);
  if (!rules.length) {
    message.warning("至少保留一个等级");
    return;
  }
  if (rules[0]?.xpThreshold !== 0) {
    message.warning("第 1 级的经验门槛必须为 0");
    return;
  }
  for (let i = 1; i < rules.length; i++) {
    if ((rules[i]?.xpThreshold ?? 0) <= (rules[i - 1]?.xpThreshold ?? 0)) {
      message.warning("等级经验门槛必须严格递增");
      return;
    }
  }
  const switchText = levelConfig.value.enabled ? "开启" : "关闭";
  const confirmed = await confirmThen(
    message.confirm,
    `确定保存经验等级设置（${switchText}，${rules.length} 个等级）？门槛将立即影响所有用户等级。`,
    "保存等级设置",
  );
  if (!confirmed) return;
  savingLevel.value = true;
  try {
    const res = await saveLevelConfig({ enabled: levelConfig.value.enabled, rules });
    const saved = res?.data;
    levelConfig.value = {
      enabled: saved?.enabled ?? levelConfig.value.enabled,
      rules: normalizeRules(saved?.rules ?? rules),
    };
    message.success("经验等级设置已保存");
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    savingLevel.value = false;
  }
}

async function handleSavePoints() {
  if (savingPoints.value) return;
  const confirmed = await confirmThen(
    message.confirm,
    `确定保存 ${pointsRules.value.length} 条积分规则？新值将立即影响后续签到发放与等级计算。`,
    "保存积分规则",
  );
  if (!confirmed) return;
  savingPoints.value = true;
  try {
    const results = await Promise.allSettled(
      pointsRules.value.map((rule) => {
        const payload = {
          points: rule.points,
          description: rule.description ?? "",
          status: rule.status,
        };
        return updatePointsRule(rule.id, payload);
      }),
    );
    let succeeded = 0;
    let failed = 0;
    results.forEach((result, index) => {
      if (result.status !== "fulfilled") {
        failed += 1;
        return;
      }
      const updated = result.value?.data;
      if (updated && pointsRules.value[index]) {
        pointsRules.value[index] = {
          ...pointsRules.value[index],
          ...updated,
          description: updated.description ?? "",
        };
      }
      succeeded += 1;
    });
    if (failed) {
      message.warning(`积分规则保存完成：成功 ${succeeded} 条，失败 ${failed} 条，请检查失败项后重试`);
    } else {
      message.success("积分规则已保存");
    }
  } finally {
    savingPoints.value = false;
  }
}

onMounted(() => {
  void loadLevelSettings();
});
</script>

<template>
  <div class="system-page">
    <div class="system-page__header">
      <div>
        <p class="system-page__title">{{ t("pageCommands.signin.summaryTitle") }}</p>
        <p class="system-page__subtitle">{{ t("pageCommands.signin.summaryDescription") }}</p>
      </div>
      <div class="system-page__actions">
        <ReButton icon="Download" :loading="exporting" @click="exportSummaryCsv">导出 CSV</ReButton>
      </div>
    </div>

    <ReCard class="system-page__card" :padding="16" :is-flex="false">
      <ReTable
        ref="summaryTableRef"
        table-id="signin-summary"
        :loader="loadSummary"
        :columns="columns"
        :pagination="true"
        row-key="userId"
      >
        <template #empty>
          <div class="page-empty">
            <span class="page-empty__icon"><ReIcon name="Calendar" :size="22" /></span>
            <span class="page-empty__title">还没有签到记录</span>
            <span class="page-empty__desc">用户在「我的签到」完成签到后，汇总会在这里按用户聚合展示。</span>
            <span class="page-empty__actions">
              <ReButton icon="Refresh" @click="reloadSummary">刷新</ReButton>
            </span>
          </div>
        </template>
        <template #displayName="{ row }">
          <span>{{ row.displayName || "用户信息不可用" }}</span>
        </template>
        <template #level="{ row }">
          <span v-if="row.level != null">Lv.{{ row.level }} {{ row.levelTitle ?? "" }}</span>
          <span v-else>—</span>
        </template>
        <template #signInDays="{ row }">
          <ReTag type="primary" effect="plain" class="metric-tag metric-tag--days">{{ row.signInDays }}</ReTag>
        </template>
        <template #currentStreak="{ row }">
          <span v-if="row.currentStreak != null">{{ row.currentStreak }} 天</span>
          <span v-else>—</span>
        </template>
        <template #totalPoints="{ row }">
          <ReTag type="warning" effect="plain" class="metric-tag metric-tag--points">{{ row.totalPoints }}</ReTag>
        </template>
        <template #lastSignInDate="{ row }">
          <span v-if="row.lastSignInDate">{{ row.lastSignInDate }}</span>
          <span v-else>—</span>
        </template>
      </ReTable>
    </ReCard>

    <ReCard class="system-page__card settings-card" :padding="16" :is-flex="false">
      <ReSectionHead
        :title="t('pageCommands.signin.xpSettingsTitle')"
        :description="t('pageCommands.signin.xpSettingsDescription')"
      />

      <div v-if="configLoading" class="settings-loading">{{ t("pageCommands.signin.loadingSettings") }}</div>
      <ReErrorState
        v-else-if="configError"
        class="settings-error"
        size="compact"
        :title="t('pageCommands.signin.settingsLoadFailedTitle')"
        :description="t('pageCommands.signin.settingsLoadFailedDescription')"
        :retry-text="t('pageCommands.signin.retry')"
        @retry="loadLevelSettings"
      />
      <div v-else class="settings-body">
        <section class="settings-section">
          <div class="settings-row">
            <div>
              <p class="settings-label">{{ t("pageCommands.signin.experienceLevels") }}</p>
              <p class="settings-hint">{{ t("pageCommands.signin.experienceLevelsHint") }}</p>
            </div>
            <ReSegmented
              :model-value="levelConfig.enabled ? 'on' : 'off'"
              :options="enabledOptions"
              @update:model-value="(value: string | number | boolean) => (levelConfig.enabled = value === 'on')"
            />
          </div>

          <div class="rule-table">
            <div class="rule-table__head rule-table__row--levels">
              <span>{{ t("pageCommands.signin.levelColumn") }}</span>
              <span>{{ t("pageCommands.signin.xpThresholdColumn") }}</span>
              <span>{{ t("pageCommands.signin.titleColumn") }}</span>
              <span>{{ t("pageCommands.signin.statusColumn") }}</span>
              <span />
            </div>
            <div
              v-for="(rule, index) in levelConfig.rules"
              :key="`level-${index}`"
              class="rule-table__row rule-table__row--levels"
            >
              <span class="rule-level">Lv.{{ index + 1 }}</span>
              <ReInputNumber
                :model-value="rule.xpThreshold"
                :min="0"
                :controls="false"
                @update:model-value="(value: number | null | undefined) => (rule.xpThreshold = value ?? null)"
              />
              <ReInput
                :model-value="rule.title ?? ''"
                :placeholder="t('pageCommands.signin.levelTitlePlaceholder')"
                @update:model-value="(value: string | number | null | undefined) => (rule.title = String(value ?? ''))"
              />
              <ReSegmented
                :model-value="rule.status === 1 ? 'on' : 'off'"
                :options="statusOptions"
                size="small"
                @update:model-value="(value: string | number | boolean) => (rule.status = value === 'on' ? 1 : 0)"
              />
              <ReButton
                layout="square"
                type="danger"
                icon="Delete"
                :tip="t('pageCommands.signin.removeLevel')"
                :aria-label="t('pageCommands.signin.removeLevel')"
                @click="removeLevelRule(index)"
              />
            </div>
          </div>

          <div class="settings-actions">
            <ReButton icon="Plus" @click="addLevelRule">{{ t("pageCommands.signin.addLevel") }}</ReButton>
            <ReButton type="primary" icon="Check" :loading="savingLevel" @click="handleSaveLevels">
              {{ t("pageCommands.signin.saveLevelSettings") }}
            </ReButton>
          </div>
        </section>

        <section class="settings-section">
          <div class="settings-row">
            <div>
              <p class="settings-label">{{ t("pageCommands.signin.xpRulesTitle") }}</p>
              <p class="settings-hint">{{ t("pageCommands.signin.xpRulesHint") }}</p>
            </div>
            <ReButton icon="Document" @click="openAudit">配置审计</ReButton>
          </div>

          <div class="rule-table">
            <div class="rule-table__head rule-table__row--points">
              <span>{{ t("pageCommands.signin.ruleColumn") }}</span>
              <span>{{ t("pageCommands.signin.xpColumn") }}</span>
              <span>{{ t("pageCommands.signin.descriptionColumn") }}</span>
              <span>{{ t("pageCommands.signin.statusColumn") }}</span>
            </div>
            <div v-for="rule in pointsRules" :key="rule.id" class="rule-table__row rule-table__row--points">
              <span class="rule-name">{{ pointsTypeLabel(rule.type) }}</span>
              <ReInputNumber
                :model-value="rule.points"
                :min="0"
                :controls="false"
                @update:model-value="(value: number | null | undefined) => (rule.points = value ?? 0)"
              />
              <ReInput
                :model-value="rule.description ?? ''"
                :placeholder="t('pageCommands.signin.ruleDescriptionPlaceholder')"
                @update:model-value="(value: string | number | null | undefined) => (rule.description = String(value ?? ''))"
              />
              <ReSegmented
                :model-value="rule.status === 1 ? 'on' : 'off'"
                :options="statusOptions"
                size="small"
                @update:model-value="(value: string | number | boolean) => (rule.status = value === 'on' ? 1 : 0)"
              />
            </div>
          </div>

          <div class="settings-actions">
            <ReButton
              type="primary"
              icon="Check"
              :loading="savingPoints"
              :disabled="!pointsRules.length"
              @click="handleSavePoints"
            >
              {{ t("pageCommands.signin.saveXpRules") }}
            </ReButton>
          </div>
        </section>
      </div>
    </ReCard>

    <!-- 配置审计抽屉：仅展示，不改数据 -->
    <ReDrawer v-model="auditVisible" title="签到配置审计" size="640px" append-to-body>
      <div class="audit-body">
        <div class="audit-filters">
          <ReSegmented
            :model-value="auditActionFilter"
            :options="[
              { label: '全部', value: '' },
              { label: '等级配置', value: 'LEVEL_CONFIG' },
              { label: '积分规则', value: 'POINTS_RULE' },
            ]"
            aria-label="审计动作筛选"
            @update:model-value="(v: string | number | boolean) => { auditActionFilter = String(v ?? ''); auditPage = 1; void loadAudit(); }"
          />
          <span class="audit-total">共 {{ auditTotal }} 条</span>
        </div>

        <div v-if="auditLoading && !auditRows.length" class="audit-loading">正在加载审计记录…</div>
        <ReErrorState
          v-else-if="auditFailed && !auditRows.length"
          size="compact"
          title="审计记录加载失败"
          description="配置保存与回读不受影响，可重试审计列表。"
          retry-text="重试"
          @retry="loadAudit"
        />
        <div v-else-if="auditRows.length" class="audit-list">
          <div v-for="row in auditRows" :key="row.id" class="audit-row">
            <div class="audit-row__head">
              <ReTag type="primary" effect="plain">{{ auditActionLabel(row.action) }}</ReTag>
              <span class="audit-operator">{{ row.operatorName || "用户信息不可用" }}</span>
              <span class="audit-time">{{ row.createTime || "" }}</span>
              <span class="audit-actions">
                <ReButton
                  layout="square"
                  icon="RefreshLeft"
                  type="primary"
                  :loading="auditRollingId === row.id"
                  :disabled="!auditRollbackable(row) || auditRollingId !== null"
                  tip="回滚到此版本"
                  aria-label="回滚到此版本"
                  @click="rollbackAudit(row)"
                />
              </span>
            </div>
            <div class="audit-snapshots">
              <div>
                <p class="audit-snap-label">变更前</p>
                <pre class="audit-pre">{{ parseAuditJson(row.beforeJson) }}</pre>
              </div>
              <div>
                <p class="audit-snap-label">变更后</p>
                <pre class="audit-pre">{{ parseAuditJson(row.afterJson) }}</pre>
              </div>
            </div>
          </div>
          <div class="audit-pager">
            <ReButton size="small" :disabled="auditLoading || auditPage <= 1" @click="auditPage -= 1; loadAudit()">上一页</ReButton>
            <span>第 {{ auditPage }} 页</span>
            <ReButton size="small" :disabled="auditLoading || auditPage * 20 >= auditTotal" @click="auditPage += 1; loadAudit()">下一页</ReButton>
          </div>
        </div>
        <p v-else class="audit-empty">暂无配置审计记录（尚无人保存过等级或积分规则）。</p>
      </div>
      <template #footer>
        <div class="audit-footer">
          <ReButton @click="auditVisible = false">关闭</ReButton>
        </div>
      </template>
    </ReDrawer>
  </div>
</template>

<style scoped lang="scss">
/* 页面骨架复用 pages/system 的 system-page 通用类；settings-card 只补纵向间距。
 * 卡片 flex-shrink:0：.system-page 是 height:100% 的 flex 列，多卡片时默认 shrink
 * 会把卡片压扁并裁掉内容。 */
.system-page__card {
  flex: 0 0 auto;
}

.settings-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.settings-loading {
  padding: 24px 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.settings-body {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.settings-label {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.settings-hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.rule-table {
  overflow-x: auto;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.rule-table__head,
.rule-table__row {
  display: grid;
  gap: 10px;
  align-items: center;
  min-width: 640px;
  padding: 8px 12px;
}

.rule-table__row--levels {
  grid-template-columns: 64px 150px minmax(160px, 1fr) 112px 36px;
}

.rule-table__row--points {
  grid-template-columns: 180px 130px minmax(200px, 1fr) 112px;
}

.rule-table__head {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-subtle);
}

.rule-table__row + .rule-table__row {
  border-top: 1px solid var(--border-subtle);
}

.rule-level {
  font-size: 13px;
  font-weight: 600;
  color: var(--brand-600);
  font-variant-numeric: tabular-nums;
}

.rule-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.settings-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.metric-tag {
  border-radius: var(--radius-xl) !important;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.metric-tag--days {
  color: var(--brand-600);
  border-color: color-mix(in srgb, var(--brand-500) 30%, transparent);
  background: color-mix(in srgb, var(--brand-500) 8%, transparent);
}

.metric-tag--points {
  color: var(--status-warning);
  border-color: color-mix(in srgb, var(--status-warning) 30%, transparent);
  background: color-mix(in srgb, var(--status-warning) 8%, transparent);
}

.audit-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.audit-filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.audit-total,
.audit-loading,
.audit-empty {
  color: var(--text-secondary);
  font-size: 13px;
}

.audit-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.audit-row {
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.audit-row__head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.audit-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
}

.audit-operator {
  font-weight: 600;
  color: var(--text-primary);
}

.audit-time {
  margin-left: auto;
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.audit-snapshots {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.audit-snap-label {
  margin: 0 0 6px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.audit-pre {
  max-height: 180px;
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  color: var(--text-primary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}

.audit-pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  color: var(--text-secondary);
  font-size: 13px;
}

.audit-footer {
  display: flex;
  justify-content: flex-end;
}

@media (prefers-reduced-motion: reduce) {
  .settings-card {
    transition: none;
    animation: none;
  }
}
</style>
