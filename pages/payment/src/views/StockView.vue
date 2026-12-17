<!-- 商品库存：真实库存接口 + 商品台账合并展示，SSE 实时刷新。 -->
<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReDrawer from "@repo/ui/re-drawer";
import ReInputNumber from "@repo/ui/re-input-number";
import ReTimeline, { type ReTimelineItem } from "@repo/ui/re-timeline";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams, type ReTableSearchConfig } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem } from "@repo/ui/re-kit";
import PayTableState from "../components/PayTableState.vue";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import { useSearchUrlSync } from "./useSearchUrlSync";
import {
  adjustProductStock, ensureProductStock, fetchProductPage, fetchStockAlerts, fetchStockLogs, fetchStockPage,
  initMissingProductStocks, setProductStock, type ProductStockLogVO, type ProductStockVO,
} from "../api/paymentApi";
import { displayName, fmtTime, NAME_PLACEHOLDERS, type TagType } from "./payCommon";
import { downloadCsv, stampSuffix } from "./payExport";

const STATUS_OPTIONS = [
  { label: "全部", value: "" }, { label: "缺货", value: "OUT" },
  { label: "低库存", value: "LOW" }, { label: "充足", value: "NORMAL" }, { label: "未初始化", value: "MISSING" },
];
const STOCK_TAG: Record<string, TagType> = { OUT: "danger", LOW: "warning", NORMAL: "success", MISSING: "info" };
const ADJUST_OPTIONS: Array<{ label: string; value: string }> = [{ label: "入库", value: "in" }, { label: "出库", value: "out" }];

const searchModel = ref<Record<string, unknown>>({ keyword: "", status: "" });
// 筛选条件与 URL 同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(searchModel);
/** 库存状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const statusFilter = ref<string | number>("");

function onStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  statusFilter.value = next;
  searchModel.value.status = next;
  void reload(1);
}

function onSearchReset(): void {
  statusFilter.value = "";
  searchModel.value.status = "";
  void reload(1);
}

const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "keyword", label: "关键词", type: "input", placeholder: "商品名称或编码" },
  ],
};

/** 库存主表列定义（服务端分页 loader 供数，列与原 element 子列逐列对齐） */
const stockColumns: ReTableColumn[] = [
  { prop: "productName", label: "商品", slot: "product", minWidth: 220 },
  { prop: "quantity", label: "实时数量", width: 120, align: "right" },
  { prop: "safetyStock", label: "安全库存", width: 120, align: "right" },
  { prop: "status", label: "状态", slot: "status", width: 110 },
  { prop: "updatedAt", label: "更新时间", slot: "updatedAt", width: 165 },
  { prop: "actions", label: "操作", slot: "actions", width: 150, fixed: "right" },
];

/** 出入库日志列定义（抽屉内服务端分页 loader 供数） */
const stockLogColumns: ReTableColumn[] = [
  { prop: "productName", label: "商品", slot: "productName", minWidth: 220 },
  { prop: "changeType", label: "类型", slot: "changeType", width: 90 },
  { prop: "delta", label: "增减", slot: "delta", width: 90, align: "right" },
  { prop: "quantityRange", label: "变更前 → 变更后", slot: "quantityRange", minWidth: 140, align: "right" },
  { prop: "operator", label: "操作人", slot: "operator", width: 120 },
  { prop: "createdAt", label: "时间", slot: "createdAt", width: 165 },
  { prop: "reason", label: "原因", minWidth: 160, showOverflowTooltip: true },
];

const rows = ref<ProductStockVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const table = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);
const alerts = ref<ProductStockVO[]>([]);
/** 库存告警首载完成标志 */
const alertsReady = ref(false);
const initializing = ref(false);

function statusTag(status: string | null | undefined): TagType { return STOCK_TAG[String(status ?? "")] ?? "info"; }
function statusLabel(status: string | null | undefined): string { return STATUS_OPTIONS.find((i) => i.value === status)?.label ?? "-"; }

async function loadAlerts(): Promise<void> {
  try { alerts.value = await fetchStockAlerts(); } catch { alerts.value = []; } finally { alertsReady.value = true; }
}

const CHANGE_TYPE_TAG: Record<string, TagType> = { IN: "success", OUT: "danger", SET: "warning" };
const CHANGE_TYPE_LABEL: Record<string, string> = { IN: "入库", OUT: "出库", SET: "设置" };

const logsRows = ref<ProductStockLogVO[]>([]);
const logsTotal = ref(0);
const logsPageNo = ref(1);
const logsPageSize = ref(10);
const logsLoading = ref(false);
/** 出入库台账首载完成标志：骨架屏只在首次取数完成前显示 */
const logsReady = ref(false);
const logsProductId = ref<number | null>(null);
const logsProductName = ref("");
const logsVisible = ref(false);
const logsTable = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadLogs({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<ProductStockLogVO>> {
  logsLoading.value = true;
  try {
    const res = await fetchStockLogs({ productId: logsProductId.value ?? undefined, page, size });
    logsRows.value = res.data ?? [];
    logsTotal.value = res.total ?? 0;
    return res;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "记录加载失败");
    return { data: [], total: 0 };
  } finally { logsLoading.value = false; logsReady.value = true; }
}

/** 单条台账 → 时间轴项（抽屉与行悬停浮层共用，口径唯一） */
function logToTimelineItem(log: ProductStockLogVO): ReTimelineItem {
  const type = String(log.changeType ?? "");
  const delta = deltaText(log.delta);
  return {
    id: log.id ?? `${log.createdAt}-${Math.round(Number(log.delta ?? 0) * 100)}`,
    title: `${changeTypeLabel(type)} ${delta}`,
    description: `${log.beforeQuantity ?? "-"} → ${log.afterQuantity ?? "-"} · ${log.reason || "无原因"} · ${operatorText(log.operator)}`,
    time: fmtTime(log.createdAt),
    dotType: type === "IN" ? "success" : type === "OUT" ? "danger" : "warning",
  };
}

/** 抽屉内最近出入库时间轴：只取当前页日志前 8 条，按时间倒序由接口保证 */
const recentTimeline = computed<ReTimelineItem[]>(() => logsRows.value.slice(0, 8).map(logToTimelineItem));

/** 商品名列悬停浮层：按当前行商品取最近 8 条真实台账，离开即清空避免旧数据残留 */
const hoverLogs = ref<ProductStockLogVO[]>([]);
const STOCK_POPPER_OPTIONS = {
  modifiers: [{ name: "flip", options: { fallbackPlacements: ["left-start", "top"] } }],
};
async function loadHoverLogs(row: ProductStockVO): Promise<void> {
  try {
    const res = await fetchStockLogs({ productId: row.productId, page: 1, size: 8 });
    hoverLogs.value = res.data ?? [];
  } catch {
    hoverLogs.value = [];
  }
}
function clearHoverLogs(): void { hoverLogs.value = []; }

function changeTypeLabel(t: string | null | undefined): string { return CHANGE_TYPE_LABEL[String(t ?? "")] ?? "-"; }
function changeTypeTag(t: string | null | undefined): TagType { return CHANGE_TYPE_TAG[String(t ?? "")] ?? "info"; }
function deltaText(d: string | number | null): string {
  if (d === null || d === undefined || d === "") return "-";
  const n = Number(d);
  if (!Number.isFinite(n)) return "-";
  return (n > 0 ? "+" : "") + n;
}
function operatorText(o: string | null | undefined): string { return o ? (o === "system" ? "系统" : o) : "-"; }

function openLogsFor(row: ProductStockVO): void {
  logsProductId.value = row.productId;
  logsProductName.value = row.productName ?? "";
  logsPageNo.value = 1;
  logsVisible.value = true;
  void logsTable.value?.reload();
}

async function loadAll(): Promise<ProductStockVO[]> {
  const [stock, products] = await Promise.all([
    fetchStockPage({ page: 1, size: 200 }),
    fetchProductPage({ page: 1, size: 200 }),
  ]);
  const byProduct = new Map((stock.data ?? []).map((row) => [row.productId, row]));
  return (products.data ?? []).map((product) => byProduct.get(product.id) ?? ({
    id: 0, productId: product.id, productName: product.name, productNo: product.productNo,
    quantity: 0, safetyStock: 0, status: "MISSING", updatedAt: null,
  } as ProductStockVO));
}

async function load({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<ProductStockVO>> {
  loading.value = true; loadError.value = "";
  try {
    let all = await loadAll();
    const keyword = String(searchModel.value.keyword ?? "").trim().toLowerCase();
    const status = String(searchModel.value.status ?? "");
    if (keyword) all = all.filter((row) => `${row.productName ?? ""}${row.productNo ?? ""}`.toLowerCase().includes(keyword));
    if (status) all = all.filter((row) => row.status === status);
    total.value = all.length;
    const from = ((page || 1) - 1) * (size || pageSize.value);
    const data = all.slice(from, from + (size || pageSize.value));
    rows.value = data;
    return { data, total: total.value };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载库存失败";
    rows.value = []; total.value = 0;
    return { data: [], total: 0 };
  } finally { bootstrapped.value = true; loading.value = false; }
}

async function reloadLogs(): Promise<void> { await logsTable.value?.reload(); }

async function reload(page = pageNo.value): Promise<void> { await table.value?.goto(page, pageSize.value); }

/** 导出当前筛选下的库存台账（与列表同源：商品台账 + 库存合并后按关键词/状态过滤） */
const exporting = ref(false);
async function exportStock(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    let all = await loadAll();
    const keyword = String(searchModel.value.keyword ?? "").trim().toLowerCase();
    const status = String(searchModel.value.status ?? "");
    if (keyword) all = all.filter((row) => `${row.productName ?? ""}${row.productNo ?? ""}`.toLowerCase().includes(keyword));
    if (status) all = all.filter((row) => row.status === status);
    if (!all.length) {
      ElMessage.warning("当前筛选没有可导出的库存记录");
      return;
    }
    const statusLabel = (value: string | null | undefined) =>
      STATUS_OPTIONS.find((item) => item.value === (value ?? ""))?.label ?? value ?? "";
    downloadCsv(
      `商品库存-${stampSuffix()}`,
      [
        { title: "商品", value: (r) => r.productName ?? "" },
        { title: "商品编码", value: (r) => r.productNo ?? "" },
        { title: "实时数量", value: (r) => r.quantity ?? "" },
        { title: "安全库存", value: (r) => r.safetyStock ?? "" },
        { title: "状态", value: (r) => statusLabel(r.status) },
        { title: "更新时间", value: (r) => fmtTime(r.updatedAt) },
      ],
      all,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出库存失败");
  } finally {
    exporting.value = false;
  }
}
usePaymentRealtimeRefresh(["stocks"], () => { void table.value?.reload(); void loadAlerts(); });

const setVisible = ref(false); const setSubmitting = ref(false); const setRow = ref<ProductStockVO | null>(null);
const setForm = reactive<{ quantity: number | null; safetyStock: number | null; reason: string }>({ quantity: null, safetyStock: null, reason: "" });
function openSet(row: ProductStockVO): void {
  setRow.value = row;
  setForm.quantity = row.quantity == null || row.quantity === "" ? null : Number(row.quantity);
  setForm.safetyStock = row.safetyStock == null || row.safetyStock === "" ? null : Number(row.safetyStock);
  setForm.reason = ""; setVisible.value = true;
}
async function submitSet(): Promise<void> {
  if (setSubmitting.value) return;
  if (!setRow.value) return;
  if (setForm.quantity == null || !Number.isFinite(Number(setForm.quantity)) || Number(setForm.quantity) < 0) { ElMessage.warning("请输入有效的库存数量（≥0）"); return; }
  const safety = setForm.safetyStock == null ? 0 : Number(setForm.safetyStock);
  if (!Number.isFinite(safety) || safety < 0) { ElMessage.warning("请输入有效的安全库存（≥0）"); return; }
  setSubmitting.value = true;
  try {
    await setProductStock(setRow.value.productId, {
      quantity: String(setForm.quantity), safetyStock: String(safety), reason: setForm.reason || undefined,
    });
    setVisible.value = false; void loadAlerts(); await reload(pageNo.value); await reloadLogs(); ElMessage.success("库存已更新");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "设置失败"); } finally { setSubmitting.value = false; }
}

const adjustVisible = ref(false); const adjustSubmitting = ref(false); const adjustRow = ref<ProductStockVO | null>(null);
const adjustMode = ref("in"); const adjustForm = reactive<{ amount: number | null; reason: string }>({ amount: null, reason: "" });
function openAdjust(row: ProductStockVO): void { adjustRow.value = row; adjustMode.value = "in"; adjustForm.amount = null; adjustForm.reason = ""; adjustVisible.value = true; }
async function submitAdjust(): Promise<void> {
  if (adjustSubmitting.value) return;
  if (!adjustRow.value) return;
  const amount = Number(adjustForm.amount);
  if (adjustForm.amount == null || !Number.isFinite(amount) || amount <= 0) { ElMessage.warning("请输入大于零的数量"); return; }
  adjustSubmitting.value = true;
  try {
    await adjustProductStock(adjustRow.value.productId, { delta: `${adjustMode.value === "in" ? "" : "-"}${amount}`, reason: `${adjustMode.value === "in" ? "入库" : "出库"}：${adjustForm.reason || "手工调整"}` });
    adjustVisible.value = false; void loadAlerts(); await reload(pageNo.value); await reloadLogs(); ElMessage.success("库存已调整");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "调整失败"); } finally { adjustSubmitting.value = false; }
}

async function initOne(row: ProductStockVO): Promise<void> {  try { await ensureProductStock(row.productId); await reload(pageNo.value); await reloadLogs(); ElMessage.success("库存已初始化"); } catch (error) { ElMessage.error(error instanceof Error ? error.message : "初始化失败"); }
}
async function initMissing(): Promise<void> {
  if (initializing.value) return;
  initializing.value = true;
  try {
    const count = await initMissingProductStocks();
    await reload(pageNo.value); void loadAlerts(); await reloadLogs(); ElMessage.success(count > 0 ? `已初始化 ${count} 件商品库存` : "没有待初始化的商品");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "初始化失败"); } finally { initializing.value = false; }
}
onMounted(() => { void loadAlerts(); });
</script>

<template>
  <div class="pay-page pay-page--stock">
    <section class="stock-alerts">
      <header><h2>库存告警</h2><span>缺货 / 低库存商品，SSE 实时刷新</span></header>
      <div v-if="!alertsReady" class="stock-alerts__skeleton" role="status" aria-label="库存告警加载中">
        <span v-for="n in 6" :key="n" class="stock-alerts__sk" />
      </div>
      <div v-else-if="alerts.length" class="stock-alerts__list">
        <div v-for="item in alerts" :key="item.id" class="stock-alerts__item">
          <ReTag :type="statusTag(item.status)" size="small">{{ statusLabel(item.status) }}</ReTag>
          <span>{{ displayName(item.productName, NAME_PLACEHOLDERS.product) }}</span>
          <span>库存 {{ item.quantity }} / 安全 {{ item.safetyStock }}</span>
        </div>
      </div>
      <div v-else class="stock-empty">当前没有缺货或低库存商品</div>
    </section>
    <div class="pay-card pay-card--stock">
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="reload(1)">
        <ReTable ref="table" table-id="payment-stock" class="pay-table" :loader="load" :columns="stockColumns" :loading="loading"
          v-model:page="pageNo" v-model:page-size="pageSize" :page-sizes="[10,20,50]"
          :toolbar="true" :search="SEARCH" v-model:search-model="searchModel" :search-default-collapsed="false"
          :layout-table="{ fill: true }" :config="{ selection: { enable: false } }" @search="reload(1)" @search-reset="onSearchReset">
          <!-- 库存状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="statusFilter"
              :options="STATUS_OPTIONS"
              aria-label="库存状态快捷筛选"
              @change="onStatusChange"
            />
          </template>
          <template #toolbar>
            <div class="stock-toolbar">
              <span class="stock-toolbar__spacer" />
              <ReButton layout="square" :loading="exporting" icon="Download" tip="导出当前筛选的全部库存记录（CSV）" aria-label="导出库存 CSV" @click="exportStock" />
              <ReButton :loading="initializing" icon="Plus" @click="initMissing">初始化缺失库存</ReButton>
            </div>
          </template>
          <template #col-product="{ row }">
            <el-popover
              placement="right-start"
              :width="420"
              trigger="hover"
              :show-after="120"
              :hide-after="200"
              popper-class="pay-stock-popover"
              :popper-options="STOCK_POPPER_OPTIONS"
              @show="loadHoverLogs(row as unknown as ProductStockVO)"
              @hide="clearHoverLogs"
            >
              <template #reference>
                <ReButton class="stock-name stock-name--link" :aria-label="`查看${displayName((row as unknown as ProductStockVO).productName, NAME_PLACEHOLDERS.product)}出入库记录`" :tip="`查看${displayName((row as unknown as ProductStockVO).productName, NAME_PLACEHOLDERS.product)}出入库记录`" @click="openLogsFor(row as unknown as ProductStockVO)"><span class="stock-name__main"><b>{{ displayName((row as unknown as ProductStockVO).productName, NAME_PLACEHOLDERS.product) }}</b><span>{{ (row as unknown as ProductStockVO).productNo || "—" }}</span></span></ReButton>
              </template>
              <div class="stock-hover">
                <div class="pay-toolbar">
                  <span class="pay-toolbar-title">最近出入库 · {{ displayName((row as unknown as ProductStockVO).productName, NAME_PLACEHOLDERS.product) }}</span>
                </div>
                <ReTimeline :items="hoverLogs.map(logToTimelineItem)" size="small" mode="left">
                  <template #empty><span class="pay-empty">该商品暂无出入库记录</span></template>
                </ReTimeline>
              </div>
            </el-popover>
          </template>
          <template #col-status="{ row }">
            <div class="pay-status-cell">
              <ReTag :type="statusTag((row as unknown as ProductStockVO).status)" size="small">{{ statusLabel((row as unknown as ProductStockVO).status) }}</ReTag>
              <span v-if="(row as unknown as ProductStockVO).updatedAt" class="pay-status-sub">更新于 {{ fmtTime((row as unknown as ProductStockVO).updatedAt) }}</span>
            </div>
          </template>
          <template #col-updatedAt="{ row }">{{ fmtTime((row as unknown as ProductStockVO).updatedAt) }}</template>
          <template #col-actions="{ row }">
            <div class="stock-actions">
              <ReButton v-if="(row as unknown as ProductStockVO).status === 'MISSING'" layout="square" icon="Plus" tip="初始化" aria-label="初始化" @click="initOne(row as unknown as ProductStockVO)" />
              <template v-else>
                <ReButton layout="square" icon="Setting" tip="设置库存" aria-label="设置库存" @click="openSet(row as unknown as ProductStockVO)" />
                <ReButton layout="square" type="primary" icon="RefreshRight" tip="调整库存" aria-label="调整库存" @click="openAdjust(row as unknown as ProductStockVO)" />
                <ReButton layout="square" icon="Document" tip="出入库记录" aria-label="出入库记录" @click="openLogsFor(row as unknown as ProductStockVO)" />
              </template>
            </div>
          </template>
        </ReTable>
      </PayTableState>
    </div>

    <ReDrawer v-model="logsVisible" :title="`出入库记录 - ${displayName(logsProductName, NAME_PLACEHOLDERS.product)}`" size="900px" class="pay-drawer" destroy-on-close close-only footer-hidden>
      <PayTableState :bootstrapped="logsReady" @retry="reloadLogs">
        <div class="stock-log-timeline">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">最近出入库时间轴</span>
            <span class="pay-toolbar-tip">本页最近 8 条 · 真实台账</span>
          </div>
          <ReTimeline :items="recentTimeline" size="small" mode="left">
            <template #empty><span class="pay-empty">该商品暂无出入库记录</span></template>
          </ReTimeline>
        </div>
        <div class="pay-toolbar">
          <span class="pay-toolbar-title">出入库明细</span>
        </div>
        <ReTable ref="logsTable" table-id="payment-stock-logs" class="pay-table" :loader="loadLogs" :columns="stockLogColumns" :loading="logsLoading"
          v-model:page="logsPageNo" v-model:page-size="logsPageSize" :page-sizes="[10,20,50]"
          :config="{ selection: { enable: false } }">
          <template #col-productName="{ row }"><div class="stock-name"><b>{{ displayName((row as unknown as ProductStockLogVO).productName, NAME_PLACEHOLDERS.product) }}</b><span>{{ (row as unknown as ProductStockLogVO).productNo || "—" }}</span></div></template>
          <template #col-changeType="{ row }"><ReTag :type="changeTypeTag((row as unknown as ProductStockLogVO).changeType)" size="small">{{ changeTypeLabel((row as unknown as ProductStockLogVO).changeType) }}</ReTag></template>
          <template #col-delta="{ row }"><span class="num">{{ deltaText((row as unknown as ProductStockLogVO).delta) }}</span></template>
          <template #col-quantityRange="{ row }"><span class="num">{{ (row as unknown as ProductStockLogVO).beforeQuantity ?? "-" }} → {{ (row as unknown as ProductStockLogVO).afterQuantity ?? "-" }}</span></template>
          <template #col-operator="{ row }">{{ operatorText((row as unknown as ProductStockLogVO).operator) }}</template>
          <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as ProductStockLogVO).createdAt) }}</template>
          <template #empty><div class="pay-empty">该商品暂无出入库记录</div></template>
        </ReTable>
      </PayTableState>
    </ReDrawer>

    <el-dialog v-model="setVisible" title="设置库存" width="460px" destroy-on-close>
      <el-form :model="setForm" label-width="96px">
        <el-form-item label="商品"><span>{{ displayName(setRow?.productName, NAME_PLACEHOLDERS.product) }}</span></el-form-item>
        <ReFormItem label="库存数量" required>
          <ReInputNumber v-model="setForm.quantity" :min="0" :step="1" :precision="0" placeholder="请输入库存数量" />
        </ReFormItem>
        <ReFormItem label="安全库存" required>
          <ReInputNumber v-model="setForm.safetyStock" :min="0" :step="1" :precision="0" placeholder="请输入安全库存" />
        </ReFormItem>
        <el-form-item label="原因"><el-input v-model="setForm.reason" placeholder="请输入调整原因" maxlength="255" /></el-form-item>
      </el-form>
      <template #footer><ReButton @click="setVisible = false">取消</ReButton><ReButton type="primary" :loading="setSubmitting" @click="submitSet">保存</ReButton></template>
    </el-dialog>
    <el-dialog v-model="adjustVisible" title="调整库存" width="460px" destroy-on-close>
      <el-form :model="adjustForm" label-width="96px">
        <el-form-item label="方向"><ReSegmented :model-value="adjustMode" :options="ADJUST_OPTIONS" @change="(v: string | number | boolean) => adjustMode = String(v) === 'out' ? 'out' : 'in'" /></el-form-item>
        <ReFormItem label="数量" required>
          <ReInputNumber v-model="adjustForm.amount" :min="0" :step="1" :precision="0" placeholder="请输入数量" />
        </ReFormItem>
        <el-form-item label="原因"><el-input v-model="adjustForm.reason" placeholder="请输入出入库原因" maxlength="255" /></el-form-item>
      </el-form>
      <template #footer><ReButton @click="adjustVisible = false">取消</ReButton><ReButton type="primary" :loading="adjustSubmitting" @click="submitAdjust">确认</ReButton></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.pay-page--stock { height: 100%; min-height: 0; overflow-y: auto; }
.stock-alerts { flex: 0 0 auto; padding: 10px 14px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); }
.stock-alerts header { display: flex; gap: 12px; align-items: baseline; margin-bottom: 6px; }
.stock-alerts h2 { margin: 0; font-size: 15px; }
.stock-alerts header span, .stock-empty { font-size: 12px; color: var(--text-tertiary); }
.stock-alerts__list { display: flex; gap: 8px; flex-wrap: wrap; }
.stock-alerts__item { display: flex; gap: 8px; align-items: center; padding: 4px 8px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); font-size: 12px; }
.stock-log-timeline {
  max-height: 280px;
  overflow-y: auto;
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.stock-alerts__skeleton { display: flex; gap: 8px; flex-wrap: wrap; }
.stock-alerts__sk {
  width: 132px;
  height: 24px;
  border-radius: var(--radius-sm);
  background: linear-gradient(90deg, var(--bg-fill) 0%, var(--bg-container) 40%, var(--bg-fill) 80%);
  background-size: 220% 100%;
  animation: stock-alert-shimmer 1.3s var(--ease-out, ease-in-out) infinite;
}
@keyframes stock-alert-shimmer { 0% { background-position: 120% 0; } 100% { background-position: -20% 0; } }
@media (prefers-reduced-motion: reduce) { .stock-alerts__sk { animation: none; } }
.pay-card--stock { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 300px; }
.pay-card--stock > .pay-table { flex: 1 1 0; min-height: 0; }
.stock-toolbar { width: 100%; display: flex; justify-content: flex-end; }
.stock-toolbar__spacer { flex: 1 1 auto; }
.stock-name__main { display: flex; flex-direction: column; align-items: flex-start; text-align: left; }
.stock-name--link { justify-content: flex-start; }
.stock-name--link:hover b { color: var(--brand-500); }
.stock-name b { font-size: 13px; }
.stock-name span { font-size: 11px; color: var(--text-tertiary); }
.stock-actions { display: flex; gap: 4px; justify-content: flex-end; }
.num { font-variant-numeric: tabular-nums; }
.stock-logs__head { display: flex; gap: 10px; align-items: center; padding: 10px 14px 0; }
.stock-logs__head h2 { margin: 0; font-size: 15px; }
.stock-logs__filter { font-size: 12px; color: var(--text-tertiary); }
.pay-card--stock-logs { display: flex; flex-direction: column; }
.pay-card--stock-logs > .pay-table { max-height: 300px; }
</style>
