<!--
  优惠券管理页。

  <p>真实对接 /api/coupon-template/*（模板分页、详情、新建、编辑、删除）与
  /api/coupon/*（发放、用户优惠券分页）。配额、状态、判重等业务规则由后端
  校验，前端只做表单收集与提示；删除属危险操作，确认框取消即返回。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import { ReAlert, ReFormItem, ReOption, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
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
const templateTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadTemplatePage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<CouponTemplateVO>> {
  templateLoading.value = true;
  try {
    const result = await fetchCouponTemplatePage({
      pageNum: page,
      pageSize,
      merchantId: templateFilters.merchantId ? Number(templateFilters.merchantId) : undefined,
      name: templateFilters.name.trim() || undefined,
      status: templateFilters.status || undefined,
    });
    templateAccessMessage.value = "";
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    const denied = permissionMessage(error);
    if (denied) templateAccessMessage.value = denied;
    else ElMessage.error(error instanceof Error ? error.message : "加载优惠券模板失败");
    return { data: [], total: 0 };
  } finally {
    templateLoading.value = false;
  }
}

function onTemplatesLoaded(result: RePageResult<CouponTemplateVO>): void {
  templateRows.value = result.data ?? result.records ?? [];
  templateTotal.value = result.total ?? 0;
}

async function loadTemplates(page = templatePageNo.value): Promise<void> {
  await templateTable.value?.goto(page, templatePageSize.value);
}

function retryTemplates(): void {
  templateAccessMessage.value = "";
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
const templateForm = reactive({
  merchantId: "",
  name: "",
  type: "CASH",
  amount: "",
  minOrderAmount: "",
  totalCount: "",
  perUserLimit: "",
  validDays: "",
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
  templateForm.perUserLimit = "";
  templateForm.validDays = "";
  templateForm.validStartAt = "";
  templateForm.validEndAt = "";
  templateForm.status = "ENABLED";
  templateForm.remark = "";
}

function openCreateTemplate(): void {
  editingTemplateId.value = null;
  resetTemplateForm();
  templateDialogVisible.value = true;
}

function openEditTemplate(row: CouponTemplateVO): void {
  editingTemplateId.value = row.id;
  templateForm.merchantId = row.merchantId == null ? "" : String(row.merchantId);
  templateForm.name = row.name ?? "";
  templateForm.type = row.type ?? "CASH";
  templateForm.amount = row.amount == null ? "" : String(row.amount);
  templateForm.minOrderAmount = row.minOrderAmount == null ? "" : String(row.minOrderAmount);
  templateForm.totalCount = row.totalCount == null ? "" : String(row.totalCount);
  templateForm.perUserLimit = row.perUserLimit == null ? "" : String(row.perUserLimit);
  templateForm.validDays = row.validDays == null ? "" : String(row.validDays);
  templateForm.validStartAt = row.validStartAt ? row.validStartAt.slice(0, 19) : "";
  templateForm.validEndAt = row.validEndAt ? row.validEndAt.slice(0, 19) : "";
  templateForm.status = row.status ?? "ENABLED";
  templateForm.remark = row.remark ?? "";
  templateDialogVisible.value = true;
}

function buildTemplateDTO(): CouponTemplateDTO {
  return {
    merchantId: templateForm.merchantId ? Number(templateForm.merchantId) : undefined,
    name: templateForm.name.trim(),
    type: templateForm.type,
    amount: templateForm.amount.trim(),
    minOrderAmount: templateForm.minOrderAmount.trim() || undefined,
    totalCount: templateForm.totalCount ? Number(templateForm.totalCount) : undefined,
    perUserLimit: templateForm.perUserLimit ? Number(templateForm.perUserLimit) : undefined,
    validDays: templateForm.validDays ? Number(templateForm.validDays) : undefined,
    validStartAt: templateForm.validStartAt || undefined,
    validEndAt: templateForm.validEndAt || undefined,
    status: templateForm.status,
    remark: templateForm.remark.trim() || undefined,
  };
}

async function submitTemplate(): Promise<void> {
  if (!templateForm.name.trim()) {
    ElMessage.warning("请填写模板名称");
    return;
  }
  if (!templateForm.type) {
    ElMessage.warning("请选择优惠券类型");
    return;
  }
  const amount = Number(templateForm.amount);
  if (!templateForm.amount.trim() || Number.isNaN(amount) || amount <= 0) {
    ElMessage.warning("请填写大于 0 的优惠金额");
    return;
  }
  if (!templateForm.validDays && !(templateForm.validStartAt && templateForm.validEndAt)) {
    ElMessage.warning("请填写「领取后有效天数」或「固定有效期」二选一");
    return;
  }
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
  try {
    await ElMessageBox.confirm(
      `确认删除优惠券模板「${row.name}」？已发放的优惠券不受影响，但模板删除后不可恢复。`,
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
const issueForm = reactive({ userIds: "", operator: "admin", remark: "" });

function openIssue(row: CouponTemplateVO): void {
  issueTemplate.value = row;
  issueForm.userIds = "";
  issueForm.operator = "admin";
  issueForm.remark = "";
  issueVisible.value = true;
}

function parseUserIds(input: string): number[] {
  return input
    .split(/[\s,，;；]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map((item) => Number(item))
    .filter((value) => Number.isFinite(value) && value > 0);
}

async function submitIssue(): Promise<void> {
  const template = issueTemplate.value;
  if (!template) return;
  const userIds = parseUserIds(issueForm.userIds);
  if (userIds.length === 0) {
    ElMessage.warning("请填写至少一个有效的用户ID（数字，逗号或空格分隔）");
    return;
  }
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
    if (activeTab.value === "coupons") await loadCoupons(1);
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
const couponTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadCouponPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<CouponVO>> {
  couponLoading.value = true;
  try {
    const result = await fetchCouponPage({
      pageNum: page,
      pageSize,
      merchantId: couponFilters.merchantId ? Number(couponFilters.merchantId) : undefined,
      userId: couponFilters.userId ? Number(couponFilters.userId) : undefined,
      status: couponFilters.status || undefined,
      couponNo: couponFilters.couponNo.trim() || undefined,
    });
    couponAccessMessage.value = "";
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    const denied = permissionMessage(error);
    if (denied) couponAccessMessage.value = denied;
    else ElMessage.error(error instanceof Error ? error.message : "加载用户优惠券失败");
    return { data: [], total: 0 };
  } finally {
    couponLoading.value = false;
  }
}

function onCouponsLoaded(result: RePageResult<CouponVO>): void {
  couponRows.value = result.data ?? result.records ?? [];
  couponTotal.value = result.total ?? 0;
}

async function loadCoupons(page = couponPageNo.value): Promise<void> {
  await couponTable.value?.goto(page, couponPageSize.value);
}

function retryCoupons(): void {
  couponAccessMessage.value = "";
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
            <template #default><ReButton type="primary" @click="retryTemplates">重新检查</ReButton></template>
          </ReAlert>
          <template v-else>
          <PaymentSummary scope="模板总数为当前查询结果 · 启用数量仅统计本页" :loading="templateLoading" :items="[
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
            <span class="pay-toolbar-tip">共 {{ templateTotal }} 条</span>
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
            @load="onTemplatesLoaded"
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
              <template #default="{ row }">{{ row.perUserLimit ?? "不限" }}</template>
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
                <ReButton layout="square" icon="EditPen" tip="编辑" @click="openEditTemplate(row)" />
                <ReButton
                  layout="square"
                  type="primary"
                  icon="Present"
                  tip="发券"
                  :disabled="row.status !== 'ENABLED' || row.merchantId == null"
                  @click="openIssue(row)"
                />
                <ReButton layout="square" type="danger" icon="Delete" tip="删除" @click="onDeleteTemplate(row)" />
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无优惠券模板</div>
            </template>
          </ReTable>
          </template>
        </el-tab-pane>

        <!-- 用户优惠券 -->
        <el-tab-pane label="用户优惠券" name="coupons" lazy>
          <ReAlert v-if="couponAccessMessage" :title="couponAccessMessage" type="warning" show-icon :closable="false">
            <template #default><ReButton type="primary" @click="retryCoupons">重新检查</ReButton></template>
          </ReAlert>
          <template v-else>
          <PaymentSummary scope="优惠券总数为当前查询结果 · 状态计数仅统计本页" :loading="couponLoading" :items="[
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
            <span class="pay-toolbar-tip">共 {{ couponTotal }} 条</span>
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
            @load="onCouponsLoaded"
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
              <div class="pay-empty">暂无用户优惠券</div>
            </template>
          </ReTable>
          </template>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 模板新建/编辑 -->
    <ReDialog
      v-model="templateDialogVisible"
      :title="editingTemplateId == null ? '新建优惠券模板' : '编辑优惠券模板'"
      width="640px"
      destroy-on-close
    >
      <el-form label-width="140px">
        <ReFormItem label="商户ID">
          <el-input v-model="templateForm.merchantId" placeholder="留空表示平台通用" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="模板名称" required>
          <el-input v-model="templateForm.name" placeholder="如：双十一满减券" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="优惠券类型" required>
          <el-select v-model="templateForm.type" style="width: 220px">
            <ReOption
              v-for="item in COUPON_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="优惠金额" required>
          <el-input v-model="templateForm.amount" placeholder="如 10.00" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="最低订单金额">
          <el-input v-model="templateForm.minOrderAmount" placeholder="满减门槛，留空表示无门槛" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="发放总量">
          <el-input v-model="templateForm.totalCount" placeholder="留空或 0 表示不限" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="每人限领">
          <el-input v-model="templateForm.perUserLimit" placeholder="留空表示不限" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="领取后有效天数">
          <el-input v-model="templateForm.validDays" placeholder="与固定有效期二选一" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="固定有效期">
          <ReDatePicker
            v-model="templateForm.validStartAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="开始时间"
            style="width: 180px"
          />
          <span style="margin: 0 4px">~</span>
          <ReDatePicker
            v-model="templateForm.validEndAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="结束时间"
            style="width: 180px"
          />
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="templateForm.status" style="width: 220px">
            <ReOption
              v-for="item in COUPON_TEMPLATE_STATUSES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="templateForm.remark" type="textarea" :rows="2" style="width: 320px" />
        </ReFormItem>
      </el-form>
      <div class="pay-form-tip">
        发放总量、每人限领、有效期等配额由后端校验；已发放数量受总量约束。
      </div>
      <template #footer>
        <ReButton @click="templateDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="templateSubmitting" @click="submitTemplate">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 发券 -->
    <ReDialog v-model="issueVisible" title="发放优惠券" width="560px" destroy-on-close>
      <ReDescriptions v-if="issueTemplate" :column="2" border size="small" class="pay-desc">
        <ReDescriptionsItem label="模板">{{ issueTemplate.name }}</ReDescriptionsItem>
        <ReDescriptionsItem label="优惠金额">{{ fmtAmount(issueTemplate.amount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户">{{ issueTemplate.merchantId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="剩余数量">
          {{ issueTemplate.totalCount ? Math.max(issueTemplate.totalCount - (issueTemplate.issuedCount ?? 0), 0) : "不限" }}
        </ReDescriptionsItem>
      </ReDescriptions>
      <el-form label-width="100px" style="margin-top: 4px">
        <ReFormItem label="用户ID" required>
          <el-input
            v-model="issueForm.userIds"
            type="textarea"
            :rows="2"
            placeholder="多个用户ID用逗号或空格分隔，如 1,2,3"
          />
        </ReFormItem>
        <ReFormItem label="操作人">
          <el-input v-model="issueForm.operator" placeholder="操作人" style="width: 220px" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="issueForm.remark" placeholder="备注" style="width: 320px" />
        </ReFormItem>
      </el-form>
      <div class="pay-form-tip">
        后端按模板状态（仅启用）、每人限领与发放总量校验，超出配额的发放会被拒绝。
      </div>
      <template #footer>
        <ReButton @click="issueVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="issueSubmitting" @click="submitIssue">确认发放</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
