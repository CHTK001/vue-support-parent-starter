<!-- 销售商管理：复用商户真实台账，销售商扩展字段落在 remark（JSON），不新建冲突实体。 -->
<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams, type ReTableSearchConfig } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import PayTableState from "../components/PayTableState.vue";
import {
  createMerchant, deleteMerchant, fetchMerchantPage, operateMerchant, updateMerchant,
  type MerchantDTO, type MerchantVO,
} from "../api/paymentApi";
import { MERCHANT_STATUS_TAG, displayName, fmtTime } from "./payCommon";
import { collectAll, downloadCsv, stampSuffix } from "./payExport";
import { useSearchUrlSync } from "./useSearchUrlSync";

interface SellerExtra { location?: string; businessHours?: string; qualification?: string }
function extraOf(remark: string | null | undefined): SellerExtra {
  try { const parsed = JSON.parse(remark || "{}"); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; }
}

const searchModel = ref<Record<string, unknown>>({ keyword: "", status: "" });
// 筛选条件与 URL 同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(searchModel);
/** 状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const STATUS_OPTIONS = [
  { label: "全部", value: "" },
  { label: "启用", value: "1" },
  { label: "停用", value: "0" },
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
  searchModel.value.status = "";
  void reload(1);
}

const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "keyword", label: "关键词", type: "input", placeholder: "销售商名称 / 编号" },
  ],
};
/** 销售商列定义与原 element 子列逐列对齐（服务端分页 loader 供数） */
const sellerColumns: ReTableColumn[] = [
  { prop: "merchantName", label: "销售商", slot: "seller", minWidth: 200 },
  { prop: "location", label: "地点", slot: "location", minWidth: 160 },
  { prop: "contactName", label: "负责人", slot: "contactName", width: 110 },
  { prop: "contact", label: "联系方式", slot: "contact", width: 170 },
  { prop: "qualification", label: "资质证书", slot: "qualification", minWidth: 150 },
  { prop: "businessHours", label: "营业时间", slot: "businessHours", width: 140 },
  { prop: "status", label: "状态", slot: "status", width: 100 },
  { prop: "createdAt", label: "创建时间", slot: "createdAt", width: 160 },
  { prop: "actions", label: "操作", slot: "actions", width: 150, fixed: "right" },
];

const rows = ref<MerchantVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const table = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function load({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<MerchantVO>> {
  loading.value = true; loadError.value = "";
  try {
    const keyword = String(searchModel.value.keyword ?? "").trim() || undefined;
    const result = await fetchMerchantPage({ page, size: size || pageSize.value, merchantName: keyword });
    let list = result.data ?? [];
    const status = String(searchModel.value.status ?? "");
    if (status) list = list.filter((row) => String(row.status) === status);
    rows.value = list; total.value = result.total ?? 0;
    return { data: list, total: total.value };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载销售商失败";
    rows.value = []; total.value = 0; return { data: [], total: 0 };
  } finally { bootstrapped.value = true; loading.value = false; }
}
async function reload(page = pageNo.value): Promise<void> { await table.value?.goto(page, pageSize.value); }

/** 导出当前筛选下的全部销售商（分页拉全量；状态筛选与列表同口径在前端过滤） */
const exporting = ref(false);
async function exportSellers(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const keyword = String(searchModel.value.keyword ?? "").trim() || undefined;
    const status = String(searchModel.value.status ?? "");
    const { rows: all, truncated } = await collectAll<MerchantVO>((page, size) =>
      fetchMerchantPage({ page, size, merchantName: keyword }),
    );
    const filtered = status ? all.filter((row) => String(row.status) === status) : all;
    if (!filtered.length) {
      ElMessage.warning("当前筛选没有可导出的销售商");
      return;
    }
    downloadCsv(
      `销售商-${stampSuffix()}`,
      [
        { title: "销售商", value: (r) => r.merchantName },
        { title: "编号", value: (r) => r.merchantNo ?? "" },
        { title: "地点", value: (r) => extraOf(r.remark).location || "" },
        { title: "负责人", value: (r) => displayName(r.contactName, "负责人信息不可用") },
        { title: "联系方式", value: (r) => r.contactPhone || r.contactEmail || "" },
        { title: "资质证书", value: (r) => r.businessLicense || extraOf(r.remark).qualification || "" },
        { title: "营业时间", value: (r) => extraOf(r.remark).businessHours || "" },
        { title: "状态", value: (r) => r.statusDesc || (r.status === 1 ? "启用" : "停用") },
        { title: "创建时间", value: (r) => fmtTime(r.createdAt) },
      ],
      filtered,
    );
    if (truncated) ElMessage.warning("数据量超过 5000 条，导出已截断");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出销售商失败");
  } finally {
    exporting.value = false;
  }
}

const dialogVisible = ref(false); const submitting = ref(false); const editingId = ref<number | null>(null);
/** 正在启停/删除的销售商 id：同一时刻只允许一行写操作在途。 */
const busyId = ref<number | null>(null);
const form = reactive({
  merchantName: "", merchantNo: "", contactName: "", contactPhone: "", contactEmail: "",
  businessLicense: "", legalPerson: "", location: "", businessHours: "", qualification: "", remark: "",
});
function reset(): void {
  Object.assign(form, { merchantName: "", merchantNo: "", contactName: "", contactPhone: "", contactEmail: "", businessLicense: "", legalPerson: "", location: "", businessHours: "", qualification: "", remark: "" });
}
function openCreate(): void { editingId.value = null; reset(); dialogVisible.value = true; }
function openEdit(row: MerchantVO): void {
  editingId.value = row.id; reset();
  const extra = extraOf(row.remark);
  Object.assign(form, {
    merchantName: row.merchantName ?? "", merchantNo: row.merchantNo ?? "", contactName: row.contactName ?? "",
    contactPhone: row.contactPhone ?? "", contactEmail: row.contactEmail ?? "", businessLicense: row.businessLicense ?? "",
    legalPerson: row.legalPerson ?? "", location: extra.location ?? "", businessHours: extra.businessHours ?? "",
    qualification: extra.qualification ?? "", remark: row.remark ?? "",
  });
  dialogVisible.value = true;
}
async function submit(): Promise<void> {
  if (submitting.value) return;
  if (!form.merchantName.trim()) { ElMessage.warning("请输入销售商名称"); return; }
  const extra: SellerExtra = { location: form.location.trim(), businessHours: form.businessHours.trim(), qualification: form.qualification.trim() };
  const body: MerchantDTO = {
    merchantName: form.merchantName.trim(), contactName: form.contactName.trim() || undefined,
    contactPhone: form.contactPhone.trim() || undefined, contactEmail: form.contactEmail.trim() || undefined,
    businessLicense: form.businessLicense.trim() || undefined, legalPerson: form.legalPerson.trim() || undefined,
    remark: JSON.stringify(extra),
  };
  submitting.value = true;
  try {
    if (editingId.value == null) await createMerchant(body); else await updateMerchant(editingId.value, body);
    ElMessage.success("已保存"); dialogVisible.value = false; await reload(pageNo.value);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "保存失败"); } finally { submitting.value = false; }
}
async function toggle(row: MerchantVO): Promise<void> {
  if (busyId.value !== null) return;
  busyId.value = row.id;
  try {
    await operateMerchant(row.id, row.status === 1 ? "deactivate" : "activate");
    ElMessage.success(row.status === 1 ? "已停用" : "已启用"); await reload(pageNo.value);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "操作失败"); } finally { busyId.value = null; }
}
async function remove(row: MerchantVO): Promise<void> {
  if (busyId.value !== null) return;
  try { await ElMessageBox.confirm(`确认删除销售商「${row.merchantName}」？`, "删除确认", { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }); } catch { return; }
  if (busyId.value !== null) return;
  busyId.value = row.id;
  try { await deleteMerchant(row.id); ElMessage.success("已删除"); await reload(pageNo.value); } catch (error) { ElMessage.error(error instanceof Error ? error.message : "删除失败"); } finally { busyId.value = null; }
}
onMounted(() => { void reload(1); });
</script>

<template>
  <div class="pay-page pay-page--sellers">
    <div class="pay-card pay-card--sellers">
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="reload(1)">
        <ReTable ref="table" table-id="payment-sellers" class="pay-table" :loader="load" :columns="sellerColumns" :loading="loading"
          v-model:page="pageNo" v-model:page-size="pageSize" :page-sizes="[10,20,50]" row-key="id"
          :toolbar="true" :search="SEARCH" v-model:search-model="searchModel" :search-default-collapsed="false"
          :layout-table="{ fill: true }" :config="{ selection: { enable: false } }" @search="reload(1)" @search-reset="onSearchReset">
          <!-- 状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="statusFilter"
              :options="STATUS_OPTIONS"
              aria-label="销售商状态快捷筛选"
              @change="onStatusChange"
            />
          </template>
          <template #toolbar>
            <div class="seller-toolbar"><span class="seller-toolbar__spacer" /><ReButton layout="square" :loading="exporting" icon="Download" tip="导出当前筛选的全部销售商（CSV）" aria-label="导出销售商 CSV" @click="exportSellers" /><el-tooltip placement="top" content="销售商即商户台账；商品页「关联商户」支持多选销售商"><ReButton type="primary" icon="Plus" tip="新增销售商（销售商即商户台账）" aria-label="新增销售商" @click="openCreate">新增销售商</ReButton></el-tooltip></div>
          </template>
          <template #col-seller="{ row }"><b>{{ (row as unknown as MerchantVO).merchantName }}</b><div class="seller-no">{{ (row as unknown as MerchantVO).merchantNo || "—" }}</div></template>
          <template #col-location="{ row }">{{ extraOf((row as unknown as MerchantVO).remark).location || "-" }}</template>
          <template #col-contactName="{ row }">{{ displayName((row as unknown as MerchantVO).contactName, "负责人信息不可用") }}</template>
          <template #col-contact="{ row }">{{ (row as unknown as MerchantVO).contactPhone || (row as unknown as MerchantVO).contactEmail || "-" }}</template>
          <template #col-qualification="{ row }">{{ (row as unknown as MerchantVO).businessLicense || extraOf((row as unknown as MerchantVO).remark).qualification || "-" }}</template>
          <template #col-businessHours="{ row }">{{ extraOf((row as unknown as MerchantVO).remark).businessHours || "-" }}</template>
          <template #col-status="{ row }"><ReTag :type="MERCHANT_STATUS_TAG[(row as unknown as MerchantVO).status] || 'info'" size="small">{{ (row as unknown as MerchantVO).statusDesc || ((row as unknown as MerchantVO).status === 1 ? "启用" : "停用") }}</ReTag></template>
          <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as MerchantVO).createdAt) }}</template>
          <template #col-actions="{ row }">
            <div class="seller-actions">
              <ReButton layout="square" icon="EditPen" tip="编辑" aria-label="编辑" :loading="busyId === (row as unknown as MerchantVO).id" :disabled="busyId !== null" @click="openEdit(row as unknown as MerchantVO)" />
              <ReButton layout="square" :type="(row as unknown as MerchantVO).status === 1 ? 'warning' : 'success'" :icon="(row as unknown as MerchantVO).status === 1 ? 'SwitchButton' : 'CircleCheck'" :tip="(row as unknown as MerchantVO).status === 1 ? '停用' : '启用'" :aria-label="(row as unknown as MerchantVO).status === 1 ? '停用' : '启用'" :loading="busyId === (row as unknown as MerchantVO).id" :disabled="busyId !== null" @click="toggle(row as unknown as MerchantVO)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除" aria-label="删除" :loading="busyId === (row as unknown as MerchantVO).id" :disabled="busyId !== null" @click="remove(row as unknown as MerchantVO)" />
            </div>
          </template>
        </ReTable>
      </PayTableState>
    </div>

    <el-dialog v-model="dialogVisible" title="销售商" width="640px" destroy-on-close>
      <el-form :model="form" label-width="96px" :disabled="submitting">
        <el-form-item label="名称" required><el-input v-model="form.merchantName" placeholder="请输入销售商名称" maxlength="100" /></el-form-item>
        <el-form-item label="编号"><el-input v-model="form.merchantNo" placeholder="请输入销售商编号" maxlength="64" /></el-form-item>
        <el-form-item label="地点"><el-input v-model="form.location" placeholder="请输入经营地点" maxlength="200" /></el-form-item>
        <el-form-item label="负责人"><el-input v-model="form.contactName" placeholder="请输入负责人姓名" maxlength="50" /></el-form-item>
        <el-form-item label="联系电话"><el-input v-model="form.contactPhone" placeholder="请输入联系电话" maxlength="30" /></el-form-item>
        <el-form-item label="邮箱"><el-input v-model="form.contactEmail" placeholder="请输入邮箱地址" maxlength="100" /></el-form-item>
        <el-form-item label="资质证书"><el-input v-model="form.businessLicense" placeholder="请输入资质证书编号或说明" maxlength="200" /></el-form-item>
        <el-form-item label="营业时间"><el-input v-model="form.businessHours" placeholder="如 09:00-18:00" maxlength="100" /></el-form-item>
        <el-form-item label="补充资质"><el-input v-model="form.qualification" placeholder="请输入补充资质说明" maxlength="500" /></el-form-item>
        <el-form-item label="法人"><el-input v-model="form.legalPerson" placeholder="请输入法人姓名" maxlength="50" /></el-form-item>
      </el-form>
      <template #footer><ReButton :disabled="submitting" @click="dialogVisible = false">取消</ReButton><ReButton type="primary" :loading="submitting" :disabled="submitting" @click="submit">保存</ReButton></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.pay-page--sellers { height: 100%; min-height: 0; }
.pay-card--sellers { display: flex; flex: 1 1 0; flex-direction: column; min-height: 0; }
.pay-card--sellers > .pay-table { flex: 1 1 0; min-height: 0; }
.seller-toolbar { display: flex; gap: 12px; align-items: center; width: 100%; justify-content: flex-end; }
.seller-toolbar__spacer { flex: 1 1 auto; }
.seller-tip { font-size: 12px; color: var(--text-tertiary); }
.seller-no { font-size: 11px; color: var(--text-tertiary); }
.seller-actions { display: flex; gap: 4px; justify-content: flex-end; }
</style>
