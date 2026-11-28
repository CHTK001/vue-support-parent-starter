<!--
  优惠券管理页。

  <p>真实对接 /api/coupon-template/*（模板分页、详情、新建、编辑、删除）与
  /api/coupon/*（发放、用户优惠券分页）。配额、状态、判重等业务规则由后端
  校验，前端只做表单收集与提示；删除属危险操作，确认框取消即返回。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import { computed, onUnmounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import { ReAlert, ReFormItem, ReOption, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReSegmented from "@repo/ui/re-segmented";
import {
  COUPON_STATUSES,
  COUPON_TEMPLATE_STATUSES,
  COUPON_TYPES,
  createCouponTemplate,
  deleteCouponTemplate,
  fetchCouponPage,
  fetchCouponTemplatePage,
  issueCoupon,
  updateCouponTemplate,
  type CouponTemplateDTO,
  type CouponTemplateVO,
  type CouponVO,
} from "../api/paymentApi";
import {
  COUPON_STATUS_TAG,
  ENABLED_STATUS_TAG,
  enumLabel,
  fmtAmount,
  fmtTime,
} from "./payCommon";

const activeTab = ref("templates");
const templateAccessMessage = ref("");
const couponAccessMessage = ref("");
let templateRequest = 0;
let couponRequest = 0;
onUnmounted(() => { templateRequest++; couponRequest++; });

function integerValue(input: string, label: string, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  const text = input.trim();
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label}须为 ${min} 至 ${max} 之间的整数`);
  }
  return value;
}

function permissionMessage(error: unknown): string | null {
  const value = error as { status?: unknown; code?: unknown; response?: { status?: unknown }; message?: unknown } | null;
  const status = Number(value?.status ?? value?.response?.status ?? value?.code);
  if (status === 401) return "登录状态已失效，请重新登录后访问优惠券管理。";
  if (status === 403) return "当前账号无权访问此优惠券功能，请联系管理员确认权限。";
  return null;
}

// ---------- 模板列表 ----------
const templateFilters = reactive({ merchantId: "", name: "", status: "" });
const templateRows = ref<CouponTemplateVO[]>([]);
const templateTotal = ref(0);
const templatePageNo = ref(1);
const templatePageSize = ref(10);
const templateLoading = ref(false);
const templateReady = ref(false);
const templateTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadTemplatePage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<CouponTemplateVO>> {
  const request = ++templateRequest;
  templateLoading.value = true;
  templateReady.value = false;
  templateAccessMessage.value = "";
  try {
    const result = await fetchCouponTemplatePage({
      pageNum: page,
      pageSize,
      merchantId: templateFilters.merchantId.trim() ? integerValue(templateFilters.merchantId, "商户ID") : undefined,
      name: templateFilters.name.trim() || undefined,
      status: templateFilters.status || undefined,
    });
    if (request === templateRequest) {
      templateRows.value = result.data ?? [];
      templateTotal.value = result.total ?? 0;
      templateReady.value = true;
    }
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    if (request === templateRequest) {
      templateAccessMessage.value = permissionMessage(error) ?? (error instanceof Error ? error.message : "加载优惠券模板失败");
    }
    throw error;
  } finally {
    if (request === templateRequest) templateLoading.value = false;
  }
}

async function loadTemplates(page = templatePageNo.value): Promise<void> {
  await templateTable.value?.goto(page, templatePageSize.value);
}

function retryTemplates(): void {
  void loadTemplates();
}

function resetTemplateFilters(): void {
  templateFilters.merchantId = "";
  templateFilters.name = "";
  templateFilters.status = "";
  void loadTemplates(1);
}

// ---------- 模板表单 ----------
const templateDialogVisible = ref(false);
const templateSubmitting = ref(false);
const editingTemplateId = ref<number | null>(null);
const editingIssuedCount = ref(0);
const templateRulesLocked = computed(() => editingTemplateId.value != null && editingIssuedCount.value > 0);
const validityMode = ref("days");
const validityOptions = [{ label: "领取后天数", value: "days" }, { label: "固定时间窗", value: "fixed" }];
const templateErrors = ref<Record<string, string>>({});
const issueError = ref("");
const templateForm = reactive({
  merchantId: "",
  name: "",
  type: "CASH",
  amount: "",
  minOrderAmount: "",
  totalCount: "",
  perUserLimit: "1",
  validDays: "30",
  validStartAt: "",
  validEndAt: "",
  status: "ENABLED",
  remark: "",
});

function resetTemplateForm(): void {
  templateForm.merchantId = "";
  templateForm.name = "";
  templateForm.type = "CASH";
  templateForm.amount = "";
  templateForm.minOrderAmount = "";
  templateForm.totalCount = "";
  templateForm.perUserLimit = "1";
  templateForm.validDays = "30";
  templateForm.validStartAt = "";
  templateForm.validEndAt = "";
  templateForm.status = "ENABLED";
  templateForm.remark = "";
  templateErrors.value = {};
  editingIssuedCount.value = 0;
  validityMode.value = "days";
}

function openCreateTemplate(): void {
  editingTemplateId.value = null;
  resetTemplateForm();
  templateDialogVisible.value = true;
}

function openEditTemplate(row: CouponTemplateVO): void {
  resetTemplateForm();
  editingTemplateId.value = row.id;
  editingIssuedCount.value = row.issuedCount ?? 0;
  templateForm.merchantId = row.merchantId == null ? "" : String(row.merchantId);
  templateForm.name = row.name ?? "";
  templateForm.type = row.type ?? "CASH";
  templateForm.amount = row.amount == null ? "" : String(row.amount);
  templateForm.minOrderAmount = row.minOrderAmount == null ? "" : String(row.minOrderAmount);
  templateForm.totalCount = row.totalCount == null ? "" : String(row.totalCount);
  templateForm.perUserLimit = String(row.perUserLimit != null && row.perUserLimit > 0 ? row.perUserLimit : 1);
  templateForm.validDays = row.validDays == null ? "" : String(row.validDays);
  templateForm.validStartAt = row.validStartAt ? row.validStartAt.slice(0, 19) : "";
  templateForm.validEndAt = row.validEndAt ? row.validEndAt.slice(0, 19) : "";
  validityMode.value = row.validDays ? "days" : "fixed";
  templateForm.status = row.status ?? "ENABLED";
  templateForm.remark = row.remark ?? "";
  templateDialogVisible.value = true;
}

function changeValidityMode(value: string | number | boolean): void {
  if (templateRulesLocked.value) return;
  validityMode.value = String(value);
  templateForm.validDays = "";
  templateForm.validStartAt = "";
  templateForm.validEndAt = "";
  templateErrors.value = {};
}

function buildTemplateDTO(): CouponTemplateDTO {
  return {
    merchantId: integerValue(templateForm.merchantId, "商户ID"),
    name: templateForm.name.trim(),
    type: templateForm.type,
    amount: templateForm.amount.trim(),
    minOrderAmount: templateForm.minOrderAmount.trim() || undefined,
    totalCount: templateForm.totalCount.trim() ? integerValue(templateForm.totalCount, "发放总量", 0, 2147483647) : 0,
    perUserLimit: templateForm.perUserLimit.trim() ? integerValue(templateForm.perUserLimit, "每人限领", 1, 2147483647) : 1,
    validDays: validityMode.value === "days" ? integerValue(templateForm.validDays, "有效天数", 1, 36500) : undefined,
    validStartAt: validityMode.value === "fixed" ? templateForm.validStartAt : undefined,
    validEndAt: validityMode.value === "fixed" ? templateForm.validEndAt : undefined,
    status: templateForm.status,
    remark: templateForm.remark.trim() || undefined,
  };
}

async function submitTemplate(): Promise<void> {
  if (templateSubmitting.value) return;
  const errors: Record<string, string> = {};
  for (const [field, label, min, max] of [
    ["merchantId", "商户ID", 1, Number.MAX_SAFE_INTEGER],
    ["totalCount", "发放总量", 0, 2147483647],
    ["perUserLimit", "每人限领", 1, 2147483647],
    ...(validityMode.value === "days" ? [["validDays", "有效天数", 1, 36500]] : []),
  ] as [keyof typeof templateForm, string, number, number][]) {
    if ((field === "totalCount" || field === "perUserLimit") && !templateForm[field].trim()) continue;
    try { integerValue(templateForm[field], label, min, max); }
    catch (error) { errors[field] = (error as Error).message; }
  }
  if (!templateForm.name.trim()) errors.name = "请填写模板名称";
  if (!templateForm.type) errors.type = "请选择优惠券类型";
  for (const field of ["amount", "minOrderAmount"] as const) {
    const text = templateForm[field].trim();
    if (field === "minOrderAmount" && !text) continue;
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(text) || (field === "amount" && Number(text) <= 0)) {
      errors[field] = field === "amount" ? "优惠金额须大于0，最多两位小数" : "最低订单金额须为非负金额，最多两位小数";
    }
  }
  if (validityMode.value === "fixed") {
    const start = new Date(templateForm.validStartAt).getTime();
    const end = new Date(templateForm.validEndAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) errors.validity = "请填写完整时间窗，开始须早于结束";
    else if (!templateRulesLocked.value && end <= Date.now()) errors.validity = "结束时间须晚于当前时间";
  }
  templateErrors.value = errors;
  if (Object.keys(errors).length) return;
  templateSubmitting.value = true;
  try {
    const body = buildTemplateDTO();
    if (editingTemplateId.value == null) {
      await createCouponTemplate(body);
      ElMessage.success("优惠券模板已创建");
    } else {
      await updateCouponTemplate(editingTemplateId.value, body);
      ElMessage.success("优惠券模板已保存");
    }
    templateDialogVisible.value = false;
    await loadTemplates(editingTemplateId.value == null ? 1 : templatePageNo.value);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存优惠券模板失败");
  } finally {
    templateSubmitting.value = false;
  }
}

async function onDeleteTemplate(row: CouponTemplateVO): Promise<void> {
  if ((row.issuedCount ?? 0) > 0) { ElMessage.warning("模板已发放，不允许删除，可编辑为停用"); return; }
  try {
    await ElMessageBox.confirm(
      `确认删除尚未发放的优惠券模板「${row.name}」？删除后不可恢复。`,
      "删除优惠券模板",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    await deleteCouponTemplate(row.id);
    ElMessage.success("优惠券模板已删除");
    await loadTemplates();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除优惠券模板失败");
  }
}

// ---------- 发券 ----------
const issueVisible = ref(false);
const issueSubmitting = ref(false);
const issueTemplate = ref<CouponTemplateVO | null>(null);
const issueForm = reactive({ userIds: "", operator: "", remark: "" });

function openIssue(row: CouponTemplateVO): void {
  issueTemplate.value = row;
  issueForm.userIds = "";
  issueForm.operator = "";
  issueForm.remark = "";
  issueError.value = "";
  issueVisible.value = true;
}

function parseUserIds(input: string): number[] {
  const entries = input
    .split(/[\s,，;；]+/)
    .filter(Boolean);
  if (!entries.length) throw new Error("请填写至少一个用户ID");
  if (entries.length > 1000) throw new Error("每批最多填写1000个用户ID");
  return [...new Set(entries.map((item) => integerValue(item, "用户ID")))];
}

async function submitIssue(): Promise<void> {
  const template = issueTemplate.value;
  if (!template || issueSubmitting.value) return;
  issueError.value = "";
  let userIds: number[];
  try { userIds = parseUserIds(issueForm.userIds); }
  catch (error) { issueError.value = (error as Error).message; return; }
  issueSubmitting.value = true;
  try {
    const issued = await issueCoupon({
      merchantId: template.merchantId as number,
      templateId: template.id,
      userIds,
      operator: issueForm.operator.trim() || undefined,
      remark: issueForm.remark.trim() || undefined,
    });
    ElMessage.success(`已发放 ${issued.length} 张优惠券`);
    issueVisible.value = false;
    await Promise.all([loadTemplates(), ...(couponReady.value ? [loadCoupons(1)] : [])]);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发放优惠券失败");
  } finally {
    issueSubmitting.value = false;
  }
}

// ---------- 用户优惠券 ----------
const couponFilters = reactive({ merchantId: "", userId: "", status: "", couponNo: "" });
const couponRows = ref<CouponVO[]>([]);
const couponTotal = ref(0);
const couponPageNo = ref(1);
const couponPageSize = ref(10);
const couponLoading = ref(false);
const couponReady = ref(false);
const couponTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadCouponPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<CouponVO>> {
  const request = ++couponRequest;
  couponLoading.value = true;
  couponReady.value = false;
  couponAccessMessage.value = "";
  try {
    const result = await fetchCouponPage({
      pageNum: page,
      pageSize,
      merchantId: couponFilters.merchantId.trim() ? integerValue(couponFilters.merchantId, "商户ID") : undefined,
      userId: couponFilters.userId.trim() ? integerValue(couponFilters.userId, "用户ID") : undefined,
      status: couponFilters.status || undefined,
      couponNo: couponFilters.couponNo.trim() || undefined,
    });
    if (request === couponRequest) {
      couponRows.value = result.data ?? [];
      couponTotal.value = result.total ?? 0;
      couponReady.value = true;
    }
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    if (request === couponRequest) {
      couponAccessMessage.value = permissionMessage(error) ?? (error instanceof Error ? error.message : "加载用户优惠券失败");
    }
    throw error;
  } finally {
    if (request === couponRequest) couponLoading.value = false;
  }
}

async function loadCoupons(page = couponPageNo.value): Promise<void> {
  await couponTable.value?.goto(page, couponPageSize.value);
}

function retryCoupons(): void {
  void loadCoupons();
}

function resetCouponFilters(): void {
  couponFilters.merchantId = "";
  couponFilters.userId = "";
  couponFilters.status = "";
  couponFilters.couponNo = "";
  void loadCoupons(1);
}

</script>

<template>
  <div class="pay-page">
    <div class="pay-card">
      <el-tabs v-model="activeTab">
        <!-- 优惠券模板 -->
        <el-tab-pane label="优惠券模板" name="templates">
          <ReAlert v-if="templateAccessMessage" :title="templateAccessMessage" type="warning" show-icon :closable="false">
            <template #default><ReButton type="primary" :loading="templateLoading" @click="retryTemplates">重新检查</ReButton></template>
          </ReAlert>
          <PaymentSummary scope="模板总数为当前查询结果 · 启用数量仅统计本页" :loading="templateLoading || !templateReady" :items="[
            { label: '匹配模板', value: templateTotal, unit: '个' },
            { label: '本页已启用', value: templateRows.filter((row: CouponTemplateVO) => row.status === 'ENABLED').length, unit: '个', tone: 'brand' },
            { label: '本页已停用', value: templateRows.filter((row: CouponTemplateVO) => row.status === 'DISABLED').length, unit: '个' },
          ]" />
          <nav class="pay-queue" aria-label="优惠券模板状态快捷筛选">
            <button type="button" :aria-pressed="!templateFilters.status" @click="templateFilters.status = ''; loadTemplates(1)">全部模板</button>
            <button v-for="state in COUPON_TEMPLATE_STATUSES" :key="state.value" type="button" :aria-pressed="templateFilters.status === state.value" @click="templateFilters.status = state.value; loadTemplates(1)">{{ state.label }}</button>
          </nav>
          <el-form inline :model="templateFilters" @submit.prevent>
            <ReFormItem label="商户ID">
              <el-input
                v-model="templateFilters.merchantId"
                placeholder="商户ID"
                clearable
                style="width: 130px"
                @keyup.enter="loadTemplates(1)"
              />
            </ReFormItem>
            <ReFormItem label="名称">
              <el-input
                v-model="templateFilters.name"
                placeholder="模板名称"
                clearable
                style="width: 180px"
                @keyup.enter="loadTemplates(1)"
              />
            </ReFormItem>
            <ReFormItem label="状态">
              <el-select v-model="templateFilters.status" placeholder="全部" clearable style="width: 140px">
                <ReOption
                  v-for="item in COUPON_TEMPLATE_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton type="primary" :loading="templateLoading" @click="loadTemplates(1)">查询</ReButton>
              <ReButton @click="resetTemplateFilters">重置</ReButton>
              <ReButton type="primary" plain @click="openCreateTemplate">新建模板</ReButton>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">优惠券模板</span>
            <span class="pay-toolbar-tip">{{ templateReady ? `共 ${templateTotal} 条` : (templateLoading ? '加载中…' : '未取得查询结果') }}</span>
          </div>
          <ReTable
            ref="templateTable"
            :loader="loadTemplatePage"
            :loading="templateLoading"
            v-model:page="templatePageNo"
            v-model:page-size="templatePageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
          >
            <el-table-column prop="name" label="模板名称" min-width="160" show-overflow-tooltip />
            <el-table-column label="类型" width="100">
              <template #default="{ row }">
                <ReTag size="small" :type="row.type === 'CASH' ? 'primary' : 'warning'">
                  {{ row.typeDesc ?? enumLabel(COUPON_TYPES, row.type) }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column label="优惠金额" width="110" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.amount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="最低订单额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.minOrderAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="发放/总量" width="110" align="right">
              <template #default="{ row }">
                {{ row.issuedCount ?? 0 }} / {{ row.totalCount ? row.totalCount : "不限" }}
              </template>
            </el-table-column>
            <el-table-column label="每人限领" width="90" align="right">
              <template #default="{ row }">{{ row.perUserLimit > 0 ? row.perUserLimit : 1 }}</template>
            </el-table-column>
            <el-table-column label="有效期" min-width="210" show-overflow-tooltip>
              <template #default="{ row }">
                <template v-if="row.validStartAt && row.validEndAt">
                  {{ fmtTime(row.validStartAt) }} ~ {{ fmtTime(row.validEndAt) }}
                </template>
                <template v-else-if="row.validDays">领取后 {{ row.validDays }} 天有效</template>
                <template v-else>-</template>
              </template>
            </el-table-column>
            <el-table-column label="商户" width="90">
              <template #default="{ row }">{{ row.merchantId ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <ReTag :type="ENABLED_STATUS_TAG[row.status] ?? 'info'" size="small">
                  {{ enumLabel(COUPON_TEMPLATE_STATUSES, row.status) }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column label="创建时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="190" fixed="right">
              <template #default="{ row }">
                <ReButton layout="square" icon="EditPen" tip="编辑" :aria-label="`编辑模板${row.name}`" @click="openEditTemplate(row)" />
                <ReButton
                  layout="square"
                  type="primary"
                  icon="Present"
                  tip="发券"
                  :aria-label="`向用户发放${row.name}`"
                  :disabled="row.status !== 'ENABLED' || row.merchantId == null || (row.totalCount > 0 && row.issuedCount >= row.totalCount)"
                  @click="openIssue(row)"
                />
                <ReButton layout="square" type="danger" icon="Delete" :tip="row.issuedCount > 0 ? '已发放，请编辑为停用' : '删除'" :aria-label="`删除模板${row.name}`" :disabled="row.issuedCount > 0" @click="onDeleteTemplate(row)" />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">{{ templateAccessMessage ? '查询失败，请重新检查' : (templateLoading ? '正在加载模板…' : '暂无优惠券模板') }}</div>
            </template>
          </ReTable>
        </el-tab-pane>

        <!-- 用户优惠券 -->
        <el-tab-pane label="用户优惠券" name="coupons" lazy>
          <ReAlert v-if="couponAccessMessage" :title="couponAccessMessage" type="warning" show-icon :closable="false">
            <template #default><ReButton type="primary" :loading="couponLoading" @click="retryCoupons">重新检查</ReButton></template>
          </ReAlert>
          <PaymentSummary scope="优惠券总数为当前查询结果 · 状态计数仅统计本页" :loading="couponLoading || !couponReady" :items="[
            { label: '匹配优惠券', value: couponTotal, unit: '张' },
            { label: '本页未使用', value: couponRows.filter((row: CouponVO) => row.status === 'UNUSED').length, unit: '张', tone: 'brand' },
            { label: '本页已使用', value: couponRows.filter((row: CouponVO) => row.status === 'USED').length, unit: '张', tone: 'success' },
            { label: '本页已过期', value: couponRows.filter((row: CouponVO) => row.status === 'EXPIRED').length, unit: '张' },
          ]" />
          <nav class="pay-queue" aria-label="用户优惠券状态快捷筛选">
            <button type="button" :aria-pressed="!couponFilters.status" @click="couponFilters.status = ''; loadCoupons(1)">全部优惠券</button>
            <button v-for="state in COUPON_STATUSES" :key="state.value" type="button" :aria-pressed="couponFilters.status === state.value" @click="couponFilters.status = state.value; loadCoupons(1)">{{ state.label }}</button>
          </nav>
          <el-form inline :model="couponFilters" @submit.prevent>
            <ReFormItem label="商户ID">
              <el-input
                v-model="couponFilters.merchantId"
                placeholder="商户ID"
                clearable
                style="width: 130px"
                @keyup.enter="loadCoupons(1)"
              />
            </ReFormItem>
            <ReFormItem label="用户ID">
              <el-input
                v-model="couponFilters.userId"
                placeholder="用户ID"
                clearable
                style="width: 130px"
                @keyup.enter="loadCoupons(1)"
              />
            </ReFormItem>
            <ReFormItem label="券号">
              <el-input
                v-model="couponFilters.couponNo"
                placeholder="优惠券号"
                clearable
                style="width: 190px"
                @keyup.enter="loadCoupons(1)"
              />
            </ReFormItem>
            <ReFormItem label="状态">
              <el-select v-model="couponFilters.status" placeholder="全部" clearable style="width: 140px">
                <ReOption
                  v-for="item in COUPON_STATUSES"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </ReFormItem>
            <div class="pay-filter-actions">
              <ReButton type="primary" :loading="couponLoading" @click="loadCoupons(1)">查询</ReButton>
              <ReButton @click="resetCouponFilters">重置</ReButton>
            </div>
          </el-form>

          <div class="pay-toolbar">
            <span class="pay-toolbar-title">用户优惠券</span>
            <span class="pay-toolbar-tip">{{ couponReady ? `共 ${couponTotal} 条` : (couponLoading ? '加载中…' : '未取得查询结果') }}</span>
          </div>
          <ReTable
            ref="couponTable"
            :loader="loadCouponPage"
            :loading="couponLoading"
            v-model:page="couponPageNo"
            v-model:page-size="couponPageSize"
            :page-sizes="[10, 20, 50]"
            engine="element"
            class="pay-table"
            :toolbar="false"
            :layout-table="{ fill: false, minHeight: 0 }"
            :config="{ selection: { enable: false } }"
          >
            <el-table-column label="券号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pay-no">{{ row.couponNo }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="name" label="券名称" min-width="150" show-overflow-tooltip />
            <el-table-column label="类型" width="100">
              <template #default="{ row }">
                {{ row.typeDesc ?? enumLabel(COUPON_TYPES, row.type) }}
              </template>
            </el-table-column>
            <el-table-column label="优惠金额" width="110" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.amount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="最低订单额" width="120" align="right">
              <template #default="{ row }">
                <span class="pay-amount">{{ fmtAmount(row.minOrderAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="商户" width="90">
              <template #default="{ row }">{{ row.merchantId ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="用户" width="90">
              <template #default="{ row }">{{ row.userId ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <ReTag :type="COUPON_STATUS_TAG[row.status] ?? 'info'" size="small">
                  {{ row.statusDesc ?? enumLabel(COUPON_STATUSES, row.status) }}
                </ReTag>
              </template>
            </el-table-column>
            <el-table-column label="关联订单" min-width="180" show-overflow-tooltip>
              <template #default="{ row }">{{ row.orderNo ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="过期时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.expireAt) }}</template>
            </el-table-column>
            <el-table-column label="使用时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.usedAt) }}</template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">{{ couponAccessMessage ? '查询失败，请重新检查' : (couponLoading ? '正在加载优惠券…' : '暂无用户优惠券') }}</div>
            </template>
          </ReTable>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 模板新建/编辑 -->
    <ReDialog
      v-model="templateDialogVisible"
      :title="editingTemplateId == null ? '新建优惠券模板' : '编辑优惠券模板'"
      width="640px"
      destroy-on-close
      :close-on-click-modal="!templateSubmitting"
      :close-on-press-escape="!templateSubmitting"
      :show-close="!templateSubmitting"
    >
      <ReAlert v-if="templateRulesLocked" title="此模板已发放，仅可修改名称、备注和启停状态。" type="info" :closable="false" show-icon />
      <el-form :model="templateForm" :disabled="templateSubmitting" label-width="140px" @submit.prevent="submitTemplate">
        <ReFormItem label="商户ID" required :error="templateErrors.merchantId">
          <el-input v-model="templateForm.merchantId" inputmode="numeric" placeholder="所属商户ID" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.merchantId" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="模板名称" required :error="templateErrors.name">
          <el-input v-model="templateForm.name" placeholder="如：双十一满减券" :aria-invalid="!!templateErrors.name" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="优惠券类型" required :error="templateErrors.type">
          <el-select v-model="templateForm.type" :disabled="templateRulesLocked" style="width: 220px">
            <ReOption
              v-for="item in COUPON_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="优惠金额" required :error="templateErrors.amount">
          <el-input v-model="templateForm.amount" inputmode="decimal" placeholder="如 10.00" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.amount" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="最低订单金额" :error="templateErrors.minOrderAmount">
          <el-input v-model="templateForm.minOrderAmount" inputmode="decimal" placeholder="使用门槛" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.minOrderAmount" style="width: 220px">
            <template #suffix><el-tooltip content="留空表示无最低订单金额限制。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="最低订单金额说明"><el-icon aria-hidden="true"><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="发放总量" :error="templateErrors.totalCount">
          <el-input v-model="templateForm.totalCount" inputmode="numeric" placeholder="总量" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.totalCount" style="width: 220px">
            <template #suffix><el-tooltip content="留空或0表示不限总量；已发放数量仍会累计。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="发放总量说明"><el-icon aria-hidden="true"><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="每人限领" :error="templateErrors.perUserLimit">
          <el-input v-model="templateForm.perUserLimit" inputmode="numeric" placeholder="默认1张" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.perUserLimit" style="width: 220px">
            <template #suffix><el-tooltip content="正整数，留空按每人限领1张；已过期或已使用的历史发放同样计入限领。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="每人限领说明"><el-icon aria-hidden="true"><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="有效期方式" required>
          <ReSegmented :model-value="validityMode" :options="validityOptions" :disabled="templateRulesLocked || templateSubmitting" aria-label="优惠券有效期方式" @change="changeValidityMode" />
        </ReFormItem>
        <ReFormItem v-if="validityMode === 'days'" label="领取后有效天数" required :error="templateErrors.validDays">
          <el-input v-model="templateForm.validDays" inputmode="numeric" placeholder="1至36500天" :disabled="templateRulesLocked" :aria-invalid="!!templateErrors.validDays" style="width: 220px" />
        </ReFormItem>
        <ReFormItem v-else label="固定有效期" required :error="templateErrors.validity">
          <ReDatePicker
            v-model="templateForm.validStartAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="开始时间"
            :disabled="templateRulesLocked"
            style="width: 180px"
          />
          <span style="margin: 0 4px">~</span>
          <ReDatePicker
            v-model="templateForm.validEndAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="结束时间"
            :disabled="templateRulesLocked"
            style="width: 180px"
          />
        </ReFormItem>
        <ReFormItem label="状态">
          <ReSegmented v-model="templateForm.status" :options="COUPON_TEMPLATE_STATUSES" :disabled="templateSubmitting" aria-label="优惠券模板状态" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="templateForm.remark" type="textarea" :rows="2" style="width: 320px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="templateSubmitting" @click="templateDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="templateSubmitting" @click="submitTemplate">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 发券 -->
    <ReDialog v-model="issueVisible" title="发放优惠券" width="560px" destroy-on-close :close-on-click-modal="!issueSubmitting" :close-on-press-escape="!issueSubmitting" :show-close="!issueSubmitting">
      <ReDescriptions v-if="issueTemplate" :column="2" border size="small" class="pay-desc">
        <ReDescriptionsItem label="模板">{{ issueTemplate.name }}</ReDescriptionsItem>
        <ReDescriptionsItem label="优惠金额">{{ fmtAmount(issueTemplate.amount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户">{{ issueTemplate.merchantId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="剩余数量">
          {{ issueTemplate.totalCount ? Math.max(issueTemplate.totalCount - (issueTemplate.issuedCount ?? 0), 0) : "不限" }}
        </ReDescriptionsItem>
      </ReDescriptions>
      <el-form :model="issueForm" :disabled="issueSubmitting" label-width="100px" @submit.prevent="submitIssue">
        <ReFormItem label="用户ID" required :error="issueError">
          <el-input
            v-model="issueForm.userIds"
            type="textarea"
            :rows="2"
            placeholder="多个用户ID用逗号或空格分隔，如 1,2,3"
            :aria-invalid="!!issueError"
          />
        </ReFormItem>
        <ReFormItem label="操作人">
          <el-input v-model="issueForm.operator" placeholder="操作人" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="issueForm.remark" placeholder="备注" style="width: 320px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="issueSubmitting" @click="issueVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="issueSubmitting" @click="submitIssue">确认发放</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
