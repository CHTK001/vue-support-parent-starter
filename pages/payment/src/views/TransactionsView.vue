<!--
  交易流水页。

  <p>真实对接 /api/transaction/page（pageNum/pageSize 命名；status 为 Integer，
  0=失败 1=成功 2=处理中；transactionType 为 PAY/REFUND）。只读页面。</p>

  <p>过滤栏常显（search-default-collapsed=false）；状态用 ReSegmented 快捷筛选并即时查询；
  商户/渠道显示名称（缺失显示占位，不回退裸 ID）；订单号可跳订单管理页；详情报文默认折叠、
  展开即脱敏，原文经「复制完整报文」取得。</p>
-->
<script setup lang="ts">
import ReMoney from "@repo/ui/re-money";
import ReTable, {
  type RePageResult,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import { ElMessage } from "element-plus";
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReDrawer from "@repo/ui/re-drawer";
import ReSegmented from "@repo/ui/re-segmented";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import {
  DATE_RANGE_SHORTCUTS,
  dateRangeParams,
} from "../components/payDateRange";
import { loadMerchantSelectOptions } from "../components/payOptions";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  ReDescriptions,
  ReDescriptionsItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import type { FlowGraphData, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
/** 生命周期图较大，详情抽屉打开时才异步加载；默认展示，不折叠 */
const ReFlowGraph = defineAsyncComponent({
  loader: () => import("@repo/ui/re-flow-graph"),
  delay: 150,
  timeout: 20000,
});
import {
  type PageQuery,
  type OrderStateLogVO,
  type TransactionRecord,
  fetchOrderLogs,
  fetchTransactionDetail,
  fetchTransactionPage,
} from "../api/paymentApi";
import {
  CHANNEL_TYPES,
  CHANNEL_TYPE_TAG,
  NAME_PLACEHOLDERS,
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_TAG,
  TRANSACTION_TYPE_TAG,
  TRANSACTION_TYPES,
  displayName,
  maskPayload,
  sumDecimalStrings,
  type TagType,
  enumLabel,
  fmtAmount,
  currencySymbol,
  fmtTime,
} from "./payCommon";
import { ORDER_STATES } from "../api/paymentApi";
import { useSearchUrlSync } from "./useSearchUrlSync";

const router = useRouter();

/** 列表查询条件（ReTable 自带 ReSearch 的双向模型） */
const searchModel = ref<Record<string, unknown>>({
  merchantId: "",
  orderNo: "",
  transactionType: "",
  status: "",
  keyword: "",
  dateRange: null,
});
// 筛选条件与 URL 同步；status 在 URL 里是字符串，回填时保持字符串即可（后端按字符串解析）
useSearchUrlSync(searchModel, { onChange: () => void load(1) });

/** 状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...TRANSACTION_STATUSES.map((item) => ({
    label: item.label,
    value: String(item.value),
  })),
];
const statusFilter = ref<string | number>("");

function onStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statusFilter.value = next;
  searchModel.value.status = next === "" ? "" : Number(next);
  void load(1);
}

/** ReTable 自带 ReSearch 的过滤项配置（状态已移入 ReSegmented） */
const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    { key: "orderNo", label: "订单号", type: "input", placeholder: "订单号" },
    {
      key: "transactionType",
      label: "交易类型",
      type: "select",
      options: TRANSACTION_TYPES.map((t) => ({
        label: t.label,
        value: t.value,
      })),
      placeholder: "全部",
    },
    {
      key: "dateRange",
      label: "创建时间",
      type: "daterange",
      span: 2,
      attrs: { shortcuts: DATE_RANGE_SHORTCUTS },
    },
    {
      key: "keyword",
      label: "关键词",
      type: "input",
      placeholder: "流水号 / 订单号 / 第三方交易号（仅本页）",
    },
  ],
};
const rows = ref<TransactionRecord[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const transactionTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

/** 商户 id → 名称（列表按需补齐；取不到的商户显示占位，不显示 ID） */
const merchantNameMap = ref<Record<string, string>>({});

async function loadMerchantNames(): Promise<void> {
  try {
    const options = await loadMerchantSelectOptions({});
    const next: Record<string, string> = {};
    for (const option of options) {
      // label 形如「商户名称 · 商户编号」，只取名称部分作为展示
      const name = option.label.split(" · ")[0]?.trim();
      if (name) next[option.value] = name;
    }
    merchantNameMap.value = next;
  } catch {
    // 名称映射失败不阻断列表：表格按占位展示，绝不回退裸 ID
  }
}

onMounted(() => {
  void loadMerchantNames();
});
onBeforeUnmount(() => {
  if (previewHideTimer !== null) {
    window.clearTimeout(previewHideTimer);
    previewHideTimer = null;
  }
  previewCache.clear();
});

function merchantLabel(row: TransactionRecord): string {
  const direct = row.merchantName?.trim();
  if (direct) return direct;
  const mapped = merchantNameMap.value[String(row.merchantId)]?.trim();
  return displayName(mapped, NAME_PLACEHOLDERS.merchant);
}

function channelLabel(row: TransactionRecord): string {
  const direct = row.channelName?.trim();
  if (direct) return direct;
  const typeLabel = enumLabel(CHANNEL_TYPES, row.channelType);
  return typeLabel === "-" ? NAME_PLACEHOLDERS.channel : typeLabel;
}

function channelTag(row: TransactionRecord): TagType {
  return CHANNEL_TYPE_TAG[row.channelType ?? ""] ?? "info";
}

function typeTag(type: string | null): TagType {
  return TRANSACTION_TYPE_TAG[type ?? ""] ?? "info";
}

/**
 * 关键词过滤：后端 /transaction/page 支持 merchantId/orderNo/transactionType/status 与
 * 创建时间区间，但没有关键词参数，单号类关键字仍在本页内过滤，界面标注「本页」。
 */
const displayRows = computed<TransactionRecord[]>(() => {
  const kw = String(searchModel.value.keyword ?? "")
    .trim()
    .toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) =>
    [
      row.transactionNo,
      row.orderNo ?? "",
      row.thirdPartyTransactionNo ?? "",
      row.merchantName ?? merchantNameMap.value[String(row.merchantId)] ?? "",
      row.channelName ?? "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(kw),
  );
});

const pageSummary = computed(() => {
  const sum = (type: string) =>
    sumDecimalStrings(
      displayRows.value
        .filter((row) => row.transactionType === type)
        .map((row) => row.amount),
    );
  return {
    pay: sum("PAY"),
    refund: sum("REFUND"),
    count: displayRows.value.length,
  };
});

async function loadPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<TransactionRecord>> {
  loading.value = true;
  loadError.value = "";
  try {
    const model = searchModel.value;
    const query: PageQuery & Record<string, unknown> = {
      pageNum: page,
      pageSize: size,
    };
    if (model.merchantId) query.merchantId = Number(model.merchantId);
    if (String(model.orderNo ?? "").trim())
      query.orderNo = String(model.orderNo).trim();
    if (model.transactionType) query.transactionType = model.transactionType;
    if (
      model.status !== "" &&
      model.status !== null &&
      model.status !== undefined
    ) {
      query.status = Number(model.status);
    }
    Object.assign(
      query,
      dateRangeParams(
        Array.isArray(model.dateRange) ? (model.dateRange as string[]) : null,
      ),
    );
    const result = await fetchTransactionPage(query);
    rows.value = result.data ?? [];
    return { data: displayRows.value, total: result.total ?? 0 };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载交易流水失败";
    return { data: [], total: 0 };
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<TransactionRecord>): void {
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await transactionTable.value?.goto(page, pageSize.value);
}

// 实时：有新流水时静默刷新当前页
usePaymentRealtimeRefresh(["transactions"], () => {
  void load();
});

function onSearchReset(): void {
  statusFilter.value = "";
  searchModel.value.status = "";
  void load(1);
}

/** 点击订单号 → 订单管理页按订单号预置筛选（订单页已监听 route.query.orderNo） */
function goOrder(orderNo: string | null): void {
  if (!orderNo) return;
  void router.push({ path: "/orders", query: { orderNo } });
}

// ---------- 详情（报文默认折叠 + 脱敏，原文可复制） ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<TransactionRecord | null>(null);
const orderLogs = ref<OrderStateLogVO[]>([]);
const showRequestPayload = ref(false);
const showResponsePayload = ref(false);

/** 生命周期节点类型：只用系统内置类型名，不写死颜色 */
const LIFECYCLE_NODE_TYPES: FlowNodeTypeDef[] = [
  { type: "start", label: "起始", fixed: true },
  { type: "process", label: "流转", fixed: true },
  { type: "success", label: "成功", fixed: true },
  { type: "exception", label: "异常", fixed: true },
];

/** 用真实订单状态日志与流水字段绘制生命周期；没有日志时保留流水自身四个真实阶段 */
function buildLifecycle(row: TransactionRecord | null, logs: OrderStateLogVO[]): FlowGraphData {
  if (!row) return { nodes: [], edges: [] };
  const nodes: FlowGraphData["nodes"] = [];
  const edges: FlowGraphData["edges"] = [];
  const amountText = `${currencySymbol("CNY")}${fmtAmount(row.amount)}`;
  const count = orderLogs.value.length ? orderLogs.value.length + 1 : 4;
  const columns = count > 2 ? 2 : Math.max(1, count);
  const position = (index: number) => {
    const rowIndex = Math.floor(index / columns);
    const column = index % columns;
    // 第二行反向排布，让 1→2 竖连、2→3 横连，连线不会被节点遮挡
    const slot = rowIndex % 2 === 0 ? column : columns - 1 - column;
    return { x: slot * 360, y: rowIndex * 150 };
  };
  const push = (id: string, type: string, label: string, data: Record<string, unknown>, index: number) => {
    const rawTime = data.time && data.time !== "-" ? fmtTime(data.time as string | null) : "-";
    const shortTime = rawTime === "-" ? "-" : rawTime.slice(-8);
    const statusText = String(data.status ?? data.toState ?? data.event ?? label);
    const point = position(index);
    nodes.push({
      id,
      type,
      label: statusText,
      data: {
        ...data,
        presentation: {
          summary: shortTime,
          badges: [amountText, data.event ? String(data.event) : ""].filter(Boolean).slice(0, 2),
        },
      },
      x: point.x,
      y: point.y,
    });
  };
  const link = (from: string, to: string, label: string) => {
    const source = nodes.find(n => n.id === from);
    const target = nodes.find(n => n.id === to);
    const vertical = source && target && source.y !== target.y;
    edges.push({
      id: `${from}-${to}`, from, to, label, kind: "normal",
      fromPort: vertical ? "bottom" : source && target && source.x > target.x ? "left" : "right",
      toPort: vertical ? "top" : source && target && source.x > target.x ? "right" : "left",
    });
  };
  const statusLabel = row.status === 1 ? "成功" : row.status === 0 ? "失败" : "处理中";
  if (orderLogs.value.length) {
    push("create", "start", "订单创建", {
      status: "订单创建", time: orderLogs.value[0].createdAt ?? row.createdAt, operator: "system", event: "CREATE",
    }, 0);
    orderLogs.value.forEach((log, index) => {
      const type = index === orderLogs.value.length - 1 && statusLabel === "失败" ? "exception" : "process";
      const label = enumLabel(ORDER_STATES, log.toState) || log.toState || "状态变更";
      push(`log-${log.id ?? index}`, type, label, {
        status: label,
        from: log.fromState ?? "-",
        to: log.toState ?? "-",
        event: log.event ?? "-",
        operator: log.operator ?? "-",
        remark: log.remark ?? "-",
        time: log.createdAt ?? "-",
      }, index + 1);
      link(index === 0 ? "create" : `log-${orderLogs.value[index - 1].id ?? index - 1}`, `log-${log.id ?? index}`, log.event ?? "流转");
    });
  } else {
    push("created", "start", "流水受理", { status: "流水受理", time: row.createdAt ?? "-", no: row.transactionNo }, 0);
    push("request", "process", row.requestPayload ? "渠道请求已记录" : "渠道请求无报文", { status: row.requestPayload ? "渠道请求已记录" : "渠道请求无报文", time: row.createdAt ?? "-", payload: row.requestPayload ? "已记录" : "无" }, 1);
    push("response", "process", row.responsePayload ? "渠道响应已记录" : "渠道响应无报文", { status: row.responsePayload ? "渠道响应已记录" : "渠道响应无报文", time: row.createdAt ?? "-", payload: row.responsePayload ? "已记录" : "无" }, 2);
    push("result", statusLabel === "失败" ? "exception" : statusLabel === "成功" ? "success" : "process", `交易${statusLabel}`, {
      status: `交易${statusLabel}`,
      time: row.createdAt ?? "-",
      statusCode: row.status ?? "-",
      type: enumLabel(TRANSACTION_TYPES, row.transactionType) || row.transactionType || "-",
      amount: fmtAmount(row.amount),
    }, 3);
    link("created", "request", "受理");
    link("request", "response", "回执");
    link("response", "result", "结算");
  }
  return { nodes, edges };
}

const lifecycleData = computed<FlowGraphData>(() => buildLifecycle(detail.value, orderLogs.value));

/** 行悬停预览：真实详情 + 生命周期流程图，与详情抽屉同源 */
const previewRow = ref<TransactionRecord | null>(null);
const previewDetail = ref<TransactionRecord | null>(null);
const previewLogs = ref<OrderStateLogVO[]>([]);
const previewVisible = ref(false);
const previewAnchor = shallowRef<HTMLElement | null>(null);
const previewLoading = ref(false);
let previewHideTimer: number | null = null;
let previewToken = 0;
const previewCache = new Map<number, { detail: TransactionRecord; logs: OrderStateLogVO[] }>();

const previewLifecycle = computed<FlowGraphData>(() => buildLifecycle(previewDetail.value ?? previewRow.value, previewLogs.value));

async function loadPreview(row: TransactionRecord): Promise<void> {
  const token = ++previewToken;
  const cached = previewCache.get(row.id);
  if (cached) {
    if (token === previewToken) {
      previewDetail.value = cached.detail;
      previewLogs.value = cached.logs;
      previewLoading.value = false;
    }
    return;
  }
  previewDetail.value = row;
  previewLogs.value = [];
  previewLoading.value = true;
  try {
    const loaded = await fetchTransactionDetail(row.id);
    let logs: OrderStateLogVO[] = [];
    if (loaded?.orderId) {
      try { logs = await fetchOrderLogs(loaded.orderId); } catch { logs = []; }
    }
    if (token !== previewToken) return;
    previewCache.set(row.id, { detail: loaded, logs });
    previewDetail.value = loaded;
    previewLogs.value = logs;
  } catch {
    if (token === previewToken) {
      previewDetail.value = row;
      previewLogs.value = [];
    }
  } finally {
    if (token === previewToken) previewLoading.value = false;
  }
}

function onRowHover(row: unknown, column?: unknown, event?: MouseEvent): void {
  if (previewHideTimer !== null) {
    window.clearTimeout(previewHideTimer);
    previewHideTimer = null;
  }
  const record = row as TransactionRecord;
  previewRow.value = record;
  previewAnchor.value = (event?.currentTarget as HTMLElement) ?? (event?.target as HTMLElement)
    ?? (document.querySelector(".pay-table tbody tr:hover") as HTMLElement | null);
  previewVisible.value = true;
  void loadPreview(record);
}

function onRowLeave(): void {
  if (previewHideTimer !== null) window.clearTimeout(previewHideTimer);
  previewHideTimer = window.setTimeout(() => {
    previewVisible.value = false;
    previewHideTimer = null;
  }, 180);
}

function cancelPreviewHide(): void {
  if (previewHideTimer !== null) {
    window.clearTimeout(previewHideTimer);
    previewHideTimer = null;
  }
}

async function openDetail(row: TransactionRecord): Promise<void> {
  detail.value = row;
  orderLogs.value = [];
  showRequestPayload.value = false;
  showResponsePayload.value = false;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchTransactionDetail(row.id);
    const loaded = detail.value;
    if (loaded?.orderId) {
      try {
        orderLogs.value = await fetchOrderLogs(loaded.orderId);
      } catch {
        // 关联订单日志不可用时保留流水自身阶段，不伪造生命周期
      }
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载流水详情失败",
    );
  } finally {
    detailLoading.value = false;
  }
}

async function copyPayload(
  text: string | null | undefined,
  label: string,
): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success(`${label}已复制（原文）`);
  } catch {
    ElMessage.warning("复制失败，请手动选择文本复制");
  }
}

function statusTag(status: number | null): TagType {
  if (status === null || status === undefined) return "info";
  return TRANSACTION_STATUS_TAG[status] ?? "info";
}
</script>

<template>
  <div class="pay-page pay-page--transactions">
    <PaymentStatSummary
      menu="transactions"
      scope="当前页可见流水 · 含所有状态，非结算净额"
      :loading="loading"
      :fallback-items="[
        { label: '可见流水', value: pageSummary.count, unit: '笔' },
        {
          label: '支付记录金额',
          value: pageSummary.pay,
          unit: '元',
          tone: 'brand',
        },
        { label: '退款记录金额', value: pageSummary.refund, unit: '元' },
        { label: '查询匹配总数', value: total, unit: '笔' },
      ]"
    />
    <div class="pay-card pay-card--transactions">
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="load(1)">
      <ReTable
        ref="transactionTable"
        table-id="payment-transactions"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="false"
        :search-default-collapsed="false"
        v-model:search-model="searchModel"
        :search="SEARCH"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
        @row-mouse-enter="onRowHover"
        @row-mouse-leave="onRowLeave"
        @row-click="onRowHover"
        @cell-mouse-enter="onRowHover"
        @search="load(1)"
        @search-reset="onSearchReset"
        @load="onRowsLoaded"
      >
        <!-- 状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
        <template #search-nav>
          <ReSegmented
            :model-value="statusFilter"
            :options="STATUS_OPTIONS"
            aria-label="交易状态快捷筛选"
            @change="onStatusChange"
          />
        </template>
        <el-table-column
          label="交易流水号"
          min-width="200"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="pay-no">{{ row.transactionNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="交易类型" width="100">
          <template #default="{ row }">
            <ReTag :type="typeTag(row.transactionType)" size="small">
              {{ enumLabel(TRANSACTION_TYPES, row.transactionType) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="金额" width="120" align="right">
          <template #default="{ row }">
            <span
              class="pay-amount"
              :class="
                row.transactionType === 'REFUND'
                  ? 'pay-amount--out'
                  : 'pay-amount--in'
              "
            >
              <ReMoney class="pay-amount__icon" aria-hidden="true" />
              {{ fmtAmount(row.amount) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="渠道" width="140" show-overflow-tooltip>
          <template #default="{ row }">
            <ReTag
              v-if="row.channelType || row.channelName"
              :type="channelTag(row)"
              size="small"
            >
              {{ channelLabel(row) }}
            </ReTag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <ReTag :type="statusTag(row.status)" size="small">
              {{ enumLabel(TRANSACTION_STATUSES, row.status) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="订单号" min-width="190" show-overflow-tooltip>
          <template #default="{ row }">
            <ReButton
              v-if="row.orderNo"
              link
              type="primary"
              :title="`查看订单 ${row.orderNo}`"
              @click="goOrder(row.orderNo)"
              >{{ row.orderNo }}</ReButton
            >
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          label="第三方交易号"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="pay-no">{{ row.thirdPartyTransactionNo ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ merchantLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <ReButton
              layout="square"
              icon="View"
              tip="详情"
              @click="openDetail(row)"
            />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无交易流水</div>
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 流水详情抽屉 -->
    <ReDrawer
      v-model="detailVisible"
      title="交易流水详情"
      size="900px"
      class="pay-drawer"
      destroy-on-close
      close-only
    >
      <div v-loading="detailLoading" class="pay-detail">
        <ReDescriptions
          v-if="detail"
          :column="2"
          border
          size="small"
          class="pay-desc pay-desc--bordered"
        >
          <ReDescriptionsItem label="流水号">{{
            detail.transactionNo
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="订单号">
            <ReButton
              v-if="detail.orderNo"
              link
              type="primary"
              :title="`查看订单 ${detail.orderNo}`"
              @click="goOrder(detail.orderNo)"
              >{{ detail.orderNo }}</ReButton
            >
            <span v-else>-</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="交易类型">
            <ReTag :type="typeTag(detail.transactionType)" size="small">
              {{ enumLabel(TRANSACTION_TYPES, detail.transactionType) }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="状态">
            <ReTag :type="statusTag(detail.status)" size="small">
              {{ enumLabel(TRANSACTION_STATUSES, detail.status) }}
            </ReTag>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="金额">
            <span
              class="pay-amount"
              :class="
                detail.transactionType === 'REFUND'
                  ? 'pay-amount--out'
                  : 'pay-amount--in'
              "
            >
              <ReMoney class="pay-amount__icon" aria-hidden="true" />
              {{ fmtAmount(detail.amount) }}
            </span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="渠道">
            <ReTag
              v-if="detail.channelType || detail.channelName"
              :type="channelTag(detail)"
              size="small"
            >
              {{ channelLabel(detail) }}
            </ReTag>
            <span v-else>-</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="商户">{{
            merchantLabel(detail)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="第三方交易号" :span="2">
            {{ detail.thirdPartyTransactionNo ?? "-" }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="发生时间">{{
            fmtTime(detail.createdAt)
          }}</ReDescriptionsItem>
          <ReDescriptionsItem label="备注">{{
            detail.remark ?? "-"
          }}</ReDescriptionsItem>
        </ReDescriptions>

        <div class="pay-toolbar">
          <span class="pay-toolbar-title">生命周期</span>
          <span class="pay-toolbar-tip"
            >默认展示 · 节点数据来自真实订单状态日志或流水字段</span
          >
        </div>
        <div v-if="lifecycleData.nodes.length" class="pay-lifecycle">
          <ReFlowGraph
            :data="lifecycleData"
            :node-types="LIFECYCLE_NODE_TYPES"
            readonly
            :show-toolbar="false"
            :show-palette="false"
            :show-properties="false"
            :zoom="true"
            :wheel-zoom-requires-modifier="false"
            :panning="true"
            height="320px"
          />
        </div>
        <div v-else class="pay-empty">暂无生命周期数据</div>

        <div class="pay-toolbar">
          <span class="pay-toolbar-title">报文</span>
          <span class="pay-toolbar-tip"
            >默认折叠 · 展开内容已脱敏；需要原文请使用「复制完整报文」</span
          >
        </div>
        <div class="pay-payload-toggle">
          <ReButton
            size="small"
            :icon="showRequestPayload ? 'ArrowUp' : 'ArrowDown'"
            @click="showRequestPayload = !showRequestPayload"
            >{{ showRequestPayload ? "收起请求报文" : "查看请求报文" }}</ReButton
          >
          <ReButton
            v-if="detail?.requestPayload"
            size="small"
            icon="CopyDocument"
            @click="copyPayload(detail?.requestPayload, '请求报文')"
            >复制完整请求报文</ReButton
          >
          <ReButton
            size="small"
            :icon="showResponsePayload ? 'ArrowUp' : 'ArrowDown'"
            @click="showResponsePayload = !showResponsePayload"
            >{{
              showResponsePayload ? "收起响应报文" : "查看响应报文"
            }}</ReButton
          >
          <ReButton
            v-if="detail?.responsePayload"
            size="small"
            icon="CopyDocument"
            @click="copyPayload(detail?.responsePayload, '响应报文')"
            >复制完整响应报文</ReButton
          >
        </div>
        <template v-if="detail">
          <div v-if="showRequestPayload" class="pay-payload-block">
            <div class="pay-payload-head">
              <span>请求报文</span>
              <ReTag type="info" size="small">已脱敏</ReTag>
            </div>
            <pre class="pay-payload">{{
              detail.requestPayload
                ? maskPayload(detail.requestPayload)
                : "无请求报文"
            }}</pre>
          </div>
          <div v-if="showResponsePayload" class="pay-payload-block">
            <div class="pay-payload-head">
              <span>响应报文</span>
              <ReTag type="info" size="small">已脱敏</ReTag>
            </div>
            <pre class="pay-payload">{{
              detail.responsePayload
                ? maskPayload(detail.responsePayload)
                : "无响应报文"
            }}</pre>
          </div>
        </template>
        <div v-else class="pay-empty">暂无详情</div>
      </div>
      <template #footer>
        <ReButton @click="detailVisible = false">关闭</ReButton>
      </template>
    </ReDrawer>

    <!-- 流水行悬停：真实生命周期流程图 -->
    <el-popover
      v-model:visible="previewVisible"
      trigger="hover"
      placement="right-start"
      :width="560"
      :show-after="120"
      :hide-after="180"
      virtual-triggering
      :virtual-ref="previewAnchor"
      popper-class="pay-tx-flow-popover"
      @mouseenter="cancelPreviewHide"
      @mouseleave="onRowLeave"
    >
      <div v-if="previewRow" class="pay-tx-flow">
        <div class="pay-tx-flow__head">
          <span>生命周期 · {{ previewRow.transactionNo }}</span>
          <ReButton layout="square" icon="View" tip="打开详情" aria-label="打开详情" @click="openDetail(previewRow); previewVisible = false" />
        </div>
        <div v-loading="previewLoading" class="pay-tx-flow__body">
          <ReFlowGraph
            v-if="previewLifecycle.nodes.length"
            :data="previewLifecycle"
            :node-types="LIFECYCLE_NODE_TYPES"
            engine="25d"
            readonly
            :show-toolbar="false"
            :show-palette="false"
            :show-properties="false"
            :zoom="true"
            :wheel-zoom-requires-modifier="false"
            :panning="true"
            height="240px"
          />
          <div v-else-if="!previewLoading" class="pay-empty">暂无生命周期数据</div>
        </div>
      </div>
    </el-popover>
  </div>
</template>