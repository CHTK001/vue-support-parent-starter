<!--
  渠道对账页。

  <p>真实对接 /api/reconciliation/*：对账单分页（pageNum/pageSize）、
  触发对账（POST /run，可按商户/渠道/账期）、差异分页、单据差异明细。
  对账执行、差异判定均为后端业务，前端只做触发与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReSegmented from "@repo/ui/re-segmented";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, {
  type RePageResult,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import PayMerchantSelect from "../components/PayMerchantSelect.vue";
import PaymentSummary from "../components/PaymentSummary.vue";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import { loadMerchantSelectOptions } from "../components/payOptions";
import {
  type ReconciliationDiffVO,
  type ReconciliationStatementVO,
  type ReconciliationTriggerDTO,
  fetchDiffPage,
  fetchStatementDiffs,
  fetchStatementDetail,
  fetchStatementPage,
  fetchChannelList,
  runReconciliation,
} from "../api/paymentApi";
import {
  CHANNEL_TYPES,
  RECON_DIFF_TYPES,
  RECON_DIFF_TAG,
  RECON_STATUSES,
  RECON_STATUS_TAG,
  enumLabel,
  fmtAmount,
  fmtTime,
  statusText,
  sumDecimalStrings,
  subtractDecimalStrings,
  type TagType,
} from "./payCommon";
import {
  ReFormItem,
  ReOption,
  ReAlert,
  ReDescriptions,
  ReDescriptionsItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";

const activeTab = ref("statements");

// ==================== 对账单 ====================
/** 对账单筛选（ReTable 自带 ReSearch 的双向模型） */
const statementSearch = ref<Record<string, unknown>>({
  merchantId: "",
  channelType: "",
  billDateFrom: "",
  billDateTo: "",
  status: "",
});
/** 对账单状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATEMENT_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...RECON_STATUSES.map((s) => ({ label: s.label, value: s.value })),
];
const statementStatusFilter = ref<string | number>("");

function onStatementStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statementStatusFilter.value = next;
  statementSearch.value.status = next;
  void load(1);
}

function onStatementSearchReset(): void {
  statementStatusFilter.value = "";
  statementSearch.value.status = "";
  void load(1);
}

const SEARCH_STATEMENT: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    {
      key: "channelType",
      label: "渠道类型",
      type: "select",
      options: CHANNEL_TYPES.map((t) => ({ label: t.label, value: t.value })),
      placeholder: "全部",
    },
    {
      key: "billDateFrom",
      label: "账期起",
      type: "date",
      attrs: {
        type: "date",
        valueFormat: "YYYY-MM-DD",
        placeholder: "开始日期",
      },
    },
    {
      key: "billDateTo",
      label: "账期止",
      type: "date",
      attrs: {
        type: "date",
        valueFormat: "YYYY-MM-DD",
        placeholder: "结束日期",
      },
    },
  ],
};
const rows = ref<ReconciliationStatementVO[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
/** 对账单首载完成标志：骨架屏只在首次取数完成前显示 */
const statementsReady = ref(false);
const statementTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

async function loadStatementPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<ReconciliationStatementVO>> {
  loading.value = true;
  try {
    const model = statementSearch.value;
    const result = await fetchStatementPage({
      pageNum: page,
      pageSize: size,
      merchantId: model.merchantId ? Number(model.merchantId) : undefined,
      channelType: String(model.channelType ?? "") || undefined,
      billDateFrom: String(model.billDateFrom ?? "") || undefined,
      billDateTo: String(model.billDateTo ?? "") || undefined,
      status: String(model.status ?? "") || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载对账单失败");
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
    statementsReady.value = true;
  }
}

function onStatementsLoaded(
  result: RePageResult<ReconciliationStatementVO>,
): void {
  rows.value = result.data ?? result.records ?? [];
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await statementTable.value?.goto(page, pageSize.value);
}

function statusTag(status: string): TagType {
  return RECON_STATUS_TAG[status] ?? "info";
}

/** 本页对账汇总：金额恒为字符串（BigDecimal 序列化），只做展示级求和，不参与对账判定。 */
const pageSummary = computed(() => {
  let diffCount = 0;
  for (const row of rows.value) {
    diffCount += row.diffCount ?? 0;
  }
  const channelAmount = sumDecimalStrings(
    rows.value.map((row) => row.channelAmount),
  );
  const localAmount = sumDecimalStrings(
    rows.value.map((row) => row.localAmount),
  );
  return {
    channelAmount,
    localAmount,
    balance: subtractDecimalStrings(channelAmount, localAmount),
    diffCount,
    rowCount: rows.value.length,
  };
});

/** 从对账单直接跳到差异列表并按该单据过滤（复现真实排查路径） */
function jumpToDiffs(row: ReconciliationStatementVO): void {
  diffSearch.value.statementNo = row.statementNo;
  diffSearch.value.merchantId = "";
  diffSearch.value.channelType = row.channelType ?? "";
  diffSearch.value.diffType = "";
  activeTab.value = "diffs";
  void loadDiffs(1);
}

// ---------- 触发对账 ----------
const runVisible = ref(false);
const runSubmitting = ref(false);
const runForm = reactive({ merchantId: "", channelType: "", billDate: "" });
const reconChannelCount = ref<number | null>(null);

function openRun(): void {
  runForm.merchantId = "";
  runForm.channelType = "";
  runForm.billDate = "";
  runVisible.value = true;
  void fetchChannelList({ status: 1 })
    .then((channels) => {
      reconChannelCount.value = channels.filter((channel) =>
        ["WECHAT", "ALIPAY"].includes(channel.channelType),
      ).length;
    })
    .catch(() => {
      reconChannelCount.value = null;
    });
}

async function submitRun(): Promise<void> {
  if (runSubmitting.value) return;
  if (reconChannelCount.value === 0) {
    ElMessage.warning("当前没有启用的微信/支付宝渠道，无法触发对账");
    return;
  }
  const scope =
    runForm.merchantId || runForm.channelType || runForm.billDate
      ? `商户=${runForm.merchantId || "全部"}、渠道=${runForm.channelType || "全部"}、账期=${runForm.billDate || "最近账期"}`
      : "全部商户 / 全部渠道 / 最近账期";
  try {
    await ElMessageBox.confirm(
      `将按「${scope}」重新执行对账并生成对账单，已有同账期对账单可能被覆盖，确认执行？`,
      "触发对账",
      {
        type: "warning",
        confirmButtonText: "执行对账",
        cancelButtonText: "取消",
      },
    );
  } catch {
    return; // 用户取消
  }
  runSubmitting.value = true;
  try {
    const body: ReconciliationTriggerDTO = {
      merchantId: runForm.merchantId ? Number(runForm.merchantId) : undefined,
      channelType: runForm.channelType || undefined,
      billDate: runForm.billDate || undefined,
    };
    const created = await runReconciliation(body);
    runVisible.value = false;
    activeTab.value = "statements";
    await load(1);
    await loadDiffs(1);
    ElMessage.success(`对账执行完成，生成 ${created.length} 张对账单`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "触发对账失败");
  } finally {
    runSubmitting.value = false;
  }
}

/** 对账单详情（含差异内嵌列表） */
const statementDetailVisible = ref(false);
const statementDetail = ref<ReconciliationStatementVO | null>(null);
const statementDiffs = ref<ReconciliationDiffVO[]>([]);
const statementDiffsLoading = ref(false);
const statementDetailError = ref("");
const statementDiffsError = ref("");

async function openStatementDetail(
  row: ReconciliationStatementVO,
): Promise<void> {
  statementDetail.value = null;
  statementDiffs.value = [];
  statementDetailError.value = "";
  statementDiffsError.value = "";
  statementDetailVisible.value = true;
  statementDiffsLoading.value = true;
  const [statementResult, diffsResult] = await Promise.allSettled([
    fetchStatementDetail(row.statementNo),
    fetchStatementDiffs(row.statementNo),
  ]);
  if (statementResult.status === "fulfilled")
    statementDetail.value = statementResult.value;
  else
    statementDetailError.value =
      statementResult.reason instanceof Error
        ? statementResult.reason.message
        : "加载对账单详情失败";
  if (diffsResult.status === "fulfilled")
    statementDiffs.value = diffsResult.value;
  else
    statementDiffsError.value =
      diffsResult.reason instanceof Error
        ? diffsResult.reason.message
        : "加载单据差异失败";
  statementDiffsLoading.value = false;
}

/** 单据差异明细 */
const detailVisible = ref(false);
const detailStatement = ref<ReconciliationStatementVO | null>(null);
const detailRows = ref<ReconciliationDiffVO[]>([]);
const detailLoading = ref(false);
const detailError = ref("");

async function openDetail(row: ReconciliationStatementVO): Promise<void> {
  detailStatement.value = row;
  detailRows.value = [];
  detailError.value = "";
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detailRows.value = await fetchStatementDiffs(row.statementNo);
  } catch (error) {
    detailRows.value = [];
    detailError.value =
      error instanceof Error ? error.message : "加载差异明细失败";
  } finally {
    detailLoading.value = false;
  }
}

function diffTag(type: string): TagType {
  return RECON_DIFF_TAG[type] ?? "info";
}

// ==================== 差异列表 ====================
/** 差异筛选（ReTable 自带 ReSearch 的双向模型） */
const diffSearch = ref<Record<string, unknown>>({
  statementNo: "",
  merchantId: "",
  channelType: "",
  diffType: "",
});
/** 差异类型快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const DIFF_TYPE_OPTIONS = [
  { label: "全部", value: "" },
  ...RECON_DIFF_TYPES.map((t) => ({ label: t.label, value: t.value })),
];
const diffTypeFilter = ref<string | number>("");

function onDiffTypeChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  diffTypeFilter.value = next;
  diffSearch.value.diffType = next;
  void loadDiffs(1);
}

function onDiffSearchReset(): void {
  diffTypeFilter.value = "";
  diffSearch.value.diffType = "";
  void loadDiffs(1);
}

const SEARCH_DIFF: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "statementNo",
      label: "对账单号",
      type: "input",
      placeholder: "对账单号",
    },
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    {
      key: "channelType",
      label: "渠道类型",
      type: "select",
      options: CHANNEL_TYPES.map((t) => ({ label: t.label, value: t.value })),
      placeholder: "全部",
    },
  ],
};
const dRows = ref<ReconciliationDiffVO[]>([]);
const dTotal = ref(0);
const dPageNum = ref(1);
const dPageSize = ref(10);
const dLoading = ref(false);
const diffTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

async function loadDiffPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<ReconciliationDiffVO>> {
  dLoading.value = true;
  try {
    const model = diffSearch.value;
    const result = await fetchDiffPage({
      pageNum: page,
      pageSize: size,
      statementNo: String(model.statementNo ?? "").trim() || undefined,
      merchantId: model.merchantId ? Number(model.merchantId) : undefined,
      channelType: String(model.channelType ?? "") || undefined,
      diffType: String(model.diffType ?? "") || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载对账差异失败",
    );
    return { data: [], total: 0 };
  } finally {
    dLoading.value = false;
  }
}

function onDiffsLoaded(result: RePageResult<ReconciliationDiffVO>): void {
  dRows.value = result.data ?? result.records ?? [];
  dTotal.value = result.total ?? 0;
}

async function loadDiffs(page = dPageNum.value): Promise<void> {
  await diffTable.value?.goto(page, dPageSize.value);
}
</script>

<template>
  <div class="pay-page pay-page--recon">
    <PaymentStatSummary
      v-if="activeTab === 'statements'"
      menu="reconciliation"
      scope="匹配对账单为分页总数 · 金额与差异数仅汇总本页"
      :loading="loading"
      :fallback-items="[
        { label: '匹配对账单', value: total, unit: '张' },
        {
          label: '本页渠道金额',
          value: pageSummary.channelAmount,
          unit: '元',
          tone: 'brand',
        },
        { label: '本页本地金额', value: pageSummary.localAmount, unit: '元' },
        { label: '本页金额差额', value: pageSummary.balance, unit: '元' },
        {
          label: '本页差异',
          value: pageSummary.diffCount,
          unit: '条',
          tone: 'danger',
        },
      ]"
    />
    <PaymentSummary
      v-else
      scope="匹配差异为分页总数 · 差额合计仅统计本页差异行"
      :loading="dLoading"
      :items="[
        { label: '匹配差异', value: dTotal, unit: '条' },
        {
          label: '本页差额合计',
          value: sumDecimalStrings(
            dRows.map((row: ReconciliationDiffVO) => row.diffAmount),
          ),
          unit: '元',
          tone: 'danger',
        },
      ]"
    />
    <div class="pay-card pay-card--recon">
      <el-tabs v-model="activeTab">
        <!-- 对账单 -->
        <el-tab-pane label="对账单" name="statements">
          <PayTableState :bootstrapped="statementsReady" @retry="load(1)">
          <ReTable
            ref="statementTable"
            table-id="payment-reconciliation-statements"
            :loader="loadStatementPage"
            :loading="loading"
            v-model:page="pageNum"
            v-model:page-size="pageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="true"
            :search-default-collapsed="false"
            v-model:search-model="statementSearch"
            :search="SEARCH_STATEMENT"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false } }"
            @search="load(1)"
            @search-reset="onStatementSearchReset"
            @load="onStatementsLoaded"
          >
            <!-- 状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
            <template #search-nav>
              <ReSegmented
                :model-value="statementStatusFilter"
                :options="STATEMENT_STATUS_OPTIONS"
                aria-label="对账单状态快捷筛选"
                @change="onStatementStatusChange"
              />
            </template>
            <template #toolbar>
              <div class="pay-toolbar-actions pay-recon-actions">
                <el-tooltip placement="top" content="对账单与差异联动查询">
                  <ReButton type="primary" icon="RefreshRight" tip="触发对账（对账单与差异联动查询）" aria-label="触发对账" @click="openRun"
                    >触发对账</ReButton
                  >
                </el-tooltip>
              </div>
            </template>
            <el-table-column
              label="对账单号"
              min-width="190"
              show-overflow-tooltip
            >
              <template #default="{ row }"
                ><span class="pay-no">{{ row.statementNo }}</span></template
              >
            </el-table-column>
            <el-table-column label="商户ID" width="90" align="center">
              <template #default="{ row }">{{ row.merchantId }}</template>
            </el-table-column>
            <el-table-column label="渠道类型" width="110">
              <template #default="{ row }">{{
                enumLabel(CHANNEL_TYPES, row.channelType)
              }}</template>
            </el-table-column>
            <el-table-column label="账期" width="110">
              <template #default="{ row }">{{ row.billDate ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="渠道笔数" width="100" align="right">
              <template #default="{ row }">{{
                row.channelCount ?? 0
              }}</template>
            </el-table-column>
            <el-table-column label="渠道金额" width="120" align="right">
              <template #default="{ row }"
                ><span class="pay-amount">{{
                  fmtAmount(row.channelAmount)
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="本地笔数" width="100" align="right">
              <template #default="{ row }">{{ row.localCount ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="本地金额" width="120" align="right">
              <template #default="{ row }"
                ><span class="pay-amount">{{
                  fmtAmount(row.localAmount)
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="差异数" width="90" align="center">
              <template #default="{ row }">
                <ReTag
                  :type="(row.diffCount ?? 0) > 0 ? 'danger' : 'success'"
                  size="small"
                >
                  {{ row.diffCount ?? 0 }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <ReTag :type="statusTag(row.status)" size="small">{{
                  statusText(row.statusDesc, row.status, RECON_STATUSES)
                }}</ReTag>
              </template>
            </el-table-column>
            <el-table-column
              label="失败原因"
              min-width="140"
              show-overflow-tooltip
            >
              <template #default="{ row }">{{
                row.failReason ?? "-"
              }}</template>
            </el-table-column>
            <el-table-column label="生成时间" width="170">
              <template #default="{ row }">{{
                fmtTime(row.createdAt)
              }}</template>
            </el-table-column>
            <el-table-column label="操作" width="250" fixed="right">
              <template #default="{ row }">
                <ReButton
                  layout="square"
                  icon="View"
                  tip="详情"
                  @click="openStatementDetail(row)"
                />
                <ReButton
                  layout="square"
                  type="primary"
                  icon="Document"
                  tip="差异明细"
                  @click="openDetail(row)"
                />
                <ReButton
                  layout="square"
                  icon="Position"
                  tip="去差异列表"
                  :disabled="(row.diffCount ?? 0) === 0"
                  @click="jumpToDiffs(row)"
                />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无对账单</div>
            </template>
          </ReTable>
          </PayTableState>
        </el-tab-pane>

        <!-- 差异列表 -->
        <el-tab-pane label="对账差异" name="diffs">
          <ReTable
            ref="diffTable"
            table-id="payment-reconciliation-diffs"
            :loader="loadDiffPage"
            :loading="dLoading"
            v-model:page="dPageNum"
            v-model:page-size="dPageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="true"
            :search-default-collapsed="false"
            v-model:search-model="diffSearch"
            :search="SEARCH_DIFF"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false } }"
            @search="loadDiffs(1)"
            @search-reset="onDiffSearchReset"
            @load="onDiffsLoaded"
          >
            <!-- 差异类型快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
            <template #search-nav>
              <ReSegmented
                :model-value="diffTypeFilter"
                :options="DIFF_TYPE_OPTIONS"
                aria-label="对账差异类型快捷筛选"
                @change="onDiffTypeChange"
              />
            </template>
            <template #toolbar>
              <div class="pay-toolbar-actions pay-recon-actions">
                <el-tooltip placement="top" content="对账单与差异联动查询">
                  <ReButton type="primary" icon="RefreshRight" tip="触发对账（对账单与差异联动查询）" aria-label="触发对账" @click="openRun"
                    >触发对账</ReButton
                  >
                </el-tooltip>
              </div>
            </template>
            <el-table-column
              label="对账单号"
              min-width="190"
              show-overflow-tooltip
            >
              <template #default="{ row }"
                ><span class="pay-no">{{
                  row.statementNo ?? "-"
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="差异类型" width="140">
              <template #default="{ row }">
                <ReTag :type="diffTag(row.diffType)" size="small">
                  {{
                    row.diffTypeDesc ??
                    enumLabel(RECON_DIFF_TYPES, row.diffType)
                  }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column
              label="本地订单号"
              min-width="170"
              show-overflow-tooltip
            >
              <template #default="{ row }"
                ><span class="pay-no">{{ row.orderNo ?? "-" }}</span></template
              >
            </el-table-column>
            <el-table-column
              label="渠道单号"
              min-width="170"
              show-overflow-tooltip
            >
              <template #default="{ row }"
                ><span class="pay-no">{{
                  row.thirdPartyNo ?? "-"
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="渠道金额" width="120" align="right">
              <template #default="{ row }"
                ><span class="pay-amount">{{
                  fmtAmount(row.channelAmount)
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="本地金额" width="120" align="right">
              <template #default="{ row }"
                ><span class="pay-amount">{{
                  fmtAmount(row.localAmount)
                }}</span></template
              >
            </el-table-column>
            <el-table-column label="差额" width="110" align="right">
              <template #default="{ row }">
                <span class="pay-amount pay-amount--out">{{
                  fmtAmount(row.diffAmount)
                }}</span>
              </template>
            </el-table-column>
            <el-table-column label="备注" min-width="140" show-overflow-tooltip>
              <template #default="{ row }">{{ row.remark ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="账期" width="110">
              <template #default="{ row }">{{ row.billDate ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="发现时间" width="170">
              <template #default="{ row }">{{
                fmtTime(row.createdAt)
              }}</template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无对账差异</div>
            </template>
          </ReTable>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 触发对账对话框 -->
    <ReDialog
      v-model="runVisible"
      title="触发对账"
      width="480px"
      destroy-on-close
      class="pay-recon-run"
    >
      <el-form label-width="120px" class="pay-recon-run__form">
        <ReAlert
          v-if="reconChannelCount === 0"
          title="当前没有启用的微信/支付宝渠道，无法触发对账"
          type="warning"
          show-icon
          :closable="false"
        />
        <ReFormItem label="商户">
          <PayMerchantSelect
            v-model="runForm.merchantId"
            width="240px"
            placeholder="留空为全部商户"
            aria-label="选择对账商户"
          />
        </ReFormItem>
        <ReFormItem label="渠道类型">
          <el-select
            v-model="runForm.channelType"
            placeholder="全部渠道"
            clearable
            style="width: 240px"
          >
            <ReOption
              v-for="t in CHANNEL_TYPES"
              :key="t.value"
              :label="t.label"
              :value="t.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="账期日期">
          <ReDatePicker
            v-model="runForm.billDate"
            type="date"
            placeholder="留空为最近账期"
            value-format="YYYY-MM-DD"
            style="width: 240px"
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="runVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          :loading="runSubmitting"
          :disabled="reconChannelCount === 0"
          @click="submitRun"
          >执行对账</ReButton
        >
      </template>
    </ReDialog>

    <!-- 差异明细对话框 -->
    <ReDrawer
      v-model="detailVisible"
      :title="`差异明细${detailStatement ? '：' + detailStatement.statementNo : ''}`"
      size="920px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <p class="pay-form-tip">
        账单摘要为当前列表快照，以下差异明细在打开时重新查询。
      </p>
      <ReAlert
        v-if="detailError"
        :title="detailError"
        type="error"
        show-icon
        :closable="false"
      />
      <ReDescriptions
        v-if="detailStatement"
        :column="3"
        border
        size="small"
        class="pay-desc"
      >
        <ReDescriptionsItem label="账期">{{
          detailStatement.billDate ?? "-"
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户ID">{{
          detailStatement.merchantId
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="渠道">{{
          enumLabel(CHANNEL_TYPES, detailStatement.channelType)
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="渠道笔数/金额">
          {{ detailStatement.channelCount ?? 0 }} /
          {{ fmtAmount(detailStatement.channelAmount) }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="本地笔数/金额">
          {{ detailStatement.localCount ?? 0 }} /
          {{ fmtAmount(detailStatement.localAmount) }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="状态">
          {{ statusText(detailStatement.statusDesc, detailStatement.status, RECON_STATUSES) }}
        </ReDescriptionsItem>
      </ReDescriptions>
      <ReTable
        :data="detailRows"
        :loading="detailLoading"
        engine="element"
        class="pay-table"
        size="small"
        :toolbar="false"
        :layout-table="{ fill: false, minHeight: 0 }"
        :config="{ selection: { enable: false } }"
        style="margin-top: 4px"
      >
        <el-table-column label="差异类型" width="140">
          <template #default="{ row }">
            <ReTag :type="diffTag(row.diffType)" size="small">
              {{
                row.diffTypeDesc ?? enumLabel(RECON_DIFF_TYPES, row.diffType)
              }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column
          label="本地订单号"
          min-width="160"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.orderNo ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="渠道单号" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.thirdPartyNo ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="渠道金额" width="110" align="right">
          <template #default="{ row }">{{
            fmtAmount(row.channelAmount)
          }}</template>
        </el-table-column>
        <el-table-column label="本地金额" width="110" align="right">
          <template #default="{ row }">{{
            fmtAmount(row.localAmount)
          }}</template>
        </el-table-column>
        <el-table-column label="差额" width="100" align="right">
          <template #default="{ row }">{{
            fmtAmount(row.diffAmount)
          }}</template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">
            {{
              detailLoading
                ? "正在查询差异"
                : detailError
                  ? "差异加载失败"
                  : "该对账单无差异"
            }}
          </div>
        </template>
      </ReTable>
      <template #footer>
        <ReButton @click="detailVisible = false">关闭</ReButton>
      </template>
    </ReDrawer>

    <!-- 对账单详情对话框 -->
    <ReDrawer
      v-model="statementDetailVisible"
      :title="`对账单详情${statementDetail ? '：' + statementDetail.statementNo : ''}`"
      size="920px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <ReAlert
        v-if="statementDetailError"
        :title="statementDetailError"
        type="error"
        show-icon
        :closable="false"
      />
      <div v-loading="statementDiffsLoading" class="pay-detail">
        <div v-if="statementDetail">
          <ReDescriptions :column="2" border size="small" class="pay-desc">
            <ReDescriptionsItem label="对账单号">
              <span class="pay-no">{{ statementDetail.statementNo }}</span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag :type="statusTag(statementDetail.status)" size="small">
                {{ statusText(statementDetail.statusDesc, statementDetail.status, RECON_STATUSES) }}
              </ReTag>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="商户ID">{{
              statementDetail.merchantId
            }}</ReDescriptionsItem>
            <ReDescriptionsItem label="渠道ID">{{
              statementDetail.channelId ?? "-"
            }}</ReDescriptionsItem>
            <ReDescriptionsItem label="渠道类型">
              {{ enumLabel(CHANNEL_TYPES, statementDetail.channelType) }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="账期">{{
              statementDetail.billDate ?? "-"
            }}</ReDescriptionsItem>
            <ReDescriptionsItem label="渠道笔数/金额">
              {{ statementDetail.channelCount ?? 0 }} 笔 /
              {{ fmtAmount(statementDetail.channelAmount) }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="本地笔数/金额">
              {{ statementDetail.localCount ?? 0 }} 笔 /
              {{ fmtAmount(statementDetail.localAmount) }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="差异笔数">
              <ReTag
                :type="
                  (statementDetail.diffCount ?? 0) > 0 ? 'danger' : 'success'
                "
                size="small"
              >
                {{ statementDetail.diffCount ?? 0 }}
              </ReTag>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="金额差额">
              {{
                subtractDecimalStrings(
                  statementDetail.channelAmount,
                  statementDetail.localAmount,
                ) ?? "—"
              }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="生成时间">{{
              fmtTime(statementDetail.createdAt)
            }}</ReDescriptionsItem>
            <ReDescriptionsItem label="更新时间">{{
              fmtTime(statementDetail.updatedAt)
            }}</ReDescriptionsItem>
            <ReDescriptionsItem label="失败原因" :span="2">
              {{ statementDetail.failReason ?? "-" }}
            </ReDescriptionsItem>
          </ReDescriptions>

          <div class="pay-toolbar" style="margin-top: 4px">
            <span class="pay-toolbar-title">差异明细</span>
            <ReButton
              v-if="statementDiffs.length"
              layout="square"
              icon="Position"
              tip="去差异列表处理"
              @click="jumpToDiffs(statementDetail)"
            />
          </div>
        </div>
        <ReAlert
          v-if="statementDiffsError"
          :title="statementDiffsError"
          type="error"
          show-icon
          :closable="false"
        />
        <ReTable
          :data="statementDiffs"
          engine="element"
          class="pay-table"
          size="small"
          :toolbar="false"
          :layout-table="{ fill: false, minHeight: 0 }"
          :config="{ selection: { enable: false } }"
        >
          <el-table-column label="差异类型" width="140">
            <template #default="{ row }">
              <ReTag :type="diffTag(row.diffType)" size="small">
                {{
                  row.diffTypeDesc ?? enumLabel(RECON_DIFF_TYPES, row.diffType)
                }}
              </ReTag>
            </template>
          </el-table-column>
          <el-table-column
            label="本地订单号"
            min-width="170"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{ row.orderNo ?? "-" }}</template>
          </el-table-column>
          <el-table-column
            label="渠道单号"
            min-width="170"
            show-overflow-tooltip
          >
            <template #default="{ row }">{{
              row.thirdPartyNo ?? "-"
            }}</template>
          </el-table-column>
          <el-table-column label="渠道金额" width="110" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.channelAmount)
            }}</template>
          </el-table-column>
          <el-table-column label="本地金额" width="110" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.localAmount)
            }}</template>
          </el-table-column>
          <el-table-column label="差额" width="100" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.diffAmount)
            }}</template>
          </el-table-column>
          <template #empty>
            <div class="pay-empty">
              {{
                statementDiffsLoading
                  ? "正在查询差异"
                  : statementDiffsError
                    ? "差异加载失败"
                    : "该对账单无差异"
              }}
            </div>
          </template>
        </ReTable>
      </div>
      <template #footer>
        <ReButton @click="statementDetailVisible = false">关闭</ReButton>
      </template>
    </ReDrawer>
  </div>
</template>
