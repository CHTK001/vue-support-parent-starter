<!--
  提现审核页。

  <p>真实对接 /api/wallet/withdraw-approval/*：分页（pageNum/pageSize）、
  通过（POST /{id}/approve，成功消息「审批通过，提现订单已创建」）、
  拒绝（POST /{id}/reject?reason=）、到账确认（POST /{orderNo}/withdrawal/success）、
  提现失败（POST /{orderNo}/withdrawal/fail）。操作均有确认或表单录入。</p>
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
  type ReTableColumn,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  ReFormItem,
  ReAlert,
  ReDescriptions,
  ReDescriptionsItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReTimeline, { type ReTimelineItem } from "@repo/ui/re-timeline";
import {
  type WalletWithdrawApproval,
  type WalletOrderVO,
  type WalletAccountLog,
  type WalletAccountVO,
  approveWithdraw,
  confirmWithdrawFail,
  confirmWithdrawSuccess,
  fetchUserOptions,
  fetchWalletAccount,
  fetchWalletLogPage,
  fetchWalletOrder,
  fetchWithdrawApprovalPage,
  fetchWithdrawApproval,
  rejectWithdraw,
} from "../api/paymentApi";
import {
  DATE_RANGE_SHORTCUTS,
  dateRangeParams,
} from "../components/payDateRange";
import {
  WITHDRAW_APPROVAL_STATUSES,
  WITHDRAW_APPROVAL_TAG,
  NAME_PLACEHOLDERS,
  type TagType,
  displayName,
  enumLabel,
  fmtAmount,
  fmtTime,
} from "./payCommon";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";
import { loadMerchantSelectOptions } from "../components/payOptions";
import { useSearchUrlSync } from "./useSearchUrlSync";
import { useDetailColumnCount } from "./useDetailColumnCount";

/** 列表查询条件（ReTable 自带 ReSearch 的双向模型） */
const searchModel = ref<Record<string, unknown>>({
  status: "",
  keyword: "",
  merchantId: "",
  dateRange: null,
});
useSearchUrlSync(searchModel);
const detailColumnCount = useDetailColumnCount();

/** 审批状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...WITHDRAW_APPROVAL_STATUSES.map((s) => ({
    label: s.label,
    value: s.value,
  })),
];
const statusFilter = ref<string | number>("");

function onStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statusFilter.value = next;
  searchModel.value.status = next;
  void load(1);
}

function onSearchReset(): void {
  statusFilter.value = "";
  searchModel.value.status = "";
  void load(1);
}

/** ReTable 自带 ReSearch 的过滤项配置（审批状态已移入 ReSegmented） */
const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "keyword",
      label: "关键词",
      type: "input",
      placeholder: "单号 / 商户 / 用户 / 收款人（本页）",
    },
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    {
      key: "dateRange",
      label: "申请时间",
      type: "daterange",
      span: 2,
      attrs: { shortcuts: DATE_RANGE_SHORTCUTS },
    },
  ],
};
/** 提现审批主表列定义（服务端分页 loader 供数，与原 element 子列逐列对齐） */
const withdrawalColumns: ReTableColumn[] = [
  { prop: "withdrawNo", label: "提现单号", slot: "withdrawNo", minWidth: 190, showOverflowTooltip: true },
  { prop: "merchantName", label: "商户", slot: "merchantName", minWidth: 150, showOverflowTooltip: true },
  { prop: "userName", label: "用户", slot: "userName", minWidth: 130, showOverflowTooltip: true },
  { prop: "amount", label: "提现金额", slot: "amount", width: 120, align: "right" },
  { prop: "accountName", label: "收款人", width: 110, showOverflowTooltip: true },
  { prop: "bank", label: "银行", slot: "bank", minWidth: 150, showOverflowTooltip: true },
  { prop: "status", label: "状态", slot: "status", width: 100 },
  { prop: "operator", label: "审批人", slot: "operator", width: 110, showOverflowTooltip: true },
  { prop: "approveTime", label: "审批时间", slot: "approveTime", width: 170 },
  { prop: "createdAt", label: "申请时间", slot: "createdAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 280, fixed: "right" },
];

const rows = ref<WalletWithdrawApproval[]>([]);
/** 正在提交审批的行 id：资金审批必须防重复点击，同一行只允许一个在途请求。 */
const approvingId = ref<number | null>(null);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const withdrawalTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

/**
 * 关键词过滤：后端 /wallet/withdraw-approval/page 只接受 pageNum/pageSize/status，
 * 因此单号、商户、用户、收款人只在「当前页」做前端过滤，界面已明确标注「本页」。
 */
const displayRows = computed<WalletWithdrawApproval[]>(() => {
  const kw = String(searchModel.value.keyword ?? "")
    .trim()
    .toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) => {
    const haystack = [
      row.withdrawNo ?? "",
      String(row.merchantId),
      String(row.userId),
      row.accountName ?? "",
      row.bankName ?? "",
      row.bankAccount ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(kw);
  });
});

const pendingPageCount = computed(
  () => rows.value.filter((row) => row.status === "PENDING").length,
);
const approvedPageCount = computed(
  () => rows.value.filter((row) => row.status === "APPROVED").length,
);
const rejectedPageCount = computed(
  () => rows.value.filter((row) => row.status === "REJECTED").length,
);

async function loadPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<WalletWithdrawApproval>> {
  loading.value = true;
  loadError.value = "";
  try {
    const model = searchModel.value;
    const result = await fetchWithdrawApprovalPage({
      pageNum: page,
      pageSize: size,
      status: String(model.status ?? "") || undefined,
      merchantId: model.merchantId ? Number(model.merchantId) : undefined,
      ...dateRangeParams(
        Array.isArray(model.dateRange) ? (model.dateRange as string[]) : null,
      ),
    });
    rows.value = result.data ?? [];
    void loadOperatorNames();
    return { data: displayRows.value, total: result.total ?? 0 };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载提现审批失败";
    return { data: [], total: 0 };
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}

/**
 * 审批人 userId → 展示名映射（真实用户查询接口，缺失显示占位，不回退裸 ID）。
 *
 * <p>后端 operator 存的是操作人 userId（resolveOperator），页面只展示名称。</p>
 */
const operatorNames = ref<Map<string, string>>(new Map());

async function loadOperatorNames(): Promise<void> {
  try {
    const users = await fetchUserOptions({ limit: 500 });
    operatorNames.value = new Map(
      users.map((u) => [
        String(u.userId),
        displayName(u.nickname || u.username, NAME_PLACEHOLDERS.user),
      ]),
    );
  } catch {
    operatorNames.value = new Map();
  }
}

/** 审批人展示：真实名称；「system」是后端无登录身份时的系统兜底；其余缺名称显示占位 */
function operatorLabel(operator: string | null | undefined): string {
  if (operator === null || operator === undefined || operator === "") return "-";
  if (operator === "system") return "系统";
  return operatorNames.value.get(String(operator)) ?? NAME_PLACEHOLDERS.user;
}

function onRowsLoaded(result: RePageResult<WalletWithdrawApproval>): void {
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await withdrawalTable.value?.goto(page, pageSize.value);
}

// 实时：有新提现单或审批状态变化时静默刷新当前页
usePaymentRealtimeRefresh(["withdrawals"], () => {
  void load();
});

/** 导出当前筛选下的全部提现审批单（分页拉全量，不是当前页） */
const exporting = ref(false);
async function exportWithdrawals(): Promise<void> {
  exporting.value = true;
  try {
    const model = searchModel.value;
    const { rows: all, total: allTotal, truncated } = await collectAll<WalletWithdrawApproval>((page, size) =>
      fetchWithdrawApprovalPage({
        pageNum: page,
        pageSize: size,
        status: String(model.status ?? "") || undefined,
        merchantId: model.merchantId ? Number(model.merchantId) : undefined,
        ...dateRangeParams(Array.isArray(model.dateRange) ? (model.dateRange as string[]) : null),
      }),
    );
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的提现单");
      return;
    }
    downloadCsv(`提现审批-${stampSuffix()}`, [
      { title: "提现单号", value: (r) => r.withdrawNo },
      { title: "商户", value: (r) => r.merchantName || "商户信息不可用" },
      { title: "用户", value: (r) => r.userName || "用户信息不可用" },
      { title: "提现金额", value: (r) => r.amount },
      { title: "收款人", value: (r) => r.accountName },
      { title: "银行", value: (r) => r.bankName },
      { title: "银行卡号", value: (r) => r.bankAccount },
      { title: "状态", value: (r) => enumLabel(WITHDRAW_APPROVAL_STATUSES, r.status) },
      { title: "操作人", value: (r) => operatorLabel(r.operator) },
      { title: "审批时间", value: (r) => fmtTime(r.approveTime) },
      { title: "申请时间", value: (r) => fmtTime(r.createdAt) },
    ], all);
    ElMessage.success(truncated ? `已导出前 ${all.length} 笔（共 ${allTotal} 笔，超出上限请缩小筛选）` : `已导出 ${all.length} 笔提现单`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}

// ---------- 详情（审批单 + 钱包单终态 + 该单资金流水） ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detailError = ref("");
const detail = ref<WalletWithdrawApproval | null>(null);
const detailWalletOrder = ref<WalletOrderVO | null>(null);
const detailLogs = ref<WalletAccountLog[]>([]);
const detailAccount = ref<WalletAccountVO | null>(null);

/** ReTable 统一宽类型入口（与原 el-table 同一份详情流水数据，不做分页截断） */
const detailLogRows = computed<Array<Record<string, unknown>>>(
  () => detailLogs.value as unknown as Array<Record<string, unknown>>
);

/** 详情流水列定义与原 el-table 逐列对齐 */
const detailLogColumns: ReTableColumn[] = [
  { prop: "bizType", label: "类型", minWidth: 150 },
  { prop: "changeType", label: "收支", slot: "changeType", width: 70, align: "center" },
  { prop: "changeAmount", label: "金额", slot: "changeAmount", width: 110, align: "right" },
  { prop: "balanceBefore", label: "变动前", slot: "balanceBefore", width: 120, align: "right" },
  { prop: "balanceAfter", label: "变动后", slot: "balanceAfter", width: 120, align: "right" },
  { prop: "createdAt", label: "时间", slot: "createdAt", width: 165 },
];

async function openDetail(row: WalletWithdrawApproval): Promise<void> {
  detail.value = null;
  detailWalletOrder.value = null;
  detailLogs.value = [];
  detailAccount.value = null;
  detailError.value = "";
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    const approval = await fetchWithdrawApproval(row.id);
    detail.value = approval;
    // 详情补钱包单终态、本人账户与该单资金留痕；钱包单不存在（未通过审批）时仅展示审批信息
    const no = approval.withdrawNo ?? row.withdrawNo ?? "";
    const [order, logs, account] = await Promise.all([
      no ? fetchWalletOrder(no).catch(() => null) : Promise.resolve(null),
      no
        ? fetchWalletLogPage({ merchantId: approval.merchantId, userId: approval.userId, bizNo: no, pageNum: 1, pageSize: 50 }).catch(() => null)
        : Promise.resolve(null),
      fetchWalletAccount(approval.merchantId, approval.userId).catch(() => null),
    ]);
    detailWalletOrder.value = order;
    detailLogs.value = logs?.data ?? [];
    detailAccount.value = account;
  } catch (error) {
    detailError.value =
      error instanceof Error ? error.message : "加载提现申请详情失败";
  } finally {
    detailLoading.value = false;
  }
}

function statusTag(status: string | null): TagType {
  return WITHDRAW_APPROVAL_TAG[status ?? ""] ?? "info";
}

/** 钱包单状态（终态文案与 label 表对齐） */
function walletStatusLabel(status: string | null): string {
  const s = String(status ?? "").toUpperCase();
  if (s === "SUCCESS") return "成功（已到账）";
  if (s === "FAILED") return "失败（已退回）";
  if (s === "PROCESSING") return "处理中";
  if (s === "PENDING") return "待处理";
  if (s === "CANCELLED") return "已取消";
  return s || "未知";
}

/** 提现流程：申请 → 审批 → 打款终态（只按审批单状态推导，不臆测钱包单状态） */
function flowItems(row: WalletWithdrawApproval): ReTimelineItem[] {
  const st = String(row.status ?? "");
  const applied = fmtTime(row.createdAt);
  const approved = st === "APPROVED";
  const rejected = st === "REJECTED";
  const approveTime = fmtTime(row.approveTime);
  return [
    {
      title: "提交提现申请",
      description: `${fmtAmount(row.amount)} 元 · ${row.accountName || "收款人信息不可用"}`,
      time: applied,
      dotType: "success",
    },
    {
      title: rejected ? "审批已拒绝" : approved ? "审批已通过" : "等待审批",
      description: rejected
        ? `审批人：${operatorLabel(row.operator)} · 已解冻回可用余额`
        : approved
          ? `审批人：${operatorLabel(row.operator)} · 已创建提现单`
          : "待财务审批",
      time: approved || rejected ? approveTime : "",
      dotType: rejected ? "danger" : approved ? "success" : "warning",
    },
    {
      title: approved ? "等待打款到账" : rejected ? "流程终止" : "尚未进入打款",
      description: approved
        ? "审批通过后由财务打款，到账后确认为成功，失败退回可用余额"
        : rejected
          ? "申请被拒绝，冻结金额已解冻回可用余额"
          : "审批通过后进入打款环节",
      time: "",
      dotType: approved ? "info" : rejected ? "info" : "info",
    },
  ];
}

/** 审批通过（二次确认；成功后行内更新状态，不整表重挂） */
async function onApprove(row: WalletWithdrawApproval): Promise<void> {
  if (approvingId.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `确认通过该提现申请？通过后将创建提现订单（金额 ${fmtAmount(row.amount)} 元）。`,
      "审批通过",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (approvingId.value !== null) return;
  approvingId.value = row.id;
  try {
    const message = await approveWithdraw(row.id);
    const idx = rows.value.findIndex((item) => item.id === row.id);
    if (idx >= 0) {
      rows.value[idx] = { ...rows.value[idx], status: "APPROVED" };
    }
    void load();
    ElMessage.success(message || "审批通过，提现订单已创建");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "审批失败");
  } finally {
    approvingId.value = null;
  }
}

// ---------- 拒绝 / 到账确认 / 提现失败 ----------
const opVisible = ref(false);
const opAction = ref<"reject" | "success" | "fail">("reject");
const opRow = ref<WalletWithdrawApproval | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({ reason: "", thirdPartyOrderNo: "" });

const OP_TITLES: Record<typeof opAction.value, string> = {
  reject: "审批拒绝",
  success: "提现到账确认",
  fail: "提现失败记录",
};

function openOperate(
  action: "reject" | "success" | "fail",
  row: WalletWithdrawApproval,
): void {
  opAction.value = action;
  opRow.value = row;
  opForm.reason = "";
  opForm.thirdPartyOrderNo = "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  if (opSubmitting.value) return;
  const row = opRow.value;
  if (!row) return;
  if (opAction.value === "reject" && !opForm.reason.trim()) {
    ElMessage.warning("请填写拒绝原因");
    return;
  }
  if (opAction.value === "fail" && !opForm.reason.trim()) {
    ElMessage.warning("请填写失败原因");
    return;
  }
  opSubmitting.value = true;
  try {
    let message = "";
    if (opAction.value === "reject") {
      message = await rejectWithdraw(row.id, opForm.reason.trim());
    } else if (opAction.value === "success") {
      message = await confirmWithdrawSuccess(
        row.withdrawNo ?? "",
        opForm.thirdPartyOrderNo.trim() || undefined,
      );
    } else {
      message = await confirmWithdrawFail(
        row.withdrawNo ?? "",
        opForm.reason.trim(),
      );
    }
    opVisible.value = false;
    const idx = rows.value.findIndex((item) => item.id === row.id);
    if (idx >= 0 && opAction.value === "reject") {
      rows.value[idx] = { ...rows.value[idx], status: "REJECTED", remark: opForm.reason.trim() };
    }
    void load();
    ElMessage.success(message || "操作成功");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}
</script>

<template>
  <div class="pay-page pay-page--withdrawal">
    <PaymentStatSummary
      menu="withdrawals"
      scope="匹配申请为分页总数 · 审批计数基于整页，关键词仅过滤表格"
      :loading="loading"
      :fallback-items="[
        { label: '匹配申请', value: total, unit: '笔' },
        {
          label: '本页待审批',
          value: pendingPageCount,
          unit: '笔',
          tone: 'brand',
        },
        {
          label: '本页已通过',
          value: approvedPageCount,
          unit: '笔',
          tone: 'success',
        },
        { label: '本页已拒绝', value: rejectedPageCount, unit: '笔' },
      ]"
    />
    <div class="pay-card pay-card--withdrawal">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">提现审批</span>
        <div class="pay-toolbar-actions">
          <el-tooltip
            placement="top"
            content="批量审批涉及资金，需逐笔确认；导出为当前筛选全量"
          >
            <ReButton size="small" :loading="exporting" icon="Download" tip="导出为当前筛选全量" aria-label="导出提现审批 CSV" @click="exportWithdrawals">导出 CSV</ReButton>
          </el-tooltip>
        </div>
      </div>
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="load(1)">
      <ReTable
        ref="withdrawalTable"
        table-id="payment-withdrawals"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        :columns="withdrawalColumns"
        row-key="id"
        class="pay-table"
        :toolbar="false"
        :search-default-collapsed="false"
        v-model:search-model="searchModel"
        :search="SEARCH"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
        @search="load(1)"
        @search-reset="onSearchReset"
        @load="onRowsLoaded"
      >
        <!-- 审批状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
        <template #search-nav>
          <ReSegmented
            :model-value="statusFilter"
            :options="STATUS_OPTIONS"
            aria-label="提现审批状态快捷筛选"
            @change="onStatusChange"
          />
        </template>
        <template #col-withdrawNo="{ row }">
          <el-popover
            placement="right-start"
            :width="360"
            trigger="hover"
            :show-after="120"
            :hide-after="200"
            popper-class="pay-withdraw-flow-popover"
            :popper-options="{ modifiers: [{ name: 'flip', options: { fallbackPlacements: ['left-start', 'top'] } }] }"
          >
            <template #reference>
              <span class="pay-no pay-no--popover">{{ (row as unknown as WalletWithdrawApproval).withdrawNo ?? "-" }}</span>
            </template>
            <div class="pay-withdraw-flow">
              <div class="pay-toolbar">
                <span class="pay-toolbar-title">提现流程 · {{ (row as unknown as WalletWithdrawApproval).withdrawNo ?? "-" }}</span>
              </div>
              <ReTimeline :items="flowItems(row as unknown as WalletWithdrawApproval)" size="small" mode="left" />
            </div>
          </el-popover>
        </template>
        <template #col-merchantName="{ row }">{{ (row as unknown as WalletWithdrawApproval).merchantName || "商户信息不可用" }}</template>
        <template #col-userName="{ row }">{{ (row as unknown as WalletWithdrawApproval).userName || "用户信息不可用" }}</template>
        <template #col-amount="{ row }">
          <span class="pay-amount pay-amount--out">{{ fmtAmount((row as unknown as WalletWithdrawApproval).amount) }}</span>
        </template>
        <template #col-bank="{ row }">{{ (row as unknown as WalletWithdrawApproval).bankName ?? "-" }} {{ (row as unknown as WalletWithdrawApproval).bankAccount ?? "" }}</template>
        <template #col-status="{ row }">
          <ReTag :type="statusTag((row as unknown as WalletWithdrawApproval).status)" size="small">
            {{ enumLabel(WITHDRAW_APPROVAL_STATUSES, (row as unknown as WalletWithdrawApproval).status) }}
          </ReTag>
        </template>
        <template #col-operator="{ row }">{{ operatorLabel((row as unknown as WalletWithdrawApproval).operator) }}</template>
        <template #col-approveTime="{ row }">{{ fmtTime((row as unknown as WalletWithdrawApproval).approveTime) }}</template>
        <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as WalletWithdrawApproval).createdAt) }}</template>
        <template #col-actions="{ row }">
          <ReButton
            layout="square"
            icon="View"
            tip="详情"
            aria-label="详情"
            @click="openDetail(row as unknown as WalletWithdrawApproval)"
          />
          <template v-if="(row as unknown as WalletWithdrawApproval).status === 'PENDING'">
            <ReButton
              layout="square"
              type="success"
              icon="Check"
              tip="通过"
              aria-label="通过"
              :loading="approvingId === (row as unknown as WalletWithdrawApproval).id"
              :disabled="approvingId !== null"
              @click="onApprove(row as unknown as WalletWithdrawApproval)"
            />
            <ReButton
              layout="square"
              type="danger"
              icon="Close"
              tip="拒绝"
              aria-label="拒绝"
              :disabled="approvingId !== null"
              @click="openOperate('reject', row as unknown as WalletWithdrawApproval)"
            />
          </template>
          <template v-else-if="(row as unknown as WalletWithdrawApproval).status === 'APPROVED'">
            <ReButton
              layout="square"
              type="primary"
              icon="CircleCheck"
              tip="到账确认"
              aria-label="到账确认"
              :disabled="approvingId !== null"
              @click="openOperate('success', row as unknown as WalletWithdrawApproval)"
            />
            <ReButton
              layout="square"
              type="danger"
              icon="CircleClose"
              tip="提现失败"
              aria-label="提现失败"
              :disabled="approvingId !== null"
              @click="openOperate('fail', row as unknown as WalletWithdrawApproval)"
            />
          </template>
          <span v-else class="pay-form-tip">无可执行操作</span>
        </template>
        <template #empty>
          <div class="pay-empty">暂无提现审批单</div>
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 拒绝 / 到账确认 / 提现失败 对话框 -->
    <ReDialog
      v-model="opVisible"
      :title="`${OP_TITLES[opAction]}${opRow?.withdrawNo ? '：' + opRow.withdrawNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px" :disabled="opSubmitting">
        <ReFormItem
          v-if="opAction === 'reject' || opAction === 'fail'"
          label="原因"
        >
          <el-input
            v-model="opForm.reason"
            :placeholder="
              opAction === 'reject' ? '拒绝原因（必填）' : '失败原因（必填）'
            "
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'success'" label="第三方单号">
          <el-input
            v-model="opForm.thirdPartyOrderNo"
            placeholder="第三方打款单号"
            style="width: 260px"
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="opSubmitting" @click="opVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="opSubmitting" :disabled="opSubmitting" @click="submitOperate"
          >确认</ReButton
        >
      </template>
    </ReDialog>

    <!-- 提现单详情对话框 -->
    <ReDrawer
      v-model="detailVisible"
      title="提现申请详情"
      size="720px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <div v-loading="detailLoading" class="pay-detail">
        <ReAlert
          v-if="detailError"
          :title="detailError"
          type="error"
          show-icon
          :closable="false"
        />
        <ReDescriptions v-if="detail" :column="detailColumnCount" border size="small" class="pay-desc pay-desc--bordered">
          <ReDescriptionsItem label="提现单号">{{
            detail.withdrawNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag :type="statusTag(detail.status)" size="small">{{
              enumLabel(WITHDRAW_APPROVAL_STATUSES, detail.status)
            }}</ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="商户">{{
            detail.merchantName || "商户信息不可用"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="用户">{{
            detail.userName || "用户信息不可用"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="提现金额">
            <span class="pay-amount pay-amount--out">{{
              fmtAmount(detail.amount)
            }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="收款人">{{
            detail.accountName ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="开户银行">{{
            detail.bankName ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="银行账号">{{
            detail.bankAccount ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="审批人">{{
            operatorLabel(detail.operator)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="审批时间">{{
            fmtTime(detail.approveTime)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="申请时间">{{
            fmtTime(detail.createdAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="更新时间">{{
            fmtTime(detail.updatedAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="备注" :span="2">{{
            detail.remark ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="钱包单状态">
            {{
              detailWalletOrder?.status
                ? walletStatusLabel(detailWalletOrder.status)
                : detail.status === "APPROVED"
                  ? "处理中（钱包单未回读）"
                  : "未创建"
            }}
          </ReDescriptionsItem>
          <ReDescriptionsItem
            v-if="detailWalletOrder?.status === 'FAILED'"
            label="失败原因"
            :span="2"
          >{{
            detailWalletOrder.remark ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="三方单号">{{
            detailWalletOrder?.thirdPartyOrderNo ?? "-"
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="完成时间">{{
            fmtTime(detailWalletOrder?.completedAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="当前可用余额">
            {{ detailAccount ? fmtAmount(detailAccount.availableBalance) : "-" }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="当前冻结余额">
            {{ detailAccount ? fmtAmount(detailAccount.frozenBalance) : "-" }}
          </ReDescriptionsItem>
        </ReDescriptions>
        <div v-if="detailLogs.length" class="pay-detail-logs">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">该单资金流水</span>
          </div>
          <ReTable
            :data="detailLogRows"
            :columns="detailLogColumns"
            :loading="detailLoading"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 300 }"
            :settings="{ border: true, size: 'small' }"
            table-id="payment-withdraw-detail-logs"
            empty-text="暂无资金流水"
          >
            <template #col-changeType="{ row }">{{ (row as unknown as WalletAccountLog).changeType === "IN" ? "入账" : "支出" }}</template>
            <template #col-changeAmount="{ row }">{{ fmtAmount((row as unknown as WalletAccountLog).changeAmount) }}</template>
            <template #col-balanceBefore="{ row }">{{ fmtAmount((row as unknown as WalletAccountLog).balanceBefore) }}</template>
            <template #col-balanceAfter="{ row }">{{ fmtAmount((row as unknown as WalletAccountLog).balanceAfter) }}</template>
            <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as WalletAccountLog).createdAt) }}</template>
          </ReTable>
        </div>
        <div v-else-if="!detailLoading && !detailError" class="pay-empty">
          暂无详情
        </div>
      </div>
    </ReDrawer>
  </div>
</template>
