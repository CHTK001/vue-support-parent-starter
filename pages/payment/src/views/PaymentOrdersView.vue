<!--
  支付订单管理页。

  <p>真实对接 /api/order/*：分页列表（page/size 命名）、详情、状态日志、
  客服取消/关闭、状态操作（发起支付/支付成功/支付失败/完成/退款申请）。全部为后端
  契约端点，无 mock；资金操作与客服动作均需二次确认或表单录入，写入后刷新列表。</p>

  <p>UI 只显示名称：商户/支付方/渠道优先取后端名称字段，缺失显示占位，不回退裸 ID。
  状态规则唯一来源仍是后端 Spring StateMachine，前端只做展示翻译与菜单门禁。</p>
-->
<script setup lang="ts">
import { ElDescriptions, ElDescriptionsItem, ElMessage } from "element-plus";
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import { useRoute } from "vue-router";
import { confirmThen, message as appMessage } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { useRouter } from "vue-router";
import ReSegmented from "@repo/ui/re-segmented";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, {
  type RePageResult,
  type ReTableColumn,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import type {
  FlowEdge,
  FlowGraphData,
  FlowNode,
  FlowNodeTypeDef,
} from "@repo/ui/re-flow-graph";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import PayLinkTip from "../components/PayLinkTip.vue";
import {
  DATE_RANGE_SHORTCUTS,
  dateRangeParams,
} from "../components/payDateRange";
import { loadMerchantSelectOptions } from "../components/payOptions";
import {
  ReFormItem,
  ReDropdown,
  ReDropdownMenu,
  ReDropdownItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import {
  CHANNEL_TYPES,
  ORDER_EVENTS,
  ORDER_ITEM_SOURCES,
  ORDER_STATES,
  type OrderItemVO,
  type OrderStateLogVO,
  type OrderVO,
  cancelOrder,
  closeOrder,
  enumLabel,
  confirmWalletQr,
  fetchOrderLogs,
  fetchQrCodeImage,
  generateQrCode,
  type QrCodeResultVO,
  fetchOrderPage,
  fetchOrderDetail,
  operateOrder,
  refundOrder,
} from "../api/paymentApi";
import {
  CHANNEL_TYPE_TAG,
  NAME_PLACEHOLDERS,
  ORDER_STATE_TAG,
  displayName,
  statusText as displayStatusText,
  sumDecimalStrings,
  type TagType,
  fmtAmount,
  fmtTime,
  currencyLabel,
  currencySymbol,
  currentOperatorName,
} from "./payCommon";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";
import { useSearchUrlSync } from "./useSearchUrlSync";
import { useColumnPreset } from "./useColumnPreset";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";

const router = useRouter();
const ORDER_COLUMN_PRESETS = [
  {
    label: "完整",
    value: "all",
    columns: [
      "orderNo",
      "user",
      "merchant",
      "channel",
      "subject",
      "quantityAmount",
      "status",
      "payTime",
      "actions",
    ],
  },
  {
    label: "财务对账",
    value: "finance",
    columns: [
      "orderNo",
      "merchant",
      "quantityAmount",
      "status",
      "payTime",
      "createdAt",
      "actions",
    ],
  },
  {
    label: "客服简洁",
    value: "service",
    columns: [
      "orderNo",
      "user",
      "merchant",
      "subject",
      "quantityAmount",
      "status",
      "payTime",
      "actions",
    ],
  },
] as const;
const {
  preset: orderPreset,
  options: orderPresetOptions,
  visible: orderColumnVisible,
} = useColumnPreset("payment:orders:column-preset", ORDER_COLUMN_PRESETS, {
  narrowDefaultValue: "service",
  narrowMaxWidth: 600,
});

/** 订单主表列定义：按当前列预设可见性动态组装，与原 element 子列逐列对齐 */
const orderColumns = computed<ReTableColumn[]>(() => [
  ...(orderColumnVisible("orderNo") ? [{ prop: "orderNo", label: "订单号", slot: "orderNo", minWidth: 150, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("user") ? [{ prop: "userName", label: "支付方", slot: "user", minWidth: 90, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("merchant") ? [{ prop: "merchantName", label: "商户", slot: "merchant", minWidth: 120, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("channel") ? [{ prop: "channelType", label: "渠道", slot: "channel", minWidth: 80, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("subject") ? [{ prop: "subject", label: "商品摘要", minWidth: 120, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("quantityAmount") ? [{ prop: "quantityAmount", label: "数量 / 金额", slot: "quantityAmount", minWidth: 170, align: "right", showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("status") ? [{ prop: "status", label: "状态", slot: "status", minWidth: 100, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("payTime") ? [{ prop: "payTime", label: "时间", slot: "payTime", width: 170 } as ReTableColumn] : []),
  ...(orderColumnVisible("createdAt") ? [{ prop: "createdAt", label: "创建时间", slot: "createdAt", minWidth: 130, showOverflowTooltip: true } as ReTableColumn] : []),
  ...(orderColumnVisible("actions") ? [{ prop: "actions", label: "操作", slot: "actions", width: 192, fixed: "right" } as ReTableColumn] : []),
]);

/** ReFlowGraph 体积较大（含 Three.js 2.5D 内核），抽屉打开时才异步加载 */
const ReFlowGraph = defineAsyncComponent({
  loader: () => import("@repo/ui/re-flow-graph"),
  delay: 150,
  timeout: 20000,
});

/** 支持从优惠券「关联订单」跳转过来时预置订单号筛选 */
const route = useRoute();
/** 列表查询条件（ReTable 自带 ReSearch 的双向模型） */
const searchModel = ref<Record<string, unknown>>({
  orderNo: "",
  productKeyword: "",
  merchantId: "",
  status: "",
  dateRange: null,
});
// 筛选条件与 URL 双向同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(searchModel, { onChange: () => void load(1) });

/** 订单状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...ORDER_STATES.map((s) => ({ label: s.label, value: s.value })),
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

/** ReTable 自带 ReSearch 的过滤项配置（订单状态已移入 ReSegmented） */
const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "orderNo", label: "订单号", type: "input", placeholder: "订单号" },
    {
      key: "productKeyword",
      label: "商品",
      type: "input",
      placeholder: "商品名称或摘要关键词",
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
      label: "创建时间",
      type: "daterange",
      span: 2,
      attrs: { shortcuts: DATE_RANGE_SHORTCUTS },
    },
  ],
};
const rows = ref<OrderVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const orderTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

async function loadPage({
  page,
  pageSize: size,
}: ReTableLoadParams): Promise<RePageResult<OrderVO>> {
  loading.value = true;
  loadError.value = "";
  try {
    const model = searchModel.value;
    const range = Array.isArray(model.dateRange)
      ? (model.dateRange as string[])
      : null;
    const result = await fetchOrderPage({
      page,
      size,
      orderNo: String(model.orderNo ?? "").trim() || undefined,
      productKeyword: String(model.productKeyword ?? "").trim() || undefined,
      merchantId: model.merchantId ? Number(model.merchantId) : undefined,
      status: String(model.status ?? "") || undefined,
      ...dateRangeParams(range),
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载订单失败";
    return { data: [], total: 0 };
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<OrderVO>): void {
  rows.value = result.data ?? result.records ?? [];
  total.value = result.total ?? 0;
}

async function load(page = pageNo.value): Promise<void> {
  await orderTable.value?.goto(page, pageSize.value);
}

// 实时：有新订单或状态变化时静默刷新当前页
usePaymentRealtimeRefresh(["orders", "orderStates"], () => {
  void load();
});

/** 导出当前筛选下的全部订单（分页拉全量，不是当前页） */
const exporting = ref(false);
async function exportOrders(): Promise<void> {
  exporting.value = true;
  try {
    const model = searchModel.value;
    const range = Array.isArray(model.dateRange)
      ? (model.dateRange as string[])
      : null;
    const {
      rows: all,
      total: allTotal,
      truncated,
    } = await collectAll<OrderVO>((page, size) =>
      fetchOrderPage({
        page,
        size,
        orderNo: String(model.orderNo ?? "").trim() || undefined,
        merchantId: model.merchantId ? Number(model.merchantId) : undefined,
        status: String(model.status ?? "") || undefined,
        ...dateRangeParams(range),
      }),
    );
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的订单");
      return;
    }
    downloadCsv(
      `支付订单-${stampSuffix()}`,
      [
        { title: "订单号", value: (r) => r.orderNo },
        { title: "商户", value: (r) => r.merchantName || "商户信息不可用" },
        { title: "支付方", value: (r) => r.userName || "用户信息不可用" },
        {
          title: "渠道",
          value: (r) =>
            `${channelDisplay(r)}${
              (r as OrderVO).channelImplemented === false ? "（暂未实现）" : ""
            }`,
        },
        { title: "币种", value: (r) => currencyOf(r) },
        // 与列表「数量 / 金额」合并列同源：同一套 orderQuantity/orderUnit/moneySymbol/fmtAmount 口径
        {
          title: "数量",
          value: (r) =>
            orderQuantity(r) === "-"
              ? "-"
              : `${orderQuantity(r)} ${orderUnit(r)}`,
        },
        {
          title: "订单金额",
          value: (r) => moneySymbol(r) + fmtAmount(r.orderAmount),
        },
        {
          title: "已付金额",
          value: (r) => moneySymbol(r) + fmtAmount(r.paidAmount),
        },
        {
          title: "退款金额",
          value: (r) =>
            hasRefund(r) ? moneySymbol(r) + fmtAmount(r.refundAmount) : "",
        },
        {
          title: "实收金额",
          value: (r) =>
            hasRefund(r) ? moneySymbol(r) + fmtAmount(netIncome(r)) : "",
        },
        {
          title: "状态",
          value: (r) => {
            const label = displayStatusText(r.statusDesc, r.status, ORDER_STATES);
            return isPartialRefund(r) ? `${label}（部分退款）` : label;
          },
        },
        { title: "商品摘要", value: (r) => r.subject },
        { title: "第三方订单号", value: (r) => r.thirdPartyOrderNo },
        {
          title: "支付开始",
          value: (r) => fmtTime(r.payStartTime ?? r.createdAt),
        },
        { title: "支付完成", value: (r) => fmtTime(r.payTime) },
        {
          title: "退款完成",
          value: (r) => (hasRefund(r) ? fmtTime(r.refundTime) : ""),
        },
        { title: "创建时间", value: (r) => fmtTime(r.createdAt) },
      ],
      all,
    );
    ElMessage.success(
      truncated
        ? `已导出前 ${all.length} 笔（共 ${allTotal} 笔，超出上限请缩小筛选）`
        : `已导出 ${all.length} 笔订单`,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}

/** 订单号列悬停预览：触发点固定在第一列业务编号，避免整行虚拟锚点把浮层推出视口 */
const ORDER_POPPER_OPTIONS = {
  modifiers: [{ name: "flip", options: { fallbackPlacements: ["left-start", "top"] } }],
};

/** 订单号复制：与券号/关联订单号同口径，剪贴板不可用时不静默成功 */
async function copyOrderNo(value: string | null | undefined): Promise<void> {
  const text = String(value ?? "");
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success("订单号已复制");
  } catch {
    ElMessage.warning("浏览器不允许访问剪贴板，请手动选择复制");
  }
}

// ---------- 名称/状态展示助手（UI 只显示名称，绝不回退裸 ID） ----------
function stateLabel(value: string | null | undefined): string {
  return enumLabel(ORDER_STATES, value);
}

function eventLabel(value: string | null | undefined): string {
  return enumLabel(ORDER_EVENTS, value);
}

function channelDisplay(row: OrderVO): string {
  const name = row.channelName?.trim();
  if (name) return name;
  const type = enumLabel(CHANNEL_TYPES, row.channelType);
  return type === "-" ? NAME_PLACEHOLDERS.channel : type;
}

function hasRefund(row: OrderVO): boolean {
  return Number(row.refundAmount ?? 0) > 0 || Boolean(row.refundTime);
}

/** 是否部分退款：以退款金额与已付金额比较为准，后端 partialRefund 优先 */
function isPartialRefund(row: OrderVO): boolean {
  if (row.partialRefund != null) return row.partialRefund;
  const refunded = Number(row.refundAmount ?? 0);
  const paid = Number(row.paidAmount ?? 0);
  return refunded > 0 && refunded < paid;
}

/** 币种展示：后端 currency 为准，缺省按人民币 */
function currencyOf(row: OrderVO): string {
  return (row.currency ?? "").trim().toUpperCase() || "CNY";
}

/** 金额前缀符号（未知币种不加符号） */
function moneySymbol(row: OrderVO): string {
  return currencySymbol(currencyOf(row));
}

/** 实收金额 = 已付 − 已退，部分退款后即为真实到账 */
function netIncome(row: OrderVO): number {
  const paid = Number(row.paidAmount ?? 0);
  const refunded = Number(row.refundAmount ?? 0);
  if (!Number.isFinite(paid)) return 0;
  if (!Number.isFinite(refunded)) return paid;
  return Math.round((paid - refunded) * 100) / 100;
}

/** 商品数量：列表接口已带 items，按明细 quantity 求和；无明细或全为空时显示 - */
function orderQuantity(row: OrderVO): string {
  const quantities = (row.items ?? [])
    .map((item) => item.quantity)
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value),
    );
  return quantities.length
    ? String(quantities.reduce((sum, value) => sum + value, 0))
    : "-";
}

/** 数量单位：取商品扩展表单位；无明细或缺失时回落「件」 */
function orderUnit(row: OrderVO): string {
  const units = (row.items ?? [])
    .map((item) => (item.unit ?? "").trim())
    .filter((unit): unit is string => !!unit);
  return units[0] || "件";
}

/** 单价：优先取订单明细 unitPrice；无明细时按订单金额 / 数量反推 */
function orderUnitPrice(row: OrderVO): number {
  const unit = (row.items ?? [])
    .map((item) => Number(item.unitPrice))
    .find((value) => Number.isFinite(value) && value > 0);
  if (unit !== undefined) return unit;
  const qty = Number(orderQuantity(row));
  const total = Number(row.orderAmount);
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(total) && total > 0) {
    return Math.round((total / qty) * 100) / 100;
  }
  return Number.isFinite(total) ? total : 0;
}

/** 每秒刷新的当前时间，用于待支付订单的前端实时倒计时 */
const now = ref(Date.now());
let countdownTimer: number | null = null;
onMounted(() => {
  countdownTimer = window.setInterval(() => {
    now.value = Date.now();
  }, 1000);
});
onBeforeUnmount(() => {
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
});

/** 是否待支付且有过期时间（显示环状倒计时） */
function isPendingCountdown(row: OrderVO): boolean {
  return row.status === "PENDING" && !!row.expireTime;
}

/** 剩余毫秒（超时归零） */
function remainingMs(row: OrderVO): number {
  if (!row.expireTime) return 0;
  const end = new Date(row.expireTime).getTime();
  return Number.isFinite(end) ? Math.max(0, end - now.value) : 0;
}

/** 过期总时长（创建→过期），用于环状进度；缺失创建时间时按 15 分钟兜底 */
function expireTotalMs(row: OrderVO): number {
  if (!row.expireTime) return 0;
  const end = new Date(row.expireTime).getTime();
  const start = row.createdAt
    ? new Date(row.createdAt).getTime()
    : end - 15 * 60 * 1000;
  return Number.isFinite(end) && Number.isFinite(start)
    ? Math.max(1, end - start)
    : 0;
}

/** 环状进度：剩余比例（0~1） */
function countdownRatio(row: OrderVO): number {
  const total = expireTotalMs(row);
  if (!total) return 0;
  return Math.min(1, Math.max(0, remainingMs(row) / total));
}

/** 倒计时文案：>1 天显示「N天HH:mm」，否则 HH:mm:ss，超时显示「已超时」 */
function countdownText(row: OrderVO): string {
  const ms = remainingMs(row);
  if (ms <= 0) return "已超时";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}天${pad(hours)}:${pad(mins)}`;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

/** 是否紧急（剩余不足 5 分钟） */
function countdownUrgent(row: OrderVO): boolean {
  const ms = remainingMs(row);
  return ms > 0 && ms <= 5 * 60 * 1000;
}

/** 支付耗时：支付开始 → 支付完成；老订单无开始时间时以创建时间兜底 */
function payDuration(row: OrderVO): string {
  return durationBetween(
    row.payStartTime ?? row.createdAt,
    row.payTime ?? row.completeTime,
  );
}

/** 退款耗时：首次发起退款 → 退款完成 */
function refundDuration(row: OrderVO): string {
  return durationBetween(row.refundStartTime, row.refundTime);
}

/** 时长文案：秒 / 分秒 / 时分 */
function durationBetween(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  if (!start || !end) return "";
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return "";
  const seconds = Math.round((to - from) / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 时 ${minutes % 60} 分`;
}

/** 取消来源标签文案 */
function cancelTypeLabel(row: OrderVO): string {
  if (row.cancelType === "USER") return "用户取消";
  if (row.cancelType === "SERVICE") return "客服取消";
  return "已取消";
}

/**
 * 取消注释：状态一律带 tip。
 * 有原因显示原因，没有原因说明来源；时间与时间列同源（cancelTime 缺失时回落到更新时间）。
 */
function cancelTip(row: OrderVO): string {
  const reason = (row.cancelReason ?? "").trim();
  const source =
    row.cancelType === "USER"
      ? "由用户发起取消"
      : row.cancelType === "SERVICE"
        ? "由客服发起取消"
        : "取消来源未记录";
  const time = fmtTime(row.cancelTime ?? row.updatedAt);
  return reason
    ? `原因：${reason}（${source}）`
    : `${source} · 取消时间 ${time}`;
}

function statusTag(status: string): TagType {
  return ORDER_STATE_TAG[status] ?? "info";
}

/** 状态次级文案：列表/详情共用，避免只看标签猜来源与时点 */
function statusSubText(row: OrderVO): string {
  if (row.status === "CANCELLED") {
    return `${cancelTypeLabel(row)} · ${fmtTime(row.cancelTime ?? row.updatedAt)}`;
  }
  if (isPartialRefund(row)) return "部分退款后";
  if (hasRefund(row)) return `退款完成 ${fmtTime(row.refundTime)}`;
  if (row.status === "PAID" || row.status === "COMPLETED") {
    return row.payTime ? `支付完成 ${fmtTime(row.payTime)}` : "";
  }
  if (isPendingCountdown(row)) return `到期 ${fmtTime(row.expireTime)}`;
  return "";
}

/** 行点击开详情：操作区按钮点击已在其自身处理器中阻断冒泡，这里只处理普通单元格 */
function onOrderRowClick(row: Record<string, unknown>, _column?: unknown, _cell?: unknown, event?: MouseEvent | PointerEvent): void {
  const target = event?.target as HTMLElement | null;
  if (target?.closest("button, a, .el-dropdown, .el-popover, input, textarea, select")) return;
  const order = row as unknown as OrderVO;
  if (order?.id != null) void openDetail(order);
}

/** 详情描述列数：窄屏单列，宽屏两列（随窗口变化，与其余抽屉共用同一 hook） */
const detailColumnCount = useDetailColumnCount();

// ---------- 详情与日志 ----------
const detailVisible = ref(false);
const detailRow = ref<OrderVO | null>(null);
const detailLogs = ref<OrderStateLogVO[]>([]);
const detailLoading = ref(false);
const detailItems = computed<OrderItemVO[]>(() => detailRow.value?.items ?? []);

async function refreshDetail(id: number): Promise<void> {
  const results = await Promise.allSettled([
    fetchOrderDetail(id),
    fetchOrderLogs(id),
  ]);
  const [fresh, logs] = results;
  if (fresh.status === "fulfilled") detailRow.value = fresh.value;
  if (logs.status === "fulfilled") {
    detailLogs.value = logs.value;
    selectedLogIndex.value = logs.value.length ? logs.value.length - 1 : null;
  }
  if (results.some((result) => result.status === "rejected"))
    ElMessage.warning("订单详情或状态日志加载失败，请关闭后重试");
}

async function openDetail(row: OrderVO): Promise<void> {
  detailRow.value = row;
  detailLogs.value = [];
  selectedLogIndex.value = null;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    await refreshDetail(row.id);
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "加载订单详情失败",
    );
  } finally {
    detailLoading.value = false;
  }
}

// ---------- 状态日志 → 2.5D 时序图 ----------
const FLOW_PER_ROW = 4;
const FLOW_COL_GAP = 280;
const FLOW_ROW_GAP = 110;
const FLOW_ERROR_STATES = new Set(["FAILED"]);
const FLOW_TERMINAL_STATES = new Set([
  "CANCELLED",
  "TIMEOUT",
  "REFUNDED",
  "CLOSED",
  "MANUALLY_CLOSED",
]);

/** 节点类型：颜色全部走 CSS 令牌（2.5D 内核会用 getComputedStyle 解析 var()） */
const ORDER_FLOW_TYPES: FlowNodeTypeDef[] = [
  {
    type: "order-start",
    label: "订单创建",
    color: "var(--brand-500)",
    path: "M9 6l10 6-10 6z",
  },
  {
    type: "order-state",
    label: "状态流转",
    color: "var(--brand-400)",
    path: "M12 4a8 8 0 100 16 8 8 0 000-16m0 5v4l3 2",
  },
  {
    type: "order-end",
    label: "终态",
    color: "var(--text-tertiary)",
    path: "M7 7h10v10H7z",
  },
  {
    type: "order-error",
    label: "异常",
    color: "var(--sev-p0-text)",
    path: "M12 3l9 16H3zM12 9v4m0 3v.5",
  },
];

const selectedLogIndex = ref<number | null>(null);
const selectedLog = computed<OrderStateLogVO | null>(() => {
  const index = selectedLogIndex.value;
  if (index === null) return null;
  return detailLogs.value[index] ?? null;
});

/** N 条日志 = N 个节点 / N-1 条边；蛇形分行，避免长链路单行溢出 */
const flowData = computed<FlowGraphData>(() => {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  detailLogs.value.forEach((log, index) => {
    const rowIndex = Math.floor(index / FLOW_PER_ROW);
    const colIndex = index % FLOW_PER_ROW;
    const colInRow =
      rowIndex % 2 === 0 ? colIndex : FLOW_PER_ROW - 1 - colIndex;
    const toState = String(log.toState ?? "");
    const type =
      index === 0
        ? "order-start"
        : FLOW_ERROR_STATES.has(toState)
          ? "order-error"
          : FLOW_TERMINAL_STATES.has(toState)
            ? "order-end"
            : "order-state";
    nodes.push({
      id: `order-log-${index}`,
      type,
      label: `${index + 1} ${stateLabel(log.toState)}`,
      x: 40 + colInRow * FLOW_COL_GAP,
      y: 40 + rowIndex * FLOW_ROW_GAP,
      data: {
        logIndex: index,
        presentation: { summary: eventLabel(log.event) },
      },
    });
    if (index > 0) {
      edges.push({
        id: `order-log-edge-${index}`,
        from: `order-log-${index - 1}`,
        to: `order-log-${index}`,
        kind: FLOW_ERROR_STATES.has(toState) ? "exception" : "normal",
      });
    }
  });
  return { nodes, edges };
});

/** 供浏览器验收经 ref 读取真实节点/边（与画布渲染同源） */
const flowGraphRef = ref<{ getData: () => FlowGraphData } | null>(null);

function onFlowNodeClick(node: FlowNode): void {
  const match = /^order-log-(\d+)$/.exec(String(node?.id ?? ""));
  if (!match) return;
  const index = Number(match[1]);
  if (detailLogs.value[index]) selectedLogIndex.value = index;
}

// ---------- 资金操作（仅抽屉内） ----------
type OrderFundAction =
  "pay-start" | "pay-success" | "pay-fail" | "complete" | "refund";

const ACTION_TITLES: Record<OrderFundAction, string> = {
  "pay-start": "发起支付",
  "pay-success": "标记支付成功",
  "pay-fail": "标记支付失败",
  complete: "完成订单",
  refund: "订单退款申请",
};

const opVisible = ref(false);
const opAction = ref<OrderFundAction>("pay-start");
const opRow = ref<OrderVO | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({
  operator: "admin",
  remark: "",
  paidAmount: "",
  thirdPartyOrderNo: "",
  refundAmount: "",
  refundReason: "",
});

function openOperate(action: OrderFundAction, row: OrderVO | null): void {
  if (!row) return;
  opAction.value = action;
  opRow.value = row;
  opForm.operator = currentOperatorName();
  opForm.remark = "";
  opForm.paidAmount =
    row.paidAmount != null
      ? String(row.paidAmount)
      : row.orderAmount != null
        ? String(row.orderAmount)
        : "";
  opForm.thirdPartyOrderNo = "";
  opForm.refundAmount =
    row.refundAmount && Number(row.refundAmount) > 0
      ? String(row.refundAmount)
      : row.paidAmount != null
        ? String(row.paidAmount)
        : "";
  opForm.refundReason = "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  if (opSubmitting.value) return;
  const row = opRow.value;
  if (!row) return;
  if (opAction.value === "refund" && !opForm.refundAmount) {
    ElMessage.warning("请填写退款金额");
    return;
  }
  opSubmitting.value = true;
  try {
    if (opAction.value === "refund") {
      await refundOrder(row.id, {
        refundAmount: opForm.refundAmount,
        refundReason: opForm.refundReason || undefined,
        operator: opForm.operator || undefined,
      });
    } else {
      await operateOrder(row.id, opAction.value, {
        operator: opForm.operator || undefined,
        remark: opForm.remark || undefined,
        paidAmount:
          opAction.value === "pay-success"
            ? opForm.paidAmount || undefined
            : undefined,
        thirdPartyOrderNo:
          opAction.value === "pay-success"
            ? opForm.thirdPartyOrderNo || undefined
            : undefined,
      });
    }
    opVisible.value = false;
    await load();
    if (detailVisible.value && detailRow.value?.id === row.id)
      await refreshDetail(row.id);
    ElMessage.success(`${ACTION_TITLES[opAction.value]}成功`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}

// ---------- 客服动作（列表菜单 + 抽屉状态操作，均需二次确认） ----------
/** 状态门禁严格按后端迁移表：CANCEL 仅 PENDING/PAYING，CLOSE 仅 PAID/COMPLETED/PARTIALLY_REFUNDED */
const CANCELABLE_STATUSES = new Set(["PENDING", "PAYING"]);
const CLOSABLE_STATUSES = new Set(["PAID", "COMPLETED", "PARTIALLY_REFUNDED"]);
const serviceBusy = ref(false);

function canServiceCancel(row: OrderVO | null): boolean {
  return Boolean(row) && CANCELABLE_STATUSES.has(String(row?.status ?? ""));
}

function canServiceClose(row: OrderVO | null): boolean {
  return Boolean(row) && CLOSABLE_STATUSES.has(String(row?.status ?? ""));
}

function hasServiceAction(row: OrderVO): boolean {
  return canServiceCancel(row) || canServiceClose(row);
}

// ---------- 待支付订单二维码 ----------
const qrVisible = ref(false);
const qrLoading = ref(false);
const qrError = ref("");
const qrResult = ref<QrCodeResultVO | null>(null);
const qrImageUrl = ref("");
const qrConfirming = ref(false);
const qrConfirmed = ref(false);

/** 仅待支付订单可生成二维码 */
function canShowQrCode(row: OrderVO): boolean {
  return CANCELABLE_STATUSES.has(String(row?.status ?? ""));
}

function revokeQrImage(): void {
  if (qrImageUrl.value) URL.revokeObjectURL(qrImageUrl.value);
  qrImageUrl.value = "";
}

async function openQrCode(row: OrderVO): Promise<void> {
  qrVisible.value = true;
  qrLoading.value = true;
  qrError.value = "";
  qrConfirmed.value = false;
  qrResult.value = null;
  revokeQrImage();
  try {
    const result = await generateQrCode(row.orderNo);
    qrResult.value = result;
    qrImageUrl.value = await fetchQrCodeImage(result.codeUrl);
  } catch (error) {
    qrError.value = error instanceof Error ? error.message : "二维码生成失败";
  } finally {
    qrLoading.value = false;
  }
}

function closeQrCode(): void {
  qrVisible.value = false;
  revokeQrImage();
}

/** 钱包扫码确认：真实扣余额并把订单置为支付成功 */
async function confirmQrWallet(): Promise<void> {
  if (qrConfirming.value) return;
  const result = qrResult.value;
  if (!result || result.channel !== "WALLET") return;
  const tokenIndex = result.codeUrl.indexOf("token=");
  if (tokenIndex < 0) {
    ElMessage.error("扫码链接缺少令牌，无法确认");
    return;
  }
  const token = result.codeUrl.slice(tokenIndex + "token=".length);
  qrConfirming.value = true;
  try {
    await confirmWalletQr(token);
    qrConfirmed.value = true;
    ElMessage.success("扫码支付确认成功");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "扫码确认失败");
  } finally {
    qrConfirming.value = false;
  }
}

async function serviceCancel(row: OrderVO): Promise<void> {
  if (serviceBusy.value) {
    ElMessage.warning("操作处理中，请稍候");
    return;
  }
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认以客服身份取消订单 ${row.orderNo}？当前状态：${stateLabel(row.status)}。此操作会标记为「客服取消」，不是用户主动取消。`,
    "客服取消订单",
    "确认取消",
    "返回",
    "warning",
  );
  if (!confirmed) return;
  serviceBusy.value = true;
  try {
    await cancelOrder(
      row.id,
      false,
      { operator: "admin", remark: "客服取消" },
      "SERVICE",
    );
    ElMessage.success("订单已标记为客服取消");
    await load();
    if (detailVisible.value && detailRow.value?.id === row.id)
      await refreshDetail(row.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "客服取消失败");
  } finally {
    serviceBusy.value = false;
  }
}

async function serviceClose(row: OrderVO): Promise<void> {
  if (serviceBusy.value) {
    ElMessage.warning("操作处理中，请稍候");
    return;
  }
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认关闭订单 ${row.orderNo}？当前状态：${stateLabel(row.status)}。关闭后将记为「人工关闭」，不可再发起支付。`,
    "客服关闭订单",
    "确认关闭",
    "返回",
    "warning",
  );
  if (!confirmed) return;
  serviceBusy.value = true;
  try {
    await closeOrder(row.id, {
      operator: "admin",
      reason: "客服关闭",
      manual: true,
    });
    ElMessage.success("订单已关闭（人工关闭）");
    await load();
    if (detailVisible.value && detailRow.value?.id === row.id)
      await refreshDetail(row.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "关闭订单失败");
  } finally {
    serviceBusy.value = false;
  }
}

function onCommand(command: string, row: OrderVO): void {
  if (command === "service-cancel") void serviceCancel(row);
  else if (command === "service-close") void serviceClose(row);
}
</script>

<template>
  <div class="pay-page pay-page--orders">
    <PaymentStatSummary
      menu="payment-orders"
      variant="band"
      title="订单统计"
      scope="当前查询 · 金额仅汇总本页订单"
      :loading="loading"
      :fallback-items="[
        { label: '匹配订单', value: total, unit: '笔' },
        {
          label: '本页订单金额',
          value: sumDecimalStrings(rows.map((row: OrderVO) => row.orderAmount)),
          unit: '元',
          tone: 'brand',
        },
        {
          label: '本页实付金额',
          value: sumDecimalStrings(rows.map((row: OrderVO) => row.paidAmount)),
          unit: '元',
        },
        {
          label: '本页待支付',
          value: rows.filter((row: OrderVO) => row.status === 'PENDING').length,
          unit: '笔',
        },
      ]"
    />
    <div class="pay-card pay-card--orders">
      <PayTableState
        :bootstrapped="bootstrapped"
        :error="loadError"
        @retry="load(1)"
      >
        <ReTable
          ref="orderTable"
          table-id="payment-orders"
          :loader="loadPage"
          :loading="loading"
          v-model:page="pageNo"
          v-model:page-size="pageSize"
          :page-sizes="[10, 20, 50]"
          :columns="orderColumns"
          row-key="orderNo"
          class="pay-table"
          :toolbar="true"
          :search-default-collapsed="false"
          v-model:search-model="searchModel"
          :search="SEARCH"
          :layout-table="{ fill: true }"
          :config="{ selection: { enable: false } }"
          @search="load(1)"
          @search-reset="onSearchReset"
          @load="onRowsLoaded"
          @row-click="onOrderRowClick"
        >
          <!-- 订单状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="statusFilter"
              :options="STATUS_OPTIONS"
              aria-label="订单状态快捷筛选"
              @change="onStatusChange"
            />
          </template>
          <template #toolbar>
            <div class="order-toolbar">
              <ReSegmented
                v-model="orderPreset"
                :options="orderPresetOptions"
                size="small"
                aria-label="订单列集"
              />
              <span class="order-toolbar__spacer" />
              <ReButton
                layout="square"
                icon="DataAnalysis"
                tip="查看订单趋势图"
                aria-label="查看订单趋势图"
                @click="
                  router.push({ path: '/stats', query: { tab: 'orders' } })
                "
              />
              <el-tooltip placement="top" content="导出为当前筛选全量，含金额与时间口径">
                <ReButton size="small" :loading="exporting" icon="Download" tip="导出为当前筛选全量，含金额与时间口径" aria-label="导出订单 CSV" @click="exportOrders"
                  >导出 CSV</ReButton
                >
              </el-tooltip>
            </div>
          </template>
          <template #col-orderNo="{ row }">
            <el-popover
              placement="right-start"
              :width="360"
              trigger="hover"
              :show-after="120"
              :hide-after="200"
              popper-class="pay-order-row-popover"
              :popper-options="ORDER_POPPER_OPTIONS"
            >
              <template #reference>
                <div class="pay-order-no pay-order-no--popover">
                  <span class="pay-no">{{ (row as unknown as OrderVO).orderNo }}</span>
                  <ReButton
                    layout="square"
                    icon="CopyDocument"
                    tip="复制订单号"
                    aria-label="复制订单号"
                    @click.stop="copyOrderNo((row as unknown as OrderVO).orderNo)"
                  />
                </div>
              </template>
              <div class="pay-order-popover">
                <div class="pay-order-popover__title">
                  订单预览
                  <ReButton
                    layout="square"
                    icon="CopyDocument"
                    tip="复制订单号"
                    aria-label="复制订单号"
                    @click.stop="copyOrderNo((row as unknown as OrderVO).orderNo)"
                  />
                </div>
                <ElDescriptions :column="1" size="small">
                  <ElDescriptionsItem label="订单号">{{ (row as unknown as OrderVO).orderNo }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="支付方">{{ displayName((row as unknown as OrderVO).userName, NAME_PLACEHOLDERS.user) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="商户">{{ displayName((row as unknown as OrderVO).merchantName, NAME_PLACEHOLDERS.merchant) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="渠道">
                    <span class="pay-order-channel">
                      <span>{{ channelDisplay(row as unknown as OrderVO) }}</span>
                      <ReTag
                        v-if="(row as unknown as OrderVO).channelImplemented === false"
                        size="small"
                        type="info"
                        >暂未实现</ReTag
                      >
                    </span>
                  </ElDescriptionsItem>
                  <ElDescriptionsItem label="币种">{{ currencyLabel(currencyOf(row as unknown as OrderVO)) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="订单金额">{{ moneySymbol(row as unknown as OrderVO) + fmtAmount((row as unknown as OrderVO).orderAmount) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="已付 / 退款">
                    {{ moneySymbol(row as unknown as OrderVO) + fmtAmount((row as unknown as OrderVO).paidAmount) }} /
                    {{ moneySymbol(row as unknown as OrderVO) + fmtAmount((row as unknown as OrderVO).refundAmount) }}
                  </ElDescriptionsItem>
                  <ElDescriptionsItem v-if="hasRefund(row as unknown as OrderVO)" label="实收">
                    {{ moneySymbol(row as unknown as OrderVO) + fmtAmount(netIncome(row as unknown as OrderVO)) }}
                    <ReTag v-if="isPartialRefund(row as unknown as OrderVO)" type="warning" size="small">部分退款</ReTag>
                  </ElDescriptionsItem>
                  <ElDescriptionsItem label="数量 / 金额">
                    {{ orderQuantity(row as unknown as OrderVO) }} {{ orderUnit(row as unknown as OrderVO) }} · {{ moneySymbol(row as unknown as OrderVO) }}{{ fmtAmount(orderUnitPrice(row as unknown as OrderVO)) }} × {{ orderQuantity(row as unknown as OrderVO) }}
                  </ElDescriptionsItem>
                  <ElDescriptionsItem label="优惠金额">{{ fmtAmount((row as unknown as OrderVO).discountAmount) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="状态">
                    <ReTag :type="statusTag((row as unknown as OrderVO).status)" size="small">
                      {{ displayStatusText((row as unknown as OrderVO).statusDesc, (row as unknown as OrderVO).status, ORDER_STATES) }}
                    </ReTag>
                    <span v-if="statusSubText(row as unknown as OrderVO)" class="pay-status-sub">{{ statusSubText(row as unknown as OrderVO) }}</span>
                  </ElDescriptionsItem>
                  <ElDescriptionsItem label="支付开始">{{ fmtTime((row as unknown as OrderVO).payTime) }}</ElDescriptionsItem>
                  <ElDescriptionsItem label="完成">{{ fmtTime((row as unknown as OrderVO).completeTime) }}</ElDescriptionsItem>
                  <ElDescriptionsItem v-if="hasRefund(row as unknown as OrderVO)" label="退款">{{ fmtTime((row as unknown as OrderVO).refundTime) }}</ElDescriptionsItem>
                </ElDescriptions>
              </div>
            </el-popover>
          </template>
          <template #col-user="{ row }">{{
            displayName((row as unknown as OrderVO).userName, NAME_PLACEHOLDERS.user)
          }}</template>
          <template #col-merchant="{ row }">{{
            displayName((row as unknown as OrderVO).merchantName, NAME_PLACEHOLDERS.merchant)
          }}</template>
          <template #col-channel="{ row }">
            <ReTag
              v-if="(row as unknown as OrderVO).channelType"
              :type="CHANNEL_TYPE_TAG[(row as unknown as OrderVO).channelType ?? ''] ?? 'info'"
              size="small"
            >
              {{ enumLabel(CHANNEL_TYPES, (row as unknown as OrderVO).channelType) }}
            </ReTag>
            <span v-else class="pay-placeholder">{{ NAME_PLACEHOLDERS.channel }}</span>
          </template>
          <template #col-quantityAmount="{ row }">
            <div class="pay-amount-cell">
              <div class="pay-amount-cell__main">
                <span
                  v-if="orderQuantity(row as unknown as OrderVO) !== '-'"
                  class="pay-amount-cell__qty"
                >
                  <i class="pay-amount__sym">{{ moneySymbol(row as unknown as OrderVO) }}</i>{{ fmtAmount(orderUnitPrice(row as unknown as OrderVO)) }} × {{ orderQuantity(row as unknown as OrderVO) }} {{ orderUnit(row as unknown as OrderVO) }}
                </span>
                <span class="pay-amount-cell__cur">{{
                  currencyOf(row as unknown as OrderVO)
                }}</span>
                <span class="pay-amount">
                  <i class="pay-amount__sym">{{ moneySymbol(row as unknown as OrderVO) }}</i>{{
                    fmtAmount((row as unknown as OrderVO).orderAmount)
                  }}
                </span>
              </div>
              <div class="pay-amount-cell__sub">
                <span
                  >已付 {{ moneySymbol(row as unknown as OrderVO)
                  }}{{ fmtAmount((row as unknown as OrderVO).paidAmount) }}</span
                >
                <span v-if="hasRefund(row as unknown as OrderVO)" class="pay-amount-cell__refund">
                  退款 {{ moneySymbol(row as unknown as OrderVO) }}{{ fmtAmount((row as unknown as OrderVO).refundAmount) }}
                  <ReTag
                    v-if="isPartialRefund(row as unknown as OrderVO)"
                    type="warning"
                    size="small"
                    >部分退款</ReTag
                  >
                </span>
              </div>
              <div v-if="hasRefund(row as unknown as OrderVO)" class="pay-amount-cell__net">
                实收 {{ moneySymbol(row as unknown as OrderVO) }}{{ fmtAmount(netIncome(row as unknown as OrderVO)) }}
                <span
                  v-if="isPartialRefund(row as unknown as OrderVO)"
                  class="pay-amount-cell__net-tag"
                  >部分退款后</span
                >
                <span v-else-if="netIncome(row as unknown as OrderVO) === 0" class="pay-amount-cell__net-tag"
                  >全额退款后实收 0</span
                >
              </div>
            </div>
          </template>
          <template #col-status="{ row }">
            <div class="pay-status-cell">
              <template v-if="(row as unknown as OrderVO).status === 'CANCELLED'">
                <el-tooltip placement="top" :content="cancelTip(row as unknown as OrderVO)">
                  <ReTag type="warning" size="small">{{
                    cancelTypeLabel(row as unknown as OrderVO)
                  }}</ReTag>
                </el-tooltip>
              </template>
              <ReTag v-else :type="statusTag((row as unknown as OrderVO).status)" size="small">
                {{ displayStatusText((row as unknown as OrderVO).statusDesc, (row as unknown as OrderVO).status, ORDER_STATES) }}
              </ReTag>
              <span v-if="statusSubText(row as unknown as OrderVO)" class="pay-status-sub">{{ statusSubText(row as unknown as OrderVO) }}</span>
            </div>
          </template>
          <template #col-payTime="{ row }">
            <div v-if="(row as unknown as OrderVO).status === 'CANCELLED'" class="pay-time-lines">
              <span>
                <span class="pay-time-lines__label">取消</span>
                {{ fmtTime((row as unknown as OrderVO).cancelTime ?? (row as unknown as OrderVO).updatedAt) }}
              </span>
            </div>
            <div v-else-if="isPendingCountdown(row as unknown as OrderVO)" class="pay-time-lines">
              <div
                class="pay-countdown"
                :class="{ 'is-urgent': countdownUrgent(row as unknown as OrderVO) }"
              >
                <svg
                  class="pay-countdown__ring"
                  viewBox="0 0 36 36"
                  aria-hidden="true"
                >
                  <circle
                    class="pay-countdown__track"
                    cx="18"
                    cy="18"
                    r="15.5"
                  />
                  <circle
                    class="pay-countdown__bar"
                    cx="18"
                    cy="18"
                    r="15.5"
                    :stroke-dasharray="97.39"
                    :stroke-dashoffset="97.39 * (1 - countdownRatio(row as unknown as OrderVO))"
                  />
                </svg>
                <span class="pay-countdown__text">{{
                  countdownText(row as unknown as OrderVO)
                }}</span>
              </div>
              <span class="pay-time-lines__sub"
                >到期 {{ fmtTime((row as unknown as OrderVO).expireTime) }}</span
              >
            </div>
            <div v-else class="pay-time-lines">
              <span>
                <span class="pay-time-lines__label">支付开始</span>
                {{ fmtTime((row as unknown as OrderVO).payStartTime ?? (row as unknown as OrderVO).createdAt) }}
              </span>
              <span v-if="(row as unknown as OrderVO).payTime">
                <span class="pay-time-lines__label">支付完成</span>
                {{ fmtTime((row as unknown as OrderVO).payTime) }}
              </span>
              <span v-if="hasRefund(row as unknown as OrderVO)">
                <span class="pay-time-lines__label">退款完成</span>
                {{ fmtTime((row as unknown as OrderVO).refundTime) }}
              </span>
            </div>
          </template>
          <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as OrderVO).createdAt) }}</template>
          <template #col-actions="{ row }">
            <ReButton
              layout="square"
              icon="View"
              tip="详情"
              aria-label="详情"
              @click.stop="openDetail(row as unknown as OrderVO)"
            />
            <ReButton
              v-if="canShowQrCode(row as unknown as OrderVO)"
              layout="square"
              icon="Grid"
              tip="生成二维码"
              aria-label="生成二维码"
              @click.stop="openQrCode(row as unknown as OrderVO)"
            />
            <ReDropdown
              v-if="hasServiceAction(row as unknown as OrderVO)"
              trigger="click"
              @command="(cmd: string) => onCommand(cmd, row as unknown as OrderVO)"
            >
              <ReButton
                layout="square"
                icon="Service"
                tip="客服操作"
                aria-label="客服操作"
              />
              <template #dropdown>
                <ReDropdownMenu>
                  <ReDropdownItem
                    v-if="canServiceCancel(row as unknown as OrderVO)"
                    command="service-cancel"
                    >客服取消订单</ReDropdownItem
                  >
                  <ReDropdownItem
                    v-if="canServiceClose(row as unknown as OrderVO)"
                    command="service-close"
                    >关闭订单（人工关闭）</ReDropdownItem
                  >
                </ReDropdownMenu>
              </template>
            </ReDropdown>
          </template>
          <template #empty>
            <div class="pay-empty">暂无订单数据</div>
          </template>
        </ReTable>
      </PayTableState>
    </div>

    <!-- 订单详情 + 商品明细 + 状态日志 -->
    <ReDrawer
      v-model="detailVisible"
      title="订单详情"
      size="900px"
      class="pay-drawer"
      destroy-on-close
      close-only
      footer-hidden
    >
      <div v-loading="detailLoading" class="pay-detail">
        <ElDescriptions
          v-if="detailRow"
          :column="detailColumnCount"
          border
          size="small"
          class="pay-desc pay-desc--bordered"
        >
          <ElDescriptionsItem label="订单号">{{
            detailRow.orderNo
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="商户订单号">{{
            detailRow.businessOrderNo ?? "-"
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="商户">{{
            displayName(detailRow.merchantName, NAME_PLACEHOLDERS.merchant)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="支付方">{{
            displayName(detailRow.userName, NAME_PLACEHOLDERS.user)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="渠道">
            <span class="pay-order-channel">
              <span>{{
                displayName(detailRow.channelName, NAME_PLACEHOLDERS.channel)
              }}</span>
              <ReTag
                v-if="detailRow.channelImplemented === false"
                size="small"
                type="info"
                >暂未实现</ReTag
              >
            </span>
          </ElDescriptionsItem>
          <ElDescriptionsItem label="渠道类型">{{
            enumLabel(CHANNEL_TYPES, detailRow.channelType)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="订单金额">{{
            fmtAmount(detailRow.orderAmount)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="已付金额">{{
            fmtAmount(detailRow.paidAmount)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="退款金额">{{
            fmtAmount(detailRow.refundAmount)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="优惠金额">{{
            fmtAmount(detailRow.discountAmount)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="币种">{{
            detailRow.currency ?? "-"
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="状态">
            <ReTag :type="statusTag(detailRow.status)" size="small">
              {{ displayStatusText(detailRow.statusDesc, detailRow.status, ORDER_STATES) }}
            </ReTag>
            <span v-if="statusSubText(detailRow)" class="pay-status-sub">{{ statusSubText(detailRow) }}</span>
          </ElDescriptionsItem>
          <ElDescriptionsItem label="商品摘要" :span="2">{{
            detailRow.subject ?? "-"
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="第三方单号">{{
            detailRow.thirdPartyOrderNo ?? "-"
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="创建时间">{{
            fmtTime(detailRow.createdAt)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="回调地址" :span="2">
            <PayLinkTip :value="detailRow.notifyUrl" label="回调地址" />
          </ElDescriptionsItem>
          <ElDescriptionsItem label="返回地址" :span="2">
            <PayLinkTip :value="detailRow.returnUrl" label="返回地址" />
          </ElDescriptionsItem>
          <ElDescriptionsItem label="过期时间">{{
            fmtTime(detailRow.expireTime)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="支付开始">{{
            fmtTime(detailRow.payStartTime ?? detailRow.createdAt)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="支付完成">
            {{ fmtTime(detailRow.payTime) }}
            <em v-if="payDuration(detailRow)" class="pay-duration-hint">
              耗时 {{ payDuration(detailRow) }}
            </em>
          </ElDescriptionsItem>
          <ElDescriptionsItem label="完成时间">{{
            fmtTime(detailRow.completeTime)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="退款开始">{{
            fmtTime(detailRow.refundStartTime ?? detailRow.refundTime)
          }}</ElDescriptionsItem>
          <ElDescriptionsItem label="退款完成">
            {{ fmtTime(detailRow.refundTime) }}
            <em v-if="refundDuration(detailRow)" class="pay-duration-hint">
              耗时 {{ refundDuration(detailRow) }}
            </em>
          </ElDescriptionsItem>
          <ElDescriptionsItem
            v-if="detailRow.status === 'CANCELLED'"
            label="取消时间"
          >
            {{ fmtTime(detailRow.cancelTime ?? detailRow.updatedAt) }}
            <em class="pay-duration-hint">{{ cancelTypeLabel(detailRow) }}</em>
          </ElDescriptionsItem>
          <ElDescriptionsItem
            v-if="detailRow.status === 'CANCELLED'"
            label="取消原因"
            :span="2"
          >
            {{ detailRow.cancelReason || "无取消原因记录" }}
          </ElDescriptionsItem>
          <ElDescriptionsItem label="备注" :span="2">{{
            detailRow.remark ?? "-"
          }}</ElDescriptionsItem>
        </ElDescriptions>

        <div v-if="detailRow?.channelPayload" class="pay-channel-payload">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">渠道报文</span>
          </div>
          <p class="pay-form-tip">
            最近一笔流水的请求/响应原文（密钥已在服务端脱敏）；渠道交易号
            {{ detailRow.channelPayload.thirdPartyOrderNo || detailRow.thirdPartyOrderNo || "-" }}
            <template v-if="detailRow.channelPayload.latestTransactionNo">
              · 流水 {{ detailRow.channelPayload.latestTransactionNo }}
              <template v-if="detailRow.channelPayload.latestTransactionType">
                （{{ detailRow.channelPayload.latestTransactionType }}）
              </template>
            </template>
          </p>
          <el-collapse>
            <el-collapse-item title="请求报文" name="channel-request">
              <pre class="pay-channel-payload__pre">{{
                detailRow.channelPayload.latestRequestPayload || "无请求报文记录"
              }}</pre>
            </el-collapse-item>
            <el-collapse-item title="响应报文" name="channel-response">
              <pre class="pay-channel-payload__pre">{{
                detailRow.channelPayload.latestResponsePayload || "无响应报文记录"
              }}</pre>
            </el-collapse-item>
          </el-collapse>
        </div>

        <div class="pay-toolbar">
          <span class="pay-toolbar-title">商品明细</span>
        </div>
        <el-table
          v-if="detailItems.length"
          :data="detailItems"
          size="small"
          border
          class="pay-product-items"
        >
          <el-table-column label="商品" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">{{
              displayName(row.productName, NAME_PLACEHOLDERS.product)
            }}</template>
          </el-table-column>
          <el-table-column label="单价" width="100" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.unitPrice)
            }}</template>
          </el-table-column>
          <el-table-column label="数量" width="70" align="right">
            <template #default="{ row }">{{ row.quantity ?? "-" }}</template>
          </el-table-column>
          <el-table-column label="行金额" width="110" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.lineAmount)
            }}</template>
          </el-table-column>
          <el-table-column label="商品折扣" width="110" align="right">
            <template #default="{ row }">{{
              fmtAmount(row.discountAmount)
            }}</template>
          </el-table-column>
          <el-table-column label="来源" width="80">
            <template #default="{ row }">
              <ReTag
                :type="row.source === 'THIRD_PARTY' ? 'info' : 'success'"
                size="small"
              >
                {{ enumLabel(ORDER_ITEM_SOURCES, row.source) }}
              </ReTag>
            </template>
          </el-table-column>
        </el-table>
        <div v-else class="pay-empty">无商品明细</div>

        <div class="pay-toolbar">
          <span class="pay-toolbar-title">状态操作</span>
          <div class="pay-toolbar-actions">
            <ReButton
              size="small"
              :disabled="!detailRow || detailRow.channelImplemented === false"
              :tip="
                detailRow && detailRow.channelImplemented === false
                  ? '该支付方式当前版本暂未实现，不能发起支付'
                  : '向渠道发起真实支付'
              "
              @click="openOperate('pay-start', detailRow)"
              >发起支付</ReButton
            >
            <ReButton
              size="small"
              :disabled="!detailRow"
              @click="openOperate('pay-success', detailRow)"
              >标记支付成功</ReButton
            >
            <ReButton
              size="small"
              :disabled="!detailRow"
              @click="openOperate('pay-fail', detailRow)"
              >标记支付失败</ReButton
            >
            <ReButton
              size="small"
              :disabled="!detailRow"
              @click="openOperate('complete', detailRow)"
              >完成订单</ReButton
            >
            <ReButton
              size="small"
              :disabled="!detailRow"
              @click="openOperate('refund', detailRow)"
              >退款申请</ReButton
            >
            <ReButton
              v-if="canServiceCancel(detailRow)"
              size="small"
              type="danger"
              @click="detailRow && serviceCancel(detailRow)"
              >客服取消订单</ReButton
            >
            <ReButton
              v-if="canServiceClose(detailRow)"
              size="small"
              @click="detailRow && serviceClose(detailRow)"
              >关闭订单（人工关闭）</ReButton
            >
          </div>
        </div>

        <div class="pay-toolbar">
          <span class="pay-toolbar-title">状态日志</span>
          <span class="pay-toolbar-tip"
            >2.5D 时序图 · 点击节点查看该条日志</span
          >
        </div>
        <div v-loading="detailLoading">
          <template v-if="detailLogs.length">
            <div class="pay-flow">
              <ReFlowGraph
                ref="flowGraphRef"
                :data="flowData"
                :node-types="ORDER_FLOW_TYPES"
                engine="25d"
                :editable="false"
                :show-toolbar="true"
                toolbar-visibility="hover"
                toolbar-position="bottom"
                :menu-items="[]"
                :node-draggable="false"
                responsive
                height="100%"
                @node-click="onFlowNodeClick"
              />
            </div>
            <div v-if="selectedLog" class="pay-flow-log">
              <ElDescriptions :column="detailColumnCount" size="small" border class="pay-desc pay-desc--bordered">
                <ElDescriptionsItem label="时间">{{
                  fmtTime(selectedLog.createdAt)
                }}</ElDescriptionsItem>
                <ElDescriptionsItem label="事件">{{
                  eventLabel(selectedLog.event)
                }}</ElDescriptionsItem>
                <ElDescriptionsItem label="状态流转">
                  {{ stateLabel(selectedLog.fromState) }} →
                  {{ stateLabel(selectedLog.toState) }}
                </ElDescriptionsItem>
                <ElDescriptionsItem label="操作人">{{
                  selectedLog.operator || "-"
                }}</ElDescriptionsItem>
                <ElDescriptionsItem label="备注" :span="2">{{
                  selectedLog.remark || "-"
                }}</ElDescriptionsItem>
              </ElDescriptions>
            </div>
            <div v-else class="pay-form-tip">
              点击状态图节点查看该条日志详情
            </div>
          </template>
          <div v-else-if="!detailLoading" class="pay-empty">暂无状态日志</div>
        </div>
      </div>
    </ReDrawer>

    <!-- 待支付订单二维码：支付宝/微信为原生 code_url，钱包为一次性令牌确认链接 -->
    <ReDialog
      v-model="qrVisible"
      title="扫码支付"
      width="440px"
      destroy-on-close
      @closed="closeQrCode"
    >
      <div v-if="qrLoading" class="qr-state">二维码生成中…</div>
      <div v-else-if="qrError" class="qr-state qr-state--error">{{ qrError }}</div>
      <template v-else-if="qrResult">
        <div class="qr-box">
          <img v-if="qrImageUrl" :src="qrImageUrl" alt="支付二维码" class="qr-img" />
          <div v-else class="qr-state">二维码渲染失败</div>
        </div>
        <div class="qr-meta">
          <div>订单号：<span class="qr-mono">{{ qrResult.orderNo }}</span></div>
          <div>支付方式：<span class="qr-mono">{{ qrResult.channel }}</span></div>
        </div>
        <div v-if="qrResult.channel === 'WALLET'" class="qr-wallet">
          <p class="qr-tip">用任意扫码工具扫描后，将打开确认链接完成钱包余额扣款。</p>
          <div v-if="qrConfirmed" class="qr-done">已确认支付成功</div>
          <div class="qr-actions">
            <ReButton
              type="primary"
              :loading="qrConfirming"
              :disabled="qrConfirmed"
              @click="confirmQrWallet"
              >{{ qrConfirmed ? "已确认" : "模拟扫码确认" }}</ReButton
            >
          </div>
        </div>
      </template>
    </ReDialog>

    <!-- 状态操作对话框（资金操作仅保留在抽屉内） -->
    <ReDialog
      v-model="opVisible"
      :title="`${ACTION_TITLES[opAction]}${opRow ? '：' + opRow.orderNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px" :disabled="opSubmitting">
        <ReFormItem label="操作人">
          <el-input
            v-model="opForm.operator"
            placeholder="操作人"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'pay-success'" label="实付金额">
          <el-input
            v-model="opForm.paidAmount"
            placeholder="实付金额（元）"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'pay-success'" label="第三方单号">
          <el-input
            v-model="opForm.thirdPartyOrderNo"
            placeholder="第三方支付单号"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'refund'" label="退款金额">
          <el-input
            v-model="opForm.refundAmount"
            placeholder="退款金额（元）"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'refund'" label="退款原因">
          <el-input
            v-model="opForm.refundReason"
            placeholder="退款原因"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction !== 'refund'" label="备注">
          <el-input
            v-model="opForm.remark"
            placeholder="备注"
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
  </div>
</template>

<style scoped>
.qr-state {
  padding: 24px 0;
  text-align: center;
  color: var(--text-muted);
}
.qr-state--error {
  color: var(--status-danger, var(--text-primary));
}
.qr-box {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 200px;
}
.qr-img {
  width: 240px;
  height: 240px;
  image-rendering: pixelated;
}
.qr-meta {
  margin-top: 12px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
}
.qr-mono {
  font-family: var(--font-mono, monospace);
  color: var(--text-primary);
}
.qr-wallet {
  margin-top: 16px;
}
.qr-tip {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.5;
}
.qr-done {
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--status-success, var(--text-primary));
}
.qr-actions {
  display: flex;
  justify-content: flex-end;
}
.pay-channel-payload {
  margin-top: 16px;
}
.pay-channel-payload__pre {
  margin: 0;
  padding: 12px;
  max-height: 320px;
  overflow: auto;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md, 8px);
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
