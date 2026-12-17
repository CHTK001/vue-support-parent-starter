<!-- 商品管理：台账 / 双栏图表切换，图表全部基于真实订单与商品数据。 -->
<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import ReButton from "@repo/ui/re-button";
import ReTable, {
  type RePageResult,
  type ReTableColumn,
  type ReTableLoadParams,
  type ReTableSearchConfig,
  type ReTableSearchFilter,
} from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ChartGrid from "../components/ChartGrid.vue";
import PayTableState from "../components/PayTableState.vue";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import { loadMerchantSelectOptions } from "../components/payOptions";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import { useSearchUrlSync } from "./useSearchUrlSync";
import {
  aggregateByDay, barLineOption, barOption, forecast, forecastOption, groupByName, lineOption, pieOption, radarOption, round2, stripTitle, topNWithOther,
} from "./chartOptions";
import {
  PRODUCT_STATUSES, auditProduct, createProduct, deleteMyProduct, deleteProduct,
  fetchMyProductPage, fetchOrderPage, fetchProductPage, fetchProductStats, fetchUserOptions,
  submitMyProduct, updateMyProduct, updateProduct, uploadProductImage,
  type OrderVO, type ProductDTO, type ProductDiscountRuleDTO, type ProductStatsVO, type ProductVO, type UserOption,
} from "../api/paymentApi";
import {
  NAME_PLACEHOLDERS, PRODUCT_STATUS_TAG, displayName, enumLabel, fmtDiscountRate, fmtTime, statusText, sumDecimalStrings, type TagType,
} from "./payCommon";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";

const router = useRouter();
const ReThree = defineAsyncComponent(() => import("@repo/ui/re-three"));
const viewerVisible = ref(false);
const viewerImages = ref<string[]>([]);
const MODE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "全部商品", value: "all" }, { label: "我的提交", value: "mine" },
];
const AUDIT_OPTIONS = [
  { label: "全部", value: "" }, { label: "待审核", value: "PENDING" },
  { label: "已通过", value: "APPROVED" }, { label: "已驳回", value: "REJECTED" },
];
const AUDIT_TAG: Record<string, TagType> = { PENDING: "warning", APPROVED: "success", REJECTED: "danger" };
const STOCK_TAG: Record<string, TagType> = { OUT: "danger", LOW: "warning", NORMAL: "success" };
const VIEW_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "表格", value: "table" }, { label: "图表", value: "chart" }, { label: "预览", value: "preview" },
];

const mode = ref<"all" | "mine">("all");
const viewMode = ref<"table" | "chart" | "preview">("table");
/** 图表/预览态表格只保留关键列，避免半屏宽度下被横向滚动吞掉 */
const compactTable = computed(() => viewMode.value !== "table");

/** 商品主表列定义：图表态 compact 时只保留关键列，表格态保留全部列 */
const productColumns = computed<ReTableColumn[]>(() => {
  const compact = compactTable.value;
  return [
    { prop: "name", label: "商品", slot: "product", minWidth: compact ? 180 : 220 },
    { prop: "price", label: "售价", slot: "price", width: compact ? 90 : 130, align: "right" },
    ...(compact ? [] : [{ prop: "discountRate", label: "折扣", slot: "discount", width: 110 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "unit", label: "单位", slot: "unit", width: 70 } as ReTableColumn]),
    { prop: "saleCount", label: "销量", width: compact ? 70 : 90, align: "right" },
    ...(compact ? [] : [{ prop: "saleAmount", label: "销售额", slot: "saleAmount", width: 110, align: "right" } as ReTableColumn]),
    { prop: "stockQuantity", label: "库存", slot: "stock", width: compact ? 80 : 100, align: "right" },
    ...(compact ? [] : [{ prop: "stockStatus", label: "库存状态", slot: "stockStatus", width: 100 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "merchantNames", label: "商户", slot: "merchantNames", minWidth: 130 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "creatorName", label: "添加人", slot: "creatorName", width: 100 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "ownerName", label: "负责人", slot: "ownerName", width: 100 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "createdAt", label: "添加时间", slot: "createdAt", width: 155 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "auditStatus", label: "审核", slot: "auditStatus", width: 100 } as ReTableColumn]),
    ...(compact ? [] : [{ prop: "status", label: "状态", slot: "status", width: 100 } as ReTableColumn]),
    { prop: "actions", label: "操作", slot: "actions", width: compact ? 100 : 220, fixed: "right" },
  ];
});
const rows = ref<ProductVO[]>([]);
/** 商品名列悬停浮层：触发点固定在第一列，避免整行虚拟锚点把浮层推出视口 */
const PRODUCT_POPPER_OPTIONS = {
  modifiers: [{ name: "flip", options: { fallbackPlacements: ["left-start", "top"] } }],
};
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const table = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);
const selectedRow = ref<ProductVO | null>(null);
const stats = ref<ProductStatsVO | null>(null);
const statsError = ref("");
const orderRows = ref<OrderVO[]>([]);
const merchantOptions = ref<Array<{ id: number; merchantName: string | null }>>([]);
const ownerOptions = ref<UserOption[]>([]);
const searchModel = ref<Record<string, unknown>>({ keyword: "", merchantId: "", status: "", auditStatus: "" });
/** 导出当前筛选下的全部商品（模式与列表同源：我的商品 / 管理端） */
const exportingProducts = ref(false);
async function exportProducts(): Promise<void> {
  if (exportingProducts.value) return;
  exportingProducts.value = true;
  try {
    const model = searchModel.value;
    const keyword = String(model.keyword ?? "").trim() || undefined;
    const status = String(model.status ?? "") || undefined;
    const auditStatus = String(model.auditStatus ?? "") || undefined;
    const merchantId = model.merchantId ? Number(model.merchantId) : undefined;
    const loader = (page: number, size: number) =>
      mode.value === "mine"
        ? fetchMyProductPage({ page, size, keyword, status, auditStatus })
        : fetchProductPage({ page, size, keyword, status, auditStatus, merchantId });
    const { rows: all, truncated } = await collectAll<ProductVO>(loader);
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的商品");
      return;
    }
    downloadCsv(
      `商品-${stampSuffix()}`,
      [
        { title: "商品编码", value: (r) => r.productNo },
        { title: "商品名称", value: (r) => r.name },
        { title: "单价", value: (r) => r.unitPrice },
        { title: "折扣", value: (r) => fmtDiscountRate(r.discountRate) },
        { title: "状态", value: (r) => statusText(r.statusDesc, r.status, PRODUCT_STATUSES) },
        { title: "审核", value: (r) => r.auditStatus ?? "APPROVED" },
        { title: "单位", value: (r) => r.unit ?? "件" },
        { title: "库存", value: (r) => r.stockQuantity ?? "" },
        { title: "销量", value: (r) => r.saleCount ?? "" },
        { title: "销售额", value: (r) => r.saleAmount ?? "" },
        { title: "创建时间", value: (r) => r.createdAt },
      ],
      all,
    );
    if (truncated) ElMessage.warning("数据量超过 5000 条，导出已截断");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出商品失败");
  } finally {
    exportingProducts.value = false;
  }
}
// 筛选条件与 URL 同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(searchModel);

/** 上架状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...PRODUCT_STATUSES.map((i) => ({ label: i.label, value: i.value })),
];
const statusFilter = ref<string | number>("");

function onStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statusFilter.value = next;
  searchModel.value.status = next;
  void reload(1);
}

function onSearchReset(): void {
  statusFilter.value = "";
  auditStatusFilter.value = "";
  searchModel.value.status = "";
  searchModel.value.auditStatus = "";
  void reload(1);
}

/** 审核状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const AUDIT_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...AUDIT_OPTIONS.filter((i) => i.value !== "").map((i) => ({ label: i.label, value: i.value })),
];
const auditStatusFilter = ref<string | number>("");

function onAuditStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  auditStatusFilter.value = next;
  searchModel.value.auditStatus = next;
  void reload(1);
}

const SEARCH = computed<ReTableSearchConfig>(() => {
  const filters: ReTableSearchFilter[] = [
    { key: "keyword", label: "关键词", type: "input", placeholder: "商品名称或编码" },
  ];
  if (mode.value === "all") {
    filters.push({ key: "merchantId", label: "商户", type: "select", loader: loadMerchantSelectOptions, placeholder: "按商户名称筛选" });
  }
  return { title: "筛选", filters };
});

function mediaUrl(url: string | null | undefined): string {
  const value = String(url ?? "").trim();
  return value.startsWith("/") && !value.startsWith("/api/") ? `/api${value}` : value;
}
function fmtAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
}
function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function discountPercent(row: ProductVO): number {
  const rate = num(row.discountRate);
  return rate > 0 && rate <= 1 ? Math.round(rate * 100) : 100;
}
function activePercent(row: ProductVO): number | null {
  const rate = num(row.activeDiscountRate);
  if (rate <= 0 || rate >= 1) return null;
  return Math.round(rate * 100);
}
function discountedPrice(row: ProductVO): string {
  return (num(row.unitPrice) * (activePercent(row) ?? discountPercent(row)) / 100).toFixed(2);
}
function auditTag(status: string | null | undefined): TagType { return AUDIT_TAG[String(status ?? "")] ?? "info"; }
function auditLabel(status: string | null | undefined): string {
  return AUDIT_OPTIONS.find((i) => i.value === status)?.label ?? "未审核";
}
function stockTag(status: string | null | undefined): TagType { return STOCK_TAG[String(status ?? "")] ?? "info"; }
function stockLabel(status: string | null | undefined): string {
  return status === "OUT" ? "缺货" : status === "LOW" ? "低库存" : status === "NORMAL" ? "充足" : "-";
}
const pagePriceTotal = computed(() => sumDecimalStrings(rows.value.map((r) => r.unitPrice)) ?? "0.00");
const averageDiscountText = computed(() => {
  const rate = num(stats.value?.averageDiscount);
  return rate > 0 && rate <= 1 ? `${Math.round(rate * 100)}%` : "—";
});

async function loadStats(): Promise<void> {
  if (mode.value !== "all") { stats.value = null; return; }
  statsError.value = "";
  try { stats.value = await fetchProductStats(); } catch (error) {
    stats.value = null;
    statsError.value = error instanceof Error ? error.message : "统计接口不可用";
  }
}

async function loadOrders(): Promise<void> {
  try {
    const result = await fetchOrderPage({ page: 1, size: 200 });
    orderRows.value = result.data ?? [];
  } catch { orderRows.value = []; }
}

async function load({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<ProductVO>> {
  loading.value = true;
  loadError.value = "";
  try {
    const model = searchModel.value;
    const keyword = String(model.keyword ?? "").trim() || undefined;
    const status = String(model.status ?? "") || undefined;
    const auditStatus = String(model.auditStatus ?? "") || undefined;
    const result = mode.value === "mine"
      ? await fetchMyProductPage({ page, size: size || pageSize.value, keyword, status, auditStatus })
      : await fetchProductPage({
          page, size: size || pageSize.value, keyword, status, auditStatus,
          merchantId: model.merchantId ? Number(model.merchantId) : undefined,
        });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    // 选中的商品不在当前页/筛选结果里就清空选择，回到本页汇总图表；不再默认选中第一行
    if (selectedRow.value && !rows.value.some((r) => r.id === selectedRow.value?.id)) selectedRow.value = null;
    return { data: rows.value, total: total.value };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载商品失败";
    rows.value = []; total.value = 0;
    return { data: [], total: 0 };
  } finally { bootstrapped.value = true; loading.value = false; }
}

async function reload(page = pageNo.value): Promise<void> { await table.value?.goto(page, pageSize.value); }
function onModeChange(value: string | number | boolean): void {
  const next = String(value) === "mine" ? "mine" : "all";
  if (next === mode.value) return;
  mode.value = next; rows.value = []; total.value = 0; bootstrapped.value = false;
  void loadStats(); void reload(1);
}

usePaymentRealtimeRefresh(["orders", "orderStates", "stocks"], () => {
  void loadStats(); void loadOrders(); void table.value?.reload();
});

// ---------- 图表 ----------
function orderAmount(row: unknown): number {
  const value = row as Record<string, unknown>;
  return num(value.paidAmount ?? value.orderAmount ?? 0);
}
function orderDate(row: unknown): string | null {
  const value = row as Record<string, unknown>;
  return (value.payTime ?? value.createdAt ?? null) as string | null;
}
/** 订单明细行金额：优先行金额，缺失时按单价 × 数量。 */
function itemAmount(item: unknown): number {
  const value = item as Record<string, unknown>;
  const line = num(value.lineAmount);
  return line !== 0 ? line : num(value.unitPrice) * num(value.quantity);
}
/** 订单明细所属日期：支付时间优先，回落创建时间。 */
function itemDate(order: unknown): string {
  const value = order as Record<string, unknown>;
  return String(value.payTime ?? value.createdAt ?? "");
}
const charts = computed(() => {
  const list = orderRows.value;
  const selected = selectedRow.value;
  if (!selected) {
    const pageIds = new Set(rows.value.map((row) => Number(row.id)));
    // 本页商品的真实明细趋势（按 productId 关联，不用摘要文本猜）
    const pageItems = list.flatMap((order) =>
      (order.items ?? [])
        .filter((item) => pageIds.has(Number(item.productId)))
        .map((item) => ({ date: itemDate(order), amount: itemAmount(item) })),
    );
    const pageTrend = pageItems.length
      ? aggregateByDay(pageItems, (row) => row.date, (row) => row.amount)
      : aggregateByDay(list, orderDate, orderAmount);
    const byStatus = groupByName(list, (row) => statusText(row.statusDesc, row.status), () => 1);
    return [
      { title: "本页商品销售额占比", option: stripTitle(pieOption(topNWithOther(groupByName(rows.value, (row) => row.name ?? "未命名", (row) => num(row.saleAmount))), "商品销售额")) },
      { title: "本页商品销售趋势", option: stripTitle(lineOption(pageTrend.dates, pageTrend.values, "销售额", "本页商品销售趋势")) },
      { title: "订单状态分类", option: stripTitle(barLineOption(byStatus.map((i) => i.name), byStatus.map((i) => i.value), byStatus.map((i) => i.value), "订单状态数量")) },
      { title: "本页销售预测", option: stripTitle(forecastOption(pageTrend.dates, pageTrend.values, forecast(pageTrend.values), "销售额预测")) },
    ];
  }
  const selectedItems = list.flatMap((order) =>
    (order.items ?? [])
      .filter((item) => Number(item.productId) === Number(selected.id))
      .map((item) => ({ date: itemDate(order), amount: itemAmount(item) })),
  );
  // 明细缺失时回落摘要文本匹配（历史订单可能没有明细行）
  const subjectScoped = list.filter((order) => String(order.subject ?? "").includes(selected.name ?? ""));
  const scopedTrend = selectedItems.length
    ? aggregateByDay(selectedItems, (row) => row.date, (row) => row.amount)
    : aggregateByDay(subjectScoped, orderDate, orderAmount);
  const values = scopedTrend.values.length ? scopedTrend.values : [num(selected.saleAmount)];
  const selectedSale = num(selected.saleAmount);
  const pageSale = rows.value.reduce((sum, row) => sum + num(row.saleAmount), 0);
  return [
    {
      title: "所选商品销售额对比（本页）",
      option: stripTitle(barOption(["所选商品", "本页其他商品"], [selectedSale, Math.max(pageSale - selectedSale, 0)], "所选商品销售额（本页对比）", "销售额")),
    },
    { title: "该商品销售趋势", option: stripTitle(lineOption(scopedTrend.dates, values, "销售额", `${selected.name} 销售趋势`)) },
    { title: "该商品预测", option: stripTitle(forecastOption(scopedTrend.dates, values, forecast(values), `${selected.name} 预测`)) },
    {
      title: "商品雷达",
      option: stripTitle(radarOption([
        { name: "售价", max: Math.max(num(selected.unitPrice), 1) },
        { name: "销量", max: Math.max(num(selected.saleCount), 1) },
        { name: "销售额", max: Math.max(num(selected.saleAmount), 1) },
        { name: "库存", max: Math.max(num(selected.stockQuantity), 1) },
        { name: "折扣", max: 1 },
      ], [num(selected.unitPrice), num(selected.saleCount), num(selected.saleAmount), num(selected.stockQuantity), num(selected.discountRate)], `${selected.name} 画像`)),
    },
  ];
});

// ---------- 新增 / 编辑 ----------
const dialogVisible = ref(false);
const submitting = ref(false);
/** 正在审核/删除的行 id：同一时刻只允许一个行级写操作在途。 */
const rowBusyId = ref<number | null>(null);
const editingId = ref<number | null>(null);
const form = reactive({
  productNo: "", name: "", unitPrice: "", discountRate: "1", status: "ENABLED", description: "", unit: "件",
  images: [] as string[], ownerId: undefined as number | undefined, ownerName: "", merchantIds: [] as string[],
  rules: [] as { id?: number | null; name: string; startTime: string; endTime: string; discountRate: string; status: string }[],
});
const formErrors = reactive<Record<string, string | undefined>>({});
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const dialogTitle = computed(() => editingId.value == null ? (mode.value === "mine" ? "提交商品" : "新增商品") : "编辑商品");

function sanitizeAmount(value: string): string { const raw = String(value ?? "").replace(/[^\d.]/g, ""); const [i, ...r] = raw.split("."); return raw.includes(".") ? `${i}.${r.join("").slice(0, 2)}` : i; }
function sanitizeRate(value: string): string { const raw = String(value ?? "").replace(/[^\d.]/g, ""); const [i, ...r] = raw.split("."); return raw.includes(".") ? `${i}.${r.join("").slice(0, 4)}` : i; }
function resetForm(): void {
  Object.assign(form, { productNo: "", name: "", unitPrice: "", discountRate: "1", status: "ENABLED", description: "", unit: "件", images: [], ownerId: undefined, ownerName: "", merchantIds: [], rules: [] });
  for (const key of Object.keys(formErrors)) formErrors[key] = undefined;
}
async function loadAllMerchants(): Promise<void> {
  try {
    const options = await loadMerchantSelectOptions();
    merchantOptions.value = options.map((option) => ({ id: Number(option.value), merchantName: option.label.split(" · ")[0]?.trim() || null }));
  } catch { merchantOptions.value = []; }
}
async function searchOwner(keyword: string): Promise<void> {
  try { ownerOptions.value = await fetchUserOptions({ keyword, limit: 20 }); } catch { ownerOptions.value = []; }
}
function onOwnerChange(value: number | string | null): void { form.ownerId = value == null ? undefined : Number(value); if (!form.ownerId) form.ownerName = ""; }
function openCreate(): void { editingId.value = null; resetForm(); dialogVisible.value = true; if (mode.value === "all") void loadAllMerchants(); }
function openEdit(row: ProductVO): void {
  selectedRow.value = row;
  editingId.value = row.id; resetForm();
  Object.assign(form, {
    productNo: row.productNo ?? "", name: row.name ?? "", unitPrice: String(row.unitPrice ?? ""),
    discountRate: String(row.discountRate ?? "1"), status: row.status ?? "ENABLED", description: row.description ?? "",
    unit: row.unit || "件", images: [...(row.images ?? [])], ownerName: row.ownerName ?? "",
    rules: (row.discountRules ?? []).map((rule) => ({
      id: rule.id, name: rule.name ?? "", startTime: rule.startTime ? String(rule.startTime).replace("T", " ") : "",
      endTime: rule.endTime ? String(rule.endTime).replace("T", " ") : "", discountRate: String(rule.discountRate ?? "1"), status: rule.status ?? "ENABLED",
    })),
  });
  dialogVisible.value = true;
  void loadAllMerchants();
}
function addRule(): void { form.rules.push({ name: "", startTime: "", endTime: "", discountRate: "0.9", status: "ENABLED" }); }
function removeRule(index: number): void { form.rules.splice(index, 1); }
async function onImageChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []); input.value = "";
  if (!files.length || uploading.value) return;
  uploading.value = true;
  try {
    for (const file of files) { const uploaded = await uploadProductImage(file); if (!form.images.includes(uploaded.url)) form.images.push(uploaded.url); }
    ElMessage.success(`已上传 ${files.length} 张图片`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "上传失败"); } finally { uploading.value = false; }
}
async function submitForm(): Promise<void> {
  if (submitting.value) return;
  formErrors.name = form.name.trim() ? undefined : "请输入商品名称";
  formErrors.unitPrice = Number.isFinite(Number(form.unitPrice)) ? undefined : "请输入有效单价";
  if (Object.values(formErrors).some(Boolean)) return;
  const discountRules: ProductDiscountRuleDTO[] = form.rules.map((rule) => ({
    id: rule.id ?? undefined, name: rule.name.trim() || undefined,
    startTime: String(rule.startTime).replace("T", " "), endTime: String(rule.endTime).replace("T", " "),
    discountRate: sanitizeRate(rule.discountRate) || "1", status: rule.status,
  }));
  const payload: ProductDTO = {
    productNo: form.productNo.trim() || undefined, name: form.name.trim(), description: form.description.trim() || undefined,
    unitPrice: form.unitPrice.trim(), discountRate: form.discountRate.trim() || "1", status: form.status,
    unit: form.unit.trim() || "件", images: [...form.images], ownerId: form.ownerId, ownerName: form.ownerName || undefined,
    merchantIds: mode.value === "all" ? form.merchantIds.map(Number).filter(Number.isFinite) : undefined, discountRules,
  };
  submitting.value = true;
  try {
    const wasEditing = editingId.value != null;
    if (editingId.value == null) {
      if (mode.value === "mine") await submitMyProduct(payload); else await createProduct(payload);
    } else {
      if (mode.value === "mine") await updateMyProduct(editingId.value, payload); else await updateProduct(editingId.value, payload);
    }
    dialogVisible.value = false; void loadStats(); await reload(pageNo.value); ElMessage.success(wasEditing ? "已更新" : "已保存");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "保存失败"); } finally { submitting.value = false; }
}
async function onAudit(row: ProductVO, status: "APPROVED" | "REJECTED"): Promise<void> {
  if (rowBusyId.value !== null) return;
  let remark = "";
  if (status === "REJECTED") {
    try { const answer = await ElMessageBox.prompt("请输入驳回原因", "驳回商品", { inputPlaceholder: "原因", confirmButtonText: "确认驳回", cancelButtonText: "取消" }); remark = String(answer.value ?? "").trim(); } catch { return; }
  }
  if (rowBusyId.value !== null) return;
  rowBusyId.value = row.id;
  try { await auditProduct(row.id, { status, remark }); ElMessage.success("审核完成"); void loadStats(); await reload(pageNo.value); } catch (error) { ElMessage.error(error instanceof Error ? error.message : "审核失败"); } finally { rowBusyId.value = null; }
}
/**
 * 删除商品。删除属商品生命周期操作，放在编辑弹窗而不是库存/出库操作行里，
 * 避免与「库存」「出入库记录」等库存动作混排。
 *
 * @param row 待删除商品
 * @return 删除成功返回 true
 */
async function onDelete(row: ProductVO): Promise<boolean> {
  if (rowBusyId.value !== null) return false;
  try { await ElMessageBox.confirm(`确认删除「${row.name || NAME_PLACEHOLDERS.product}」？`, "删除确认", { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }); } catch { return false; }
  if (rowBusyId.value !== null) return false;
  rowBusyId.value = row.id;
  try {
    if (mode.value === "mine") await deleteMyProduct(row.id); else await deleteProduct(row.id);
    ElMessage.success("已删除"); void loadStats(); await reload(pageNo.value);
    return true;
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "删除失败"); return false; } finally { rowBusyId.value = null; }
}

/** 编辑弹窗内删除当前商品。 */
async function deleteEditing(): Promise<void> {
  const row = rows.value.find((item) => item.id === editingId.value)
    ?? (selectedRow.value?.id === editingId.value ? selectedRow.value : null);
  if (!row) { ElMessage.warning("未找到待删除商品，请刷新后重试"); return; }
  if (await onDelete(row)) dialogVisible.value = false;
}
function onRowClick(row: Record<string, unknown>): void { selectedRow.value = row as unknown as ProductVO; }
function openStock(row: ProductVO): void { void router.push({ path: "/stock", query: { productId: String(row.id) } }); }
onMounted(() => { void loadStats(); void loadOrders(); });
function open3d(row: ProductVO): void {
  const images = (row.images ?? []).map(mediaUrl).filter(Boolean);
  if (!images.length) { ElMessage.warning("该商品没有图片，无法 3D 查看"); return; }
  viewerImages.value = images; viewerVisible.value = true;
}
function render3d(ctx: { scene: import("three").Scene; THREE: typeof import("three") }): void {
  const { THREE, scene } = ctx;
  const loader = new THREE.TextureLoader();
  viewerImages.value.forEach((url, index) => {
    loader.load(url, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
      const angle = (index / Math.max(viewerImages.value.length, 1)) * Math.PI * 2;
      const radius = Math.max(150, viewerImages.value.length * 55);
      mesh.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
      mesh.lookAt(0, 0, 0);
      scene.add(mesh);
    });
  });
}
</script>

<template>
  <div class="pay-page pay-page--products">
    <section class="prod-stats">
      <header class="prod-stats__head"><h2>商品售卖统计</h2><span>口径：未删除商品；售卖按订单明细聚合</span></header>
      <div v-if="statsError" class="prod-stats__error">统计不可用：{{ statsError }} <ReButton size="small" icon="RefreshRight" tip="重试加载统计" aria-label="重试加载统计" @click="loadStats">重试</ReButton></div>
      <div v-else-if="stats" class="prod-stats__row">
        <span>商品总数 <b class="num">{{ stats.total }}</b></span><span>在售 <b class="num">{{ stats.enabledCount }}</b></span>
        <span>待审核 <b class="num">{{ stats.pendingCount }}</b></span><span>平均折扣 <b class="num">{{ averageDiscountText }}</b></span>
        <span>累计售卖 <b class="num">{{ stats.saleCount }}</b></span><span>累计销售额 <b class="num">¥{{ fmtAmount(stats.saleAmount) }}</b></span>
      </div>
      <div v-else class="prod-stats__error">尚未成功加载统计</div>
    </section>

    <div class="pay-card pay-card--products" :class="{ 'is-chart': viewMode === 'chart', 'is-preview': viewMode === 'preview' }">
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="reload(1)">
        <ReTable
          ref="table" table-id="payment-products-v2" class="pay-table"
          :loader="load" :loading="loading" v-model:page="pageNo" v-model:page-size="pageSize"
          :page-sizes="[10, 20, 50]" :columns="productColumns" row-key="id" :toolbar="true" :search="SEARCH"
          v-model:search-model="searchModel" :search-default-collapsed="false"
          :layout-table="{ fill: true }" :config="{ selection: { enable: false } }"
          @search="reload(1)" @search-reset="onSearchReset"
          @row-click="onRowClick"
        >
          <!-- 上架/审核状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="statusFilter"
              :options="STATUS_OPTIONS"
              aria-label="商品上架状态快捷筛选"
              @change="onStatusChange"
            />
            <ReSegmented
              :model-value="auditStatusFilter"
              :options="AUDIT_STATUS_OPTIONS"
              aria-label="商品审核状态快捷筛选"
              @change="onAuditStatusChange"
            />
          </template>
          <template #toolbar>
            <div class="prod-toolbar">
              <ReSegmented :model-value="mode" :options="MODE_OPTIONS" aria-label="商品范围" @change="onModeChange" />
              <span class="prod-toolbar__spacer" />
              <span class="prod-toolbar__stat">平均折扣 <b class="num">{{ averageDiscountText }}</b></span>
              <span class="prod-toolbar__stat">本页合计 <b class="num">¥{{ pagePriceTotal }}</b></span>
              <ReButton layout="square" :icon="viewMode === 'chart' ? 'List' : 'DataAnalysis'"
                :tip="viewMode === 'chart' ? '切回表格' : '切换到图表'" :aria-label="viewMode === 'chart' ? '切回表格' : '切换到图表'"
                @click="viewMode = viewMode === 'chart' ? 'table' : 'chart'" />
              <ReButton layout="square" :icon="viewMode === 'preview' ? 'List' : 'View'"
                :tip="viewMode === 'preview' ? '切回表格' : '商品预览'" :aria-label="viewMode === 'preview' ? '切回表格' : '商品预览'"
                @click="viewMode = viewMode === 'preview' ? 'table' : 'preview'" />
              <ReButton layout="square" :loading="exportingProducts" icon="Download"
                tip="导出当前筛选的全部商品（CSV）" aria-label="导出商品 CSV"
                @click="exportProducts" />
              <ReButton type="primary" icon="Plus" @click="openCreate">{{ mode === 'mine' ? '提交商品' : '新增商品' }}</ReButton>
            </div>
          </template>
          <template #col-product="{ row }">
            <el-popover
              placement="right-start"
              :width="360"
              trigger="hover"
              :show-after="120"
              :hide-after="200"
              popper-class="pay-product-popover"
              :popper-options="PRODUCT_POPPER_OPTIONS"
            >
              <template #reference>
                <div class="prod-name" @click="selectedRow = row as unknown as ProductVO">
                  <div class="prod-name__images">
                    <img v-for="(image, index) in ((row as unknown as ProductVO).images || []).slice(0, 2)" :key="index" :src="mediaUrl(image)" width="34" height="34" alt="商品图片" />
                    <span v-if="!((row as unknown as ProductVO).images || []).length" class="prod-name__noimg">无图</span>
                  </div>
                  <div class="prod-name__text"><b>{{ displayName((row as unknown as ProductVO).name, NAME_PLACEHOLDERS.product) }}</b><span>{{ (row as unknown as ProductVO).productNo || "—" }}</span></div>
                </div>
              </template>
              <div class="prod-popover">
                <div class="prod-popover__head">商品详情 · {{ (row as unknown as ProductVO).productNo || "—" }}</div>
                <div class="prod-popover__row"><span>商品</span><b>{{ displayName((row as unknown as ProductVO).name, NAME_PLACEHOLDERS.product) }}</b></div>
                <div class="prod-popover__row"><span>售价</span><b>¥{{ discountedPrice(row as unknown as ProductVO) }}</b></div>
                <div class="prod-popover__row"><span>折扣</span><b>{{ fmtDiscountRate((row as unknown as ProductVO).discountRate) }}</b></div>
                <div class="prod-popover__row"><span>单位</span><b>{{ (row as unknown as ProductVO).unit || "件" }}</b></div>
                <div class="prod-popover__row"><span>销量 / 销售额</span><b>{{ (row as unknown as ProductVO).saleCount ?? 0 }} · ¥{{ fmtAmount((row as unknown as ProductVO).saleAmount) }}</b></div>
                <div class="prod-popover__row"><span>库存</span><b>{{ fmtAmount((row as unknown as ProductVO).stockQuantity) }}（{{ stockLabel((row as unknown as ProductVO).stockStatus) }}）</b></div>
                <div class="prod-popover__row"><span>商户</span><b>{{ ((row as unknown as ProductVO).merchantNames || []).length ? ((row as unknown as ProductVO).merchantNames || []).join("、") : "未关联商户" }}</b></div>
                <div class="prod-popover__row"><span>添加人 / 负责人</span><b>{{ displayName((row as unknown as ProductVO).creatorName, NAME_PLACEHOLDERS.user) }} / {{ displayName((row as unknown as ProductVO).ownerName, NAME_PLACEHOLDERS.user) }}</b></div>
                <div class="prod-popover__row"><span>审核 / 状态</span><b>{{ auditLabel((row as unknown as ProductVO).auditStatus) }} / {{ enumLabel(PRODUCT_STATUSES, (row as unknown as ProductVO).status) }}</b></div>
                <div class="prod-popover__row"><span>添加时间</span><b>{{ fmtTime((row as unknown as ProductVO).createdAt) }}</b></div>
                <div v-if="(row as unknown as ProductVO).description" class="prod-popover__desc">{{ (row as unknown as ProductVO).description }}</div>
              </div>
            </el-popover>
          </template>
          <template #col-price="{ row }"><b class="num">¥{{ discountedPrice(row as unknown as ProductVO) }}</b></template>
          <template #col-discount="{ row }"><ReTag :type="discountPercent(row as unknown as ProductVO) < 100 ? 'warning' : 'info'" size="small">{{ fmtDiscountRate((row as unknown as ProductVO).discountRate) }}</ReTag></template>
          <template #col-unit="{ row }">{{ (row as unknown as ProductVO).unit || "件" }}</template>
          <template #col-saleAmount="{ row }"><span class="num">¥{{ fmtAmount((row as unknown as ProductVO).saleAmount) }}</span></template>
          <template #col-stock="{ row }"><span class="num">{{ fmtAmount((row as unknown as ProductVO).stockQuantity) }}</span></template>
          <template #col-stockStatus="{ row }"><ReTag :type="stockTag((row as unknown as ProductVO).stockStatus)" size="small">{{ stockLabel((row as unknown as ProductVO).stockStatus) }}</ReTag></template>
          <template #col-merchantNames="{ row }"><span v-if="((row as unknown as ProductVO).merchantNames || []).length">{{ ((row as unknown as ProductVO).merchantNames || []).join("、") }}</span><span v-else class="lg-muted">未关联商户</span></template>
          <template #col-creatorName="{ row }">{{ displayName((row as unknown as ProductVO).creatorName, NAME_PLACEHOLDERS.user) }}</template>
          <template #col-ownerName="{ row }">{{ displayName((row as unknown as ProductVO).ownerName, NAME_PLACEHOLDERS.user) }}</template>
          <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as ProductVO).createdAt) }}</template>
          <template #col-auditStatus="{ row }">
            <div class="pay-status-cell">
              <ReTag :type="auditTag((row as unknown as ProductVO).auditStatus)" size="small">{{ auditLabel((row as unknown as ProductVO).auditStatus) }}</ReTag>
              <span v-if="(row as unknown as ProductVO).auditedAt" class="pay-status-sub">审核于 {{ fmtTime((row as unknown as ProductVO).auditedAt) }}</span>
            </div>
          </template>
          <template #col-status="{ row }">
            <div class="pay-status-cell">
              <ReTag :type="PRODUCT_STATUS_TAG[(row as unknown as ProductVO).status] || 'info'" size="small">{{ enumLabel(PRODUCT_STATUSES, (row as unknown as ProductVO).status) }}</ReTag>
              <span v-if="(row as unknown as ProductVO).updatedAt" class="pay-status-sub">更新于 {{ fmtTime((row as unknown as ProductVO).updatedAt) }}</span>
            </div>
          </template>
          <template #col-actions="{ row }">
            <div class="prod-actions">
              <ReButton layout="square" icon="Box" tip="库存" aria-label="库存" @click="openStock(row as unknown as ProductVO)" />
              <ReButton v-if="!compactTable" layout="square" icon="MagicStick" tip="3D 查看" aria-label="3D 查看" @click="open3d(row as unknown as ProductVO)" />
              <ReButton layout="square" icon="EditPen" tip="编辑" aria-label="编辑" @click="openEdit(row as unknown as ProductVO)" />
              <template v-if="!compactTable && mode === 'all' && (row as unknown as ProductVO).auditStatus === 'PENDING'">
                <ReButton layout="square" type="primary" icon="Check" tip="审核通过" aria-label="审核通过" :loading="rowBusyId === (row as unknown as ProductVO).id" :disabled="rowBusyId !== null" @click="onAudit(row as unknown as ProductVO, 'APPROVED')" />
                <ReButton layout="square" type="danger" icon="Close" tip="审核驳回" aria-label="审核驳回" :loading="rowBusyId === (row as unknown as ProductVO).id" :disabled="rowBusyId !== null" @click="onAudit(row as unknown as ProductVO, 'REJECTED')" />
              </template>
            </div>
          </template>
        </ReTable>
      </PayTableState>
      <aside v-if="viewMode === 'chart'" class="prod-charts">
        <div class="prod-charts__hint">
          <span>{{ selectedRow ? `已选：${displayName(selectedRow.name, NAME_PLACEHOLDERS.product)}` : "点击表格行查看该商品趋势 / 预测 / 雷达" }}</span>
          <ReButton v-if="selectedRow" layout="square" icon="Back" tip="返回本页汇总图表" aria-label="返回本页汇总图表" @click="selectedRow = null" />
        </div>
        <ChartGrid :charts="charts" />
      </aside>
      <aside v-if="viewMode === 'preview'" class="prod-preview" aria-label="商品预览">
        <div v-if="!selectedRow" class="prod-preview__empty">
          <p>点击左侧表格行查看商品预览</p>
          <span>左侧为属性，右侧为商品展示</span>
        </div>
        <template v-else>
          <div class="prod-preview__attrs">
            <div class="prod-preview__head">
              <span>商品属性</span>
              <ReButton layout="square" icon="Back" tip="返回汇总" aria-label="返回汇总" @click="selectedRow = null" />
            </div>
            <div class="prod-preview__row"><span>商品</span><b>{{ displayName(selectedRow.name, NAME_PLACEHOLDERS.product) }}</b></div>
            <div class="prod-preview__row"><span>商品编码</span><b>{{ selectedRow.productNo || "—" }}</b></div>
            <div class="prod-preview__row"><span>售价</span><b>¥{{ discountedPrice(selectedRow) }}</b></div>
            <div class="prod-preview__row"><span>原价</span><b>¥{{ fmtAmount(selectedRow.unitPrice) }}</b></div>
            <div class="prod-preview__row"><span>折扣</span><b>{{ fmtDiscountRate(selectedRow.discountRate) }}</b></div>
            <div class="prod-preview__row"><span>单位</span><b>{{ selectedRow.unit || "件" }}</b></div>
            <div class="prod-preview__row"><span>销量 / 销售额</span><b>{{ selectedRow.saleCount ?? 0 }} · ¥{{ fmtAmount(selectedRow.saleAmount) }}</b></div>
            <div class="prod-preview__row"><span>库存</span><b>{{ fmtAmount(selectedRow.stockQuantity) }}（{{ stockLabel(selectedRow.stockStatus) }}）</b></div>
            <div class="prod-preview__row"><span>商户</span><b>{{ (selectedRow.merchantNames || []).length ? (selectedRow.merchantNames || []).join("、") : "未关联商户" }}</b></div>
            <div class="prod-preview__row"><span>添加人 / 负责人</span><b>{{ displayName(selectedRow.creatorName, NAME_PLACEHOLDERS.user) }} / {{ displayName(selectedRow.ownerName, NAME_PLACEHOLDERS.user) }}</b></div>
            <div class="prod-preview__row"><span>审核 / 状态</span><b>{{ auditLabel(selectedRow.auditStatus) }} / {{ enumLabel(PRODUCT_STATUSES, selectedRow.status) }}</b></div>
            <div class="prod-preview__row"><span>添加时间</span><b>{{ fmtTime(selectedRow.createdAt) }}</b></div>
            <div v-if="selectedRow.description" class="prod-preview__desc">{{ selectedRow.description }}</div>
          </div>
          <div class="prod-preview__goods">
            <div class="prod-preview__stage">
              <span class="prod-preview__badge">{{ selectedRow.status === "ENABLED" ? "在售" : statusText(null, selectedRow.status, PRODUCT_STATUSES) }}</span>
              <img
                v-if="(selectedRow.images || []).length"
                class="prod-preview__img"
                :src="mediaUrl((selectedRow.images || [])[0])"
                alt="商品图片"
              />
              <span v-else class="prod-preview__noimg">无图</span>
              <span class="prod-preview__shadow" aria-hidden="true" />
            </div>
            <div class="prod-preview__info">
              <div class="prod-preview__title-row">
                <span class="prod-preview__name">{{ displayName(selectedRow.name, NAME_PLACEHOLDERS.product) }}</span>
                <span class="prod-preview__price">¥{{ discountedPrice(selectedRow) }}</span>
              </div>
              <p class="prod-preview__sub">{{ selectedRow.unit || "件" }} · {{ fmtDiscountRate(selectedRow.discountRate) }} · {{ stockLabel(selectedRow.stockStatus) }}</p>
              <div class="prod-preview__thumbs" v-if="(selectedRow.images || []).length > 1">
                <img
                  v-for="(image, index) in (selectedRow.images || []).slice(0, 4)"
                  :key="index"
                  :src="mediaUrl(image)"
                  width="44"
                  height="44"
                  alt="商品图片"
                />
              </div>
              <div class="prod-preview__actions">
                <ReButton layout="square" icon="Box" tip="库存" aria-label="预览库存" @click="openStock(selectedRow)" />
                <ReButton layout="square" icon="MagicStick" tip="3D 查看" aria-label="预览3D查看" @click="open3d(selectedRow)" />
                <ReButton layout="square" icon="EditPen" tip="编辑" aria-label="预览编辑" @click="openEdit(selectedRow)" />
              </div>
            </div>
          </div>
        </template>
      </aside>
    </div>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="800px" destroy-on-close class="pay-product-dialog">
      <el-form :model="form" label-width="100px">
        <el-form-item label="商品编码">
          <ReInput
            v-model="form.productNo"
            placeholder="可点右侧按钮生成"
            :random="editingId == null"
            random-prefix="P"
            :random-length="12"
            maxlength="64"
          />
        </el-form-item>
        <el-form-item label="商品名称" required><el-input v-model="form.name" placeholder="请输入商品名称" maxlength="100" /></el-form-item>
        <el-form-item label="单价" :error="formErrors.unitPrice" required><el-input v-model="form.unitPrice" placeholder="请输入单价" maxlength="12" inputmode="decimal" @input="form.unitPrice = sanitizeAmount(String(form.unitPrice))" /></el-form-item>
        <el-form-item label="折扣率"><el-input v-model="form.discountRate" placeholder="0~1，如 0.9" maxlength="6" @input="form.discountRate = sanitizeRate(String(form.discountRate))" /></el-form-item>
        <el-form-item label="单位"><el-input v-model="form.unit" placeholder="请输入单位，如 件" maxlength="16" /></el-form-item>
        <el-form-item label="关联商户" v-if="mode === 'all'">
          <el-select v-model="form.merchantIds" multiple filterable collapse-tags style="width:100%">
            <el-option v-for="merchant in merchantOptions" :key="merchant.id" :label="merchant.merchantName || NAME_PLACEHOLDERS.merchant" :value="String(merchant.id)" />
          </el-select>
        </el-form-item>
        <el-form-item label="负责人">
          <el-select :model-value="form.ownerId ?? null" filterable remote clearable :remote-method="searchOwner" style="width:100%" @change="onOwnerChange">
            <el-option v-for="option in ownerOptions" :key="option.userId" :label="option.nickname || option.username" :value="option.userId" />
          </el-select>
        </el-form-item>
        <el-form-item label="商品图片">
          <div class="prod-image-editor">
            <img v-for="(image, index) in form.images" :key="index" :src="mediaUrl(image)" width="70" height="70" alt="商品图片" />
            <ReButton type="primary" plain icon="Plus" tip="上传商品图片" aria-label="上传商品图片" :disabled="uploading" :loading="uploading" @click="fileInput?.click()">{{ uploading ? "上传中…" : "上传图片" }}</ReButton>
            <input ref="fileInput" type="file" accept="image/*" multiple class="prod-image-editor__file" @change="onImageChange" />
          </div>
        </el-form-item>
        <el-form-item label="多时段折扣">
          <div class="prod-rules">
            <div v-for="(rule, index) in form.rules" :key="index" class="prod-rule">
              <el-input v-model="rule.name" placeholder="时段名称" />
              <el-date-picker v-model="rule.startTime" type="datetime" placeholder="开始" value-format="YYYY-MM-DD HH:mm:ss" />
              <el-date-picker v-model="rule.endTime" type="datetime" placeholder="结束" value-format="YYYY-MM-DD HH:mm:ss" />
              <el-input v-model="rule.discountRate" placeholder="折扣率" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除时段" aria-label="删除时段" @click="removeRule(index)" />
            </div>
            <ReButton icon="Plus" tip="添加折扣时间段" aria-label="添加折扣时间段" @click="addRule">添加时间段</ReButton>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <ReButton v-if="editingId != null" type="danger" icon="Delete" :loading="rowBusyId === editingId" :disabled="submitting || rowBusyId !== null" @click="deleteEditing">删除商品</ReButton>
        <ReButton @click="dialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="submitting" :disabled="submitting || rowBusyId !== null" @click="submitForm">保存</ReButton>
      </template>
    </el-dialog>

    <el-dialog v-model="viewerVisible" title="商品 3D 查看" width="720px" destroy-on-close>
      <div style="height:380px"><ReThree v-if="viewerVisible" height="380px" :auto-rotate="true" :auto-rotate-speed="12" :render="render3d" /></div>
      <template #footer><ReButton @click="viewerVisible = false">关闭</ReButton></template>
    </el-dialog>
  </div>
</template>

<script lang="ts">
export default { name: "ProductsView" };
</script>

<style scoped>
.pay-page--products { height: 100%; min-height: 0; }
.prod-stats { flex: 0 0 auto; padding: 10px 14px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); }
.prod-stats__head { display: flex; gap: 12px; align-items: baseline; margin-bottom: 6px; }
.prod-stats__head h2 { margin: 0; font-size: 15px; font-weight: 600; }
.prod-stats__head span, .prod-stats__error { font-size: 12px; color: var(--text-tertiary); }
.prod-stats__row { display: flex; gap: 18px; flex-wrap: wrap; font-size: 12px; color: var(--text-secondary); }
.prod-stats__row b { color: var(--text-primary); }
.pay-card--products { display: flex; flex: 1 1 0; flex-direction: column; min-height: 0; }
.pay-card--products .pay-table { flex: 1 1 0; min-height: 0; min-width: 0; }
.pay-card--products.is-chart { flex-direction: row; }
/* 表格与图表各占一半 */
.pay-card--products.is-chart .pay-table { flex: 1 1 0; min-width: 0; }
.prod-charts { flex: 1 1 0; min-width: 0; min-height: 0; padding: 8px; border-left: 1px solid var(--border-subtle); }
/* 商品预览：左侧属性、右侧商品展示（#051 形态的台账版，不引入新色值） */
.pay-card--products.is-preview { flex-direction: row; }
.pay-card--products.is-preview .pay-table { flex: 1 1 0; min-width: 0; }
.prod-preview { flex: 1 1 0; min-width: 0; min-height: 0; padding: 12px; border-left: 1px solid var(--border-subtle); display: flex; gap: 14px; overflow-y: auto; }
.prod-preview__empty { margin: auto; text-align: center; color: var(--text-tertiary); }
.prod-preview__empty p { margin: 0 0 4px; font-size: 14px; color: var(--text-secondary); }
.prod-preview__empty span { font-size: 12px; }
.prod-preview__attrs { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.prod-preview__head { display: flex; align-items: center; justify-content: space-between; font-weight: 600; color: var(--text-primary); font-size: 13px; padding-bottom: 6px; border-bottom: 1px solid var(--border-subtle); }
.prod-preview__row { display: flex; justify-content: space-between; gap: 12px; }
.prod-preview__row span { color: var(--text-tertiary); white-space: nowrap; }
.prod-preview__row b { color: var(--text-primary); text-align: right; word-break: break-all; font-weight: 500; }
.prod-preview__desc { color: var(--text-secondary); padding-top: 6px; border-top: 1px solid var(--border-subtle); white-space: pre-wrap; }
.prod-preview__goods { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); background: var(--bg-container); overflow: hidden; }
.prod-preview__stage { position: relative; display: grid; place-items: center; padding: 18px; background: var(--bg-fill); min-height: 150px; }
.prod-preview__badge { position: absolute; left: 10px; top: 10px; height: 22px; padding: 0 8px; border-radius: 999px; display: inline-flex; align-items: center; background: var(--bg-container); border: 1px solid var(--border-subtle); font-size: 11px; font-weight: 700; color: var(--text-secondary); }
.prod-preview__img { width: 120px; height: 120px; object-fit: cover; border-radius: var(--radius-md); }
.prod-preview__noimg { width: 120px; height: 120px; display: grid; place-items: center; border-radius: var(--radius-md); background: var(--bg-container); border: 1px dashed var(--border-default); color: var(--text-tertiary); font-size: 12px; }
.prod-preview__shadow { position: absolute; left: 50%; bottom: 10px; width: 110px; height: 14px; margin-left: -55px; border-radius: 50%; background: var(--bg-fill); opacity: .7; }
.prod-preview__info { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 6px; }
.prod-preview__title-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.prod-preview__name { font-size: 16px; font-weight: 700; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.prod-preview__price { font-size: 18px; font-weight: 800; color: var(--brand-600); font-variant-numeric: tabular-nums; white-space: nowrap; }
.prod-preview__sub { margin: 0; font-size: 12px; color: var(--text-tertiary); }
.prod-preview__thumbs { display: flex; gap: 6px; flex-wrap: wrap; }
.prod-preview__thumbs img { border-radius: var(--radius-sm); object-fit: cover; }
.prod-preview__actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 4px; }
.prod-charts__hint { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--text-tertiary); margin-bottom: 6px; }
.prod-toolbar { display: flex; align-items: center; gap: 10px; width: 100%; justify-content: flex-end; }
.prod-toolbar__spacer { flex: 1 1 auto; }
.prod-toolbar__stat { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
.prod-name { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.prod-name__images { display: flex; gap: 3px; }
.prod-name__noimg { width: 34px; height: 34px; display: grid; place-items: center; font-size: 11px; color: var(--text-tertiary); background: var(--bg-fill); border-radius: var(--radius-sm); }
.prod-name__text { display: flex; flex-direction: column; min-width: 0; }
.prod-name__text b { font-size: 13px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.prod-name__text span { font-size: 11px; color: var(--text-tertiary); }
.prod-popover { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.prod-popover__head { font-weight: 600; color: var(--text-primary); padding-bottom: 6px; border-bottom: 1px solid var(--border-subtle); }
.prod-popover__row { display: flex; justify-content: space-between; gap: 12px; }
.prod-popover__row span { color: var(--text-tertiary); white-space: nowrap; }
.prod-popover__row b { color: var(--text-primary); text-align: right; word-break: break-all; }
.prod-popover__desc { color: var(--text-secondary); padding-top: 6px; border-top: 1px solid var(--border-subtle); white-space: pre-wrap; }
.prod-actions { display: flex; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
.prod-image-editor { display: flex; gap: 8px; flex-wrap: wrap; }
.prod-image-editor__add { width: 70px; height: 70px; border: 1px dashed var(--border-default); border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--brand-600); cursor: pointer; font-size: 12px; }
.prod-image-editor__file { display: none; }
.prod-rules { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.prod-rule { display: grid; grid-template-columns: 1.2fr 1.2fr 1.2fr 0.7fr auto; gap: 6px; align-items: center; }
.num { font-variant-numeric: tabular-nums; }
.lg-muted { color: var(--text-tertiary); }
@media (max-width: 1100px) { .pay-card--products.is-chart { flex-direction: column; } .pay-card--products.is-chart .pay-table { flex: 1 1 0; } .prod-charts { border-left: 0; border-top: 1px solid var(--border-subtle); } .pay-card--products.is-preview { flex-direction: column; } .prod-preview { border-left: 0; border-top: 1px solid var(--border-subtle); flex-direction: column; } }
</style>
