<!-- Lucian UX/UI Prompt #056 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#056 -->
<!--
  会员管理（#056 移植）：月付/年付切换 + 套餐环选 + 权益清单随选中套餐变化。
  数据全部来自 /api/member/* 真实端点（套餐分页、开通下单、支付收口、用户会员查询），无 mock。
  令牌映射：--ux-* 指向 koi 变量（--brand-* / --bg-* / --text-* / --border-*），明暗双主题同源。
-->
<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReSelect from "@repo/ui/re-select";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams, type ReTableSearchConfig } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReSegmented from "@repo/ui/re-segmented";
import {
  cancelMemberOpenOrder,
  createMemberOpenOrder,
  createMemberPlan,
  deleteMemberPlan,
  fetchGlobalConfig,
  fetchMemberDiscountLinesPreview,
  fetchMemberDiscountPreview,
  fetchMemberOrderPage,
  fetchMemberPlanPage,
  fetchUserMembers,
  fetchUserOptions,
  payMemberOpenOrder,
  updateMemberPlan,
  type MemberDiscountLinesPreviewVO,
  type MemberDiscountPreviewVO,
  type MemberOrderVO,
  type MemberPlanDTO,
  type MemberPlanVO,
  type MemberUserVO,
  type UserOption,
} from "../api/paymentApi";
import { loadMerchantSelectOptions } from "../components/payOptions";
import { fmtAmount, fmtTime } from "./payCommon";
import { useSearchUrlSync } from "./useSearchUrlSync";

const CYCLE_OPTIONS = [
  { label: "月付", value: "MONTH" },
  { label: "年付", value: "YEAR" },
];
const SCOPE_OPTIONS = [
  { label: "全部商品", value: "ALL" },
  { label: "指定商户", value: "MERCHANT" },
  { label: "指定商品", value: "PRODUCT" },
];
/** 渠道口径与后端枚举一致（WALLET/WECHAT/ALIPAY…），避免中文名与下单 channelType 对不上 */
const CHANNEL_OPTIONS = [
  { label: "钱包支付", value: "WALLET" },
  { label: "微信支付", value: "WECHAT" },
  { label: "支付宝支付", value: "ALIPAY" },
  { label: "易支付", value: "EPAY" },
  { label: "运营网关", value: "COMPOSITE" },
];

const loading = ref(false);
const loadError = ref("");
const yearly = ref(false);
const plans = ref<MemberPlanVO[]>([]);
const selectedPlanId = ref<number | null>(null);
const merchantOptions = ref<Array<{ id: number; merchantName: string | null }>>([]);
const memberRepeatPurchase = ref(false);

const selectedPlan = computed(() => plans.value.find((p) => p.id === selectedPlanId.value) ?? plans.value[0] ?? null);
const benefits = computed(() =>
  (selectedPlan.value?.benefits ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean),
);
function planPrice(plan: MemberPlanVO): number {
  const raw = yearly.value ? plan.yearPrice : plan.monthPrice;
  const n = Number(raw ?? 0);
  return Number.isFinite(n) ? n : 0;
}
function cycleNote(plan: MemberPlanVO): string {
  if (!yearly.value) return "每月";
  const y = Number(plan.yearPrice ?? 0);
  return y > 0 ? `每年 ¥${fmtAmount(plan.yearPrice)}` : "未提供年付";
}
function discountText(plan: MemberPlanVO): string {
  const rate = Number(plan.discountRate ?? 1);
  if (!Number.isFinite(rate) || rate >= 1) return "无折扣";
  return `${Math.round(rate * 10 * 10) / 10} 折`;
}
function scopeText(plan: MemberPlanVO): string {
  if (plan.scopeType === "MERCHANT") return `指定商户：${plan.scopeIds ?? ""}`;
  if (plan.scopeType === "PRODUCT") return `指定商品：${plan.scopeIds ?? ""}`;
  return "全部商品可用";
}

async function loadPlans(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [page, merchants, cfg] = await Promise.all([
      fetchMemberPlanPage({ pageNum: 1, pageSize: 50 }),
      loadMerchantSelectOptions().catch(() => []),
      fetchGlobalConfig().catch(() => null),
    ]);
    plans.value = page.data ?? [];
    merchantOptions.value = merchants.map((m) => ({
      id: Number(m.value),
      merchantName: m.label.split(" · ")[0]?.trim() || null,
    }));
    memberRepeatPurchase.value = cfg?.memberRepeatPurchase ?? false;
    if (!plans.value.some((p) => p.id === selectedPlanId.value)) {
      selectedPlanId.value = plans.value.find((p) => p.recommended)?.id ?? plans.value[0]?.id ?? null;
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "会员套餐加载失败";
    plans.value = [];
  } finally {
    loading.value = false;
  }
}

/* ---------- 套餐编辑 ---------- */
const planDialogVisible = ref(false);
const editingPlanId = ref<number | null>(null);
const planSaving = ref(false);
const planForm = reactive<MemberPlanDTO>({
  merchantId: null,
  name: "",
  level: 1,
  description: "",
  monthPrice: "",
  yearPrice: "",
  durationDays: 30,
  discountRate: "1",
  scopeType: "ALL",
  scopeIds: "",
  channelTypes: "",
  benefits: "",
  sortNo: 0,
  recommended: false,
  status: "ENABLED",
  remark: "",
});

function openPlanCreate(): void {
  editingPlanId.value = null;
  Object.assign(planForm, {
    merchantId: null, name: "", level: 1, description: "", monthPrice: "", yearPrice: "",
    durationDays: 30, discountRate: "1", scopeType: "ALL", scopeIds: "", channelTypes: "",
    benefits: "", sortNo: 0, recommended: false, status: "ENABLED", remark: "",
  });
  planDialogVisible.value = true;
}

function openPlanEdit(plan: MemberPlanVO): void {
  editingPlanId.value = plan.id;
  Object.assign(planForm, {
    merchantId: plan.merchantId,
    name: plan.name,
    level: plan.level ?? 1,
    description: plan.description ?? "",
    monthPrice: String(plan.monthPrice ?? ""),
    yearPrice: plan.yearPrice != null && String(plan.yearPrice) !== "0" ? String(plan.yearPrice) : "",
    durationDays: plan.durationDays ?? 30,
    discountRate: String(plan.discountRate ?? "1"),
    scopeType: plan.scopeType ?? "ALL",
    scopeIds: plan.scopeIds ?? "",
    channelTypes: plan.channelTypes ?? "",
    benefits: plan.benefits ?? "",
    sortNo: plan.sortNo ?? 0,
    recommended: plan.recommended ?? false,
    status: plan.status ?? "ENABLED",
    remark: plan.remark ?? "",
  });
  planDialogVisible.value = true;
}

async function submitPlan(): Promise<void> {
  if (!String(planForm.name ?? "").trim()) {
    ElMessage.warning("请填写套餐名称");
    return;
  }
  if (!String(planForm.monthPrice ?? "").trim() || Number(planForm.monthPrice) <= 0) {
    ElMessage.warning("请填写大于 0 的月付价");
    return;
  }
  planSaving.value = true;
  try {
    const body: MemberPlanDTO = {
      ...planForm,
      name: String(planForm.name).trim(),
      description: String(planForm.description ?? "").trim() || undefined,
      yearPrice: String(planForm.yearPrice ?? "").trim() || undefined,
      scopeIds: String(planForm.scopeIds ?? "").trim() || undefined,
      channelTypes: String(planForm.channelTypes ?? "").trim() || undefined,
      benefits: String(planForm.benefits ?? "").trim() || undefined,
      remark: String(planForm.remark ?? "").trim() || undefined,
    };
    if (editingPlanId.value != null) {
      await updateMemberPlan(editingPlanId.value, body);
      ElMessage.success("套餐已更新");
    } else {
      const created = await createMemberPlan(body);
      selectedPlanId.value = created.id;
      ElMessage.success("套餐已创建");
    }
    planDialogVisible.value = false;
    await loadPlans();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存套餐失败");
  } finally {
    planSaving.value = false;
  }
}

async function removePlan(plan: MemberPlanVO): Promise<void> {
  try {
    await ElMessageBox.confirm(`确认删除套餐「${plan.name}」？已被开通订单引用时后端会拒绝。`, "删除套餐", { type: "warning" });
  } catch {
    return;
  }
  try {
    await deleteMemberPlan(plan.id);
    ElMessage.success("套餐已删除");
    await loadPlans();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除套餐失败");
  }
}

/* ---------- 开通下单与支付收口 ---------- */
const openMerchantId = ref<number | null>(null);
const openUserId = ref<number | null>(null);
const openChannelType = ref("WALLET");
const opening = ref(false);
const lastOrder = ref<MemberOrderVO | null>(null);

async function loadOpenUserOptions(
  params?: Record<string, unknown>,
): Promise<Array<{ label: string; value: number }>> {
  const keyword = typeof params?.keyword === "string" ? params.keyword : "";
  const users: UserOption[] = await fetchUserOptions({ keyword, limit: 50 });
  return users.map((user) => ({
    label: `${user.nickname || user.username} (${user.username} #${user.userId})`,
    value: user.userId,
  }));
}

async function submitOpen(): Promise<void> {
  const plan = selectedPlan.value;
  if (!plan) {
    ElMessage.warning("请选择套餐");
    return;
  }
  if (openMerchantId.value == null) {
    ElMessage.warning("请选择商户");
    return;
  }
  const uid = Number(openUserId.value);
  if (!Number.isFinite(uid) || uid <= 0) {
    ElMessage.warning("请选择用户");
    return;
  }
  const price = planPrice(plan);
  if (yearly.value && price <= 0) {
    ElMessage.warning("该套餐未提供年付价，请切回月付");
    return;
  }
  opening.value = true;
  try {
    const order = await createMemberOpenOrder({
      merchantId: openMerchantId.value,
      userId: uid,
      planId: plan.id,
      billingCycle: yearly.value ? "YEAR" : "MONTH",
      payChannelType: openChannelType.value,
    });
    lastOrder.value = order;
    ElMessage.success(`开通订单已创建：${order.orderNo}，应付 ¥${fmtAmount(order.amount)}`);
    await loadOrders();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "创建开通订单失败");
  } finally {
    opening.value = false;
  }
}

async function payOrder(order: MemberOrderVO): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认支付开通订单 ${order.orderNo}（¥${fmtAmount(order.amount)}）？支付成功后立即开通/续期会员。`,
      "确认支付开通",
      { type: "warning" },
    );
  } catch {
    return;
  }
  try {
    const paid = await payMemberOpenOrder(order.id, { payChannelType: order.payChannelType ?? undefined });
    lastOrder.value = paid;
    ElMessage.success(`已开通：${paid.planName ?? ""}，到期 ${fmtTime(paid.effectExpireAt)}`);
    await Promise.all([loadOrders(), lookupMember()]);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "支付开通失败");
  }
}

async function cancelOrder(order: MemberOrderVO): Promise<void> {
  try {
    await ElMessageBox.confirm(`确认取消开通订单 ${order.orderNo}？取消后不可再支付。`, "取消开通订单", { type: "warning" });
  } catch {
    return;
  }
  try {
    await cancelMemberOpenOrder(order.id);
    ElMessage.success("开通订单已取消");
    await loadOrders();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "取消开通订单失败");
  }
}

/* ---------- 开通订单列表（ReTable 服务端分页） ---------- */
const orderSearchModel = ref<Record<string, unknown>>({ merchantId: "", userId: "", status: "" });
// 开通订单筛选与 URL 同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(orderSearchModel);
const ORDER_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  { label: "待支付", value: "PENDING" },
  { label: "已开通", value: "PAID" },
  { label: "已取消", value: "CANCELLED" },
  { label: "失败", value: "FAILED" },
];
const orderStatusFilter = ref<string | number>("");
const ORDER_SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "merchantId", label: "商户ID", type: "input", placeholder: "商户ID" },
    { key: "userId", label: "用户ID", type: "input", placeholder: "用户ID" },
  ],
};
const orderColumns: ReTableColumn[] = [
  { prop: "orderNo", label: "订单号", width: 180 },
  { prop: "planName", label: "套餐", minWidth: 130 },
  { prop: "billingCycle", label: "周期", slot: "billingCycle", width: 80 },
  { prop: "amount", label: "金额", slot: "amount", width: 110 },
  { prop: "status", label: "状态", slot: "status", width: 100 },
  { prop: "effectExpireAt", label: "到期快照", slot: "effectExpireAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 200, fixed: "right" },
];
const ordersTable = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);
const orderPageNo = ref(1);
const orderPageSize = ref(10);
const ordersLoading = ref(false);
const ordersBootstrapped = ref(false);
const ordersError = ref("");
async function loadOrdersPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<MemberOrderVO>> {
  ordersLoading.value = true;
  ordersError.value = "";
  try {
    const merchantId = Number(orderSearchModel.value.merchantId);
    const userId = Number(orderSearchModel.value.userId);
    const result = await fetchMemberOrderPage({
      pageNum: page,
      pageSize: size || orderPageSize.value,
      merchantId: Number.isFinite(merchantId) && merchantId > 0 ? merchantId : undefined,
      userId: Number.isFinite(userId) && userId > 0 ? userId : undefined,
      status: String(orderSearchModel.value.status ?? "") || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ordersError.value = error instanceof Error ? error.message : "加载开通订单失败";
    return { data: [], total: 0 };
  } finally {
    ordersBootstrapped.value = true;
    ordersLoading.value = false;
  }
}
async function loadOrders(): Promise<void> {
  await ordersTable.value?.goto(orderPageNo.value, orderPageSize.value);
}
async function reloadOrders(page = 1): Promise<void> {
  await ordersTable.value?.goto(page, orderPageSize.value);
}
function onOrderStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  orderStatusFilter.value = next;
  orderSearchModel.value.status = next;
  void reloadOrders(1);
}
function onOrderSearchReset(): void {
  orderStatusFilter.value = "";
  orderSearchModel.value.status = "";
  void reloadOrders(1);
}
function orderStatusTag(status: string | null): "primary" | "success" | "warning" | "info" | "danger" {
  if (status === "PAID") return "success";
  if (status === "PENDING") return "warning";
  if (status === "CANCELLED") return "info";
  if (status === "FAILED") return "danger";
  return "info";
}
function orderStatusText(status: string | null): string {
  if (status === "PAID") return "已开通";
  if (status === "PENDING") return "待支付";
  if (status === "CANCELLED") return "已取消";
  if (status === "FAILED") return "失败";
  return status ?? "—";
}

/* ---------- 用户会员与折扣试算 ---------- */
const memberRows = ref<MemberUserVO[]>([]);
const preview = ref<MemberDiscountPreviewVO | null>(null);
const previewAmount = ref("100");
const previewProductId = ref<string>("");

async function lookupMember(): Promise<void> {
  if (openMerchantId.value == null || !openUserId.value) return;
  const uid = Number(openUserId.value);
  if (!Number.isFinite(uid) || uid <= 0) return;
  try {
    memberRows.value = await fetchUserMembers(openMerchantId.value, uid);
  } catch {
    memberRows.value = [];
  }
}

async function runPreview(): Promise<void> {
  if (openMerchantId.value == null || !openUserId.value) {
    ElMessage.warning("请先选择商户并填写用户ID");
    return;
  }
  const uid = Number(openUserId.value);
  const amount = Number(previewAmount.value);
  if (!Number.isFinite(uid) || uid <= 0 || !Number.isFinite(amount) || amount < 0) {
    ElMessage.warning("请选择用户并填写正确的原价金额");
    return;
  }
  try {
    preview.value = await fetchMemberDiscountPreview({
      merchantId: openMerchantId.value,
      userId: uid,
      productId: previewProductId.value ? Number(previewProductId.value) : undefined,
      channelType: openChannelType.value,
      originalAmount: String(amount),
    });
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "折扣试算失败");
  }
}

const activeMember = computed(() => memberRows.value.find((m) => m.active) ?? null);

/* ---------- 多商品逐行试算（与普通下单多行口径同源） ---------- */
const linesPreview = ref<MemberDiscountLinesPreviewVO | null>(null);
const linesBusy = ref(false);
const linesInput = ref("910001:60, 910002:40");
async function runLinesPreview(): Promise<void> {
  if (openMerchantId.value == null || openUserId.value == null) {
    ElMessage.warning("请先选择商户并选择用户");
    return;
  }
  const items = linesInput.value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [pid, amount] = part.split(":").map((s) => s.trim());
      return { productId: pid ? Number(pid) : null, amount: amount ?? "" };
    });
  if (!items.length || items.some((item) => !item.amount || Number(item.amount) < 0)) {
    ElMessage.warning("明细格式应为 商品ID:金额，逗号分隔（如 910001:60,910002:40）");
    return;
  }
  linesBusy.value = true;
  try {
    linesPreview.value = await fetchMemberDiscountLinesPreview({
      merchantId: openMerchantId.value,
      userId: Number(openUserId.value),
      channelType: openChannelType.value,
      items,
    });
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "多行试算失败");
  } finally {
    linesBusy.value = false;
  }
}

onMounted(() => {
  void loadPlans();
  void reloadOrders(1);
});
</script>

<template>
  <div class="pay-page pay-page--members">
    <div class="pay-card members-card">
      <div class="members-head">
        <h2>会员管理</h2>
        <span class="members-scope">
          重复购买：{{ memberRepeatPurchase ? "允许（未过期续期叠加）" : "不允许（未过期不可再购）" }}
          <ReTag :type="memberRepeatPurchase ? 'success' : 'info'" size="small">{{ memberRepeatPurchase ? "允许重复购买" : "禁止重复购买" }}</ReTag>
        </span>
        <ReButton type="primary" icon="Plus" tip="新建套餐" aria-label="新建套餐" @click="openPlanCreate">新建套餐</ReButton>
      </div>

      <div v-if="loadError" class="members-error" role="alert">
        {{ loadError }}
        <ReButton size="small" @click="loadPlans">重试</ReButton>
      </div>
      <div v-else-if="loading" class="members-empty" aria-busy="true">正在读取会员套餐…</div>
      <div v-else-if="!plans.length" class="members-empty">
        暂无会员套餐
        <ReButton size="small" type="primary" @click="openPlanCreate">新建套餐</ReButton>
      </div>

      <template v-else>
        <!-- Lucian #056：周期切换（年付徽章随切换抖动） -->
        <div class="u056 ux-map">
          <div class="members-switch" role="radiogroup" aria-label="计费周期">
            <ReSegmented
              v-model="yearly"
              :options="CYCLE_OPTIONS.map((o) => ({ label: o.label, value: o.value === 'YEAR' }))"
              aria-label="计费周期"
            />
            <span v-if="yearly" class="members-badge" aria-hidden="true">年付更省</span>
          </div>

          <fieldset class="members-plans">
            <legend class="members-sr">会员套餐</legend>
            <label
              v-for="plan in plans"
              :key="plan.id"
              class="members-plan"
              :class="{ 'is-selected': selectedPlan?.id === plan.id }"
            >
              <input
                type="radio"
                name="member-plan"
                :checked="selectedPlan?.id === plan.id"
                :aria-label="plan.name"
                @change="selectedPlanId = plan.id"
              />
              <span class="members-dot" aria-hidden="true" />
              <span class="members-nm">
                <b>{{ plan.name }} <em v-if="plan.recommended">推荐</em></b>
                <small>{{ plan.description || scopeText(plan) }} · {{ discountText(plan) }} · 有效 {{ plan.durationDays ?? 30 }} 天</small>
              </span>
              <span class="members-pr">
                <span class="members-price">¥{{ fmtAmount(planPrice(plan)) }}</span>
                <small>{{ cycleNote(plan) }}</small>
              </span>
            </label>
          </fieldset>

          <ul v-if="benefits.length" class="members-feat" aria-live="polite">
            <li v-for="(item, idx) in benefits" :key="idx">
              <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 9.4l3.2 3.2L14 5.6" /></svg>
              {{ item }}
            </li>
          </ul>
          <p v-else class="members-form-tip">该套餐暂未填写权益清单。</p>

          <div class="members-plan-actions">
            <ReButton
              v-if="selectedPlan"
              layout="square"
              icon="EditPen"
              tip="编辑套餐"
              aria-label="编辑套餐"
              @click="openPlanEdit(selectedPlan)"
            />
            <ReButton
              v-if="selectedPlan"
              layout="square"
              type="danger"
              icon="Delete"
              tip="删除套餐"
              aria-label="删除套餐"
              @click="removePlan(selectedPlan)"
            />
            <span class="members-form-tip">套餐状态：{{ selectedPlan?.status === "DISABLED" ? "已停用" : "已启用" }}</span>
          </div>
        </div>
      </template>

      <!-- 开通下单 -->
      <div class="members-open">
        <h3>开通会员</h3>
        <p class="members-form-tip">
          选择套餐后填写商户与用户创建开通订单；待支付订单在下方列表点「支付开通」完成开通（未过期时按全局开关拒绝或续期叠加）。
        </p>
        <div class="members-open-form">
          <label class="members-field">
            <span>商户</span>
            <el-select v-model="openMerchantId" placeholder="选择商户" filterable style="width: 220px" aria-label="开通商户">
              <el-option
                v-for="m in merchantOptions"
                :key="m.id"
                :label="m.merchantName || `商户 ${m.id}`"
                :value="m.id"
              />
            </el-select>
          </label>
          <label class="members-field">
            <span>用户</span>
            <ReSelect
              v-model="openUserId"
              :loader="loadOpenUserOptions"
              filterable
              remote
              clearable
              placeholder="搜索并选择用户"
              style="width: 260px"
              aria-label="开通用户"
            />
          </label>
          <label class="members-field">
            <span>支付渠道</span>
            <el-select v-model="openChannelType" style="width: 160px" aria-label="支付渠道">
              <el-option v-for="c in CHANNEL_OPTIONS" :key="c.value" :label="c.label" :value="c.value" />
            </el-select>
          </label>
          <ReButton type="primary" :loading="opening" :disabled="!selectedPlan" @click="submitOpen">
            创建开通订单
          </ReButton>
          <ReButton :disabled="openMerchantId == null || !openUserId" @click="lookupMember">查询该用户会员</ReButton>
        </div>
        <p v-if="lastOrder" class="members-last">
          最近订单：{{ lastOrder.orderNo }} · {{ lastOrder.planName ?? "" }} · {{ orderStatusText(lastOrder.status) }} · 应付 ¥{{ fmtAmount(lastOrder.amount) }}
        </p>
        <div v-if="memberRows.length" class="members-user-rows">
          <div v-for="row in memberRows" :key="row.id" class="members-user-row">
            <b>{{ row.planName || "会员" }}</b>
            <ReTag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? "有效" : row.status === "EXPIRED" ? "已过期" : "已取消" }}</ReTag>
            <span>{{ fmtTime(row.startAt) }} ~ {{ fmtTime(row.expireAt) }}</span>
          </div>
        </div>
        <p v-else class="members-form-tip">该用户在所选商户下暂无会员记录（填好商户与用户ID后可查询）。</p>

        <div class="members-preview">
          <h4>折扣试算</h4>
          <label class="members-field">
            <span>商品ID（可选）</span>
            <el-input v-model="previewProductId" placeholder="留空不限商品" style="width: 140px" aria-label="试算商品ID" />
          </label>
          <label class="members-field">
            <span>原价（元）</span>
            <el-input v-model="previewAmount" placeholder="原价金额" style="width: 140px" aria-label="试算原价" />
          </label>
          <ReButton :disabled="openMerchantId == null || !openUserId" @click="runPreview">试算折扣</ReButton>
          <span v-if="preview" class="members-preview-result" aria-live="polite">
            会员{{ preview.memberActive ? "有效" : "无效" }}
            <template v-if="preview.planId">· {{ preview.planName }} · {{ Math.round(Number(preview.discountRate ?? 1) * 100) / 10 }} 折</template>
            · 原价 ¥{{ fmtAmount(preview.originalAmount) }} → 应付 ¥{{ fmtAmount(preview.payableAmount) }}（优惠 ¥{{ fmtAmount(preview.discountAmount) }}）
          </span>
        </div>

        <div class="members-preview">
          <h4>多商品逐行试算</h4>
          <label class="members-field">
            <span>明细（商品ID:金额）</span>
            <el-input v-model="linesInput" placeholder="910001:60,910002:40" style="width: 280px" aria-label="多行试算明细" />
          </label>
          <ReButton :disabled="openMerchantId == null || !openUserId" :loading="linesBusy" @click="runLinesPreview">逐行试算</ReButton>
          <template v-if="linesPreview">
            <span class="members-preview-result" aria-live="polite">
              会员{{ linesPreview.memberActive ? "有效" : "无效" }}
              <template v-if="linesPreview.planId">· {{ linesPreview.planName }} · {{ Math.round(Number(linesPreview.discountRate ?? 1) * 100) / 10 }} 折</template>
              · 原价 ¥{{ fmtAmount(linesPreview.originalAmount) }} → 应付 ¥{{ fmtAmount(linesPreview.payableAmount) }}（优惠 ¥{{ fmtAmount(linesPreview.discountAmount) }}）
            </span>
            <div v-if="linesPreview.lines?.length" class="members-lines">
              <div v-for="(line, idx) in linesPreview.lines" :key="idx" class="members-line-row">
                <span>商品 {{ line.productId ?? "不限" }}：¥{{ fmtAmount(line.originalAmount) }} → ¥{{ fmtAmount(line.payableAmount) }}（优惠 ¥{{ fmtAmount(line.discountAmount) }}）</span>
                <ReTag :type="line.matched ? 'success' : 'info'" size="small">{{ line.matched ? "命中折扣" : "未命中" }}</ReTag>
              </div>
            </div>
          </template>
        </div>
      </div>

      <!-- 开通订单列表（服务端分页，可按商户/用户/状态筛选） -->
      <div class="members-orders">
        <h3>开通订单</h3>
        <p v-if="ordersError && !ordersBootstrapped" class="members-form-tip" role="alert">{{ ordersError }}</p>
        <ReTable ref="ordersTable" table-id="payment-member-orders" class="pay-table" :loader="loadOrdersPage" :columns="orderColumns" :loading="ordersLoading"
          v-model:page="orderPageNo" v-model:page-size="orderPageSize" :page-sizes="[10,20,50]" row-key="id"
          :toolbar="false" :search="ORDER_SEARCH" v-model:search-model="orderSearchModel" :search-default-collapsed="false"
          :layout-table="{ fill: false, height: 360 }" :config="{ selection: { enable: false } }" @search="reloadOrders(1)" @search-reset="onOrderSearchReset">
          <template #search-nav>
            <ReSegmented
              :model-value="orderStatusFilter"
              :options="ORDER_STATUS_OPTIONS"
              aria-label="开通订单状态快捷筛选"
              @change="onOrderStatusChange"
            />
          </template>
          <template #col-billingCycle="{ row }">{{ (row as unknown as MemberOrderVO).billingCycle === "YEAR" ? "年付" : "月付" }}</template>
          <template #col-amount="{ row }">¥{{ fmtAmount((row as unknown as MemberOrderVO).amount) }}</template>
          <template #col-status="{ row }">
            <div class="pay-status-cell">
              <ReTag :type="orderStatusTag((row as unknown as MemberOrderVO).status)" size="small">{{ orderStatusText((row as unknown as MemberOrderVO).status) }}</ReTag>
              <span v-if="(row as unknown as MemberOrderVO).updatedAt" class="pay-status-sub">更新于 {{ fmtTime((row as unknown as MemberOrderVO).updatedAt) }}</span>
            </div>
          </template>
          <template #col-effectExpireAt="{ row }">{{ fmtTime((row as unknown as MemberOrderVO).effectExpireAt) }}</template>
          <template #col-actions="{ row }">
            <div class="members-order-actions">
              <ReButton
                v-if="(row as unknown as MemberOrderVO).status === 'PENDING'"
                layout="square" icon="Check" tip="支付开通" aria-label="支付开通"
                @click="payOrder(row as unknown as MemberOrderVO)"
              />
              <ReButton
                v-if="(row as unknown as MemberOrderVO).status === 'PENDING'"
                layout="square" type="danger" icon="Close" tip="取消订单" aria-label="取消订单"
                @click="cancelOrder(row as unknown as MemberOrderVO)"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </div>

    <!-- 套餐编辑弹窗 -->
    <el-dialog v-model="planDialogVisible" :title="editingPlanId != null ? '编辑套餐' : '新建套餐'" width="680px" destroy-on-close class="pay-member-dialog">
      <el-form label-width="110px">
        <el-form-item label="套餐名称" required>
          <el-input v-model="planForm.name" placeholder="如 Pro" maxlength="64" />
        </el-form-item>
        <el-form-item label="等级序号">
          <el-input v-model="planForm.level" placeholder="数值越大等级越高" maxlength="6" />
        </el-form-item>
        <el-form-item label="套餐描述">
          <el-input v-model="planForm.description" placeholder="一句话说明" maxlength="255" />
        </el-form-item>
        <el-form-item label="月付价（元）" required>
          <el-input v-model="planForm.monthPrice" placeholder="如 24.00" maxlength="12" />
        </el-form-item>
        <el-form-item label="年付价（元）">
          <el-input v-model="planForm.yearPrice" placeholder="留空=不提供年付" maxlength="12" />
        </el-form-item>
        <el-form-item label="有效天数">
          <el-input v-model="planForm.durationDays" placeholder="单次购买有效天数" maxlength="6" />
        </el-form-item>
        <el-form-item label="商品折扣率">
          <el-input v-model="planForm.discountRate" placeholder="0~1，如 0.9（1=无折扣）" maxlength="6" />
        </el-form-item>
        <el-form-item label="适用范围">
          <ReSegmented v-model="planForm.scopeType" :options="SCOPE_OPTIONS" aria-label="折扣适用范围" />
        </el-form-item>
        <el-form-item v-if="planForm.scopeType !== 'ALL'" label="范围ID列表">
          <el-input v-model="planForm.scopeIds" placeholder="逗号分隔的商户/商品ID" maxlength="1024" />
        </el-form-item>
        <el-form-item label="支持渠道">
          <el-input v-model="planForm.channelTypes" placeholder="逗号分隔渠道码（WALLET/WECHAT/ALIPAY），留空=全部渠道" maxlength="255" />
        </el-form-item>
        <el-form-item label="权益清单">
          <el-input v-model="planForm.benefits" type="textarea" :rows="3" placeholder="分号分隔，如 商品9折;优先客服" maxlength="1024" />
        </el-form-item>
        <el-form-item label="推荐套餐">
          <ReSegmented
            :model-value="planForm.recommended ?? false"
            :options="[{ label: '否', value: false }, { label: '是', value: true }]"
            aria-label="推荐套餐"
            @change="(v: string | number | boolean) => (planForm.recommended = Boolean(v))"
          />
        </el-form-item>
        <el-form-item label="状态">
          <ReSegmented
            v-model="planForm.status"
            :options="[{ label: '启用', value: 'ENABLED' }, { label: '停用', value: 'DISABLED' }]"
            aria-label="套餐状态"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="planForm.remark" placeholder="备注" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <ReButton @click="planDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="planSaving" @click="submitPlan">保存套餐</ReButton>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.pay-page--members { height: 100%; min-height: 0; }
.members-card { display: flex; flex-direction: column; gap: 14px; padding: 14px; overflow-y: auto; }
.members-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.members-head h2 { margin: 0; font-size: 16px; }
.members-scope { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); margin-right: auto; }
.members-error { color: var(--sev-p0-text, var(--text-primary)); font-size: 13px; display: flex; gap: 8px; align-items: center; }
.members-empty { color: var(--text-tertiary); font-size: 13px; display: flex; gap: 8px; align-items: center; }
.members-form-tip { color: var(--text-tertiary); font-size: 12px; margin: 0; }

/* Lucian #056 令牌映射：--ux-* 指向 koi 变量（明暗双主题同源，不覆写色值） */
.ux-map {
  --ux-surface: var(--bg-container);
  --ux-surface-2: var(--bg-fill);
  --ux-ink: var(--text-primary);
  --ux-ink-2: var(--text-secondary);
  --ux-ink-3: var(--text-tertiary);
  --ux-page: var(--bg-page);
  --ux-line: var(--border-subtle);
  --ux-line-2: var(--border-default);
  --ux-accent: var(--brand-500);
  --ux-accent-soft: var(--brand-50);
  --ux-mint: var(--status-success);
  --ux-ease: cubic-bezier(.2, .8, .2, 1);
  --ux-spring: cubic-bezier(.34, 1.45, .64, 1);
  font-family: inherit;
  color: var(--ux-ink);
  letter-spacing: -.01em;
  word-break: keep-all;
}
.ux-map *, .ux-map *::before, .ux-map *::after { box-sizing: border-box; }
.members-switch { position: relative; display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.members-badge {
  height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center;
  background: linear-gradient(120deg, var(--status-warning), var(--status-danger)); color: var(--text-inverse); font-size: 11px; font-weight: 800;
  transform-origin: 20% 50%; animation: members-wig .7s var(--ux-ease);
}
@keyframes members-wig { 20% { transform: rotate(-10deg) scale(1.12); } 45% { transform: rotate(8deg) scale(1.12); } 70% { transform: rotate(-4deg); } }
.members-plans { position: relative; display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; border: 0; min-width: 0; }
.members-sr { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); }
.members-plan {
  position: relative; display: flex; align-items: center; gap: 12px; min-height: 76px; padding: 14px 18px;
  border-radius: 16px; background: var(--ux-surface); box-shadow: 0 0 0 1px var(--ux-line); cursor: pointer; text-align: left;
  transition: transform .35s var(--ux-spring);
}
.members-plan:active { transform: scale(.985); }
.members-plan.is-selected { box-shadow: 0 0 0 2px var(--ux-accent), 0 18px 34px -22px var(--ux-accent); }
.members-plan input { position: absolute; opacity: 0; pointer-events: none; }
.members-plan:has(input:focus-visible) { outline: 2px solid var(--ux-accent); outline-offset: 4px; }
.members-dot { width: 22px; height: 22px; flex: none; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--ux-line-2); display: grid; place-items: center; }
.members-dot::after { content: ""; width: 10px; height: 10px; border-radius: 50%; background: var(--ux-accent); transform: scale(0); transition: transform .4s var(--ux-spring); }
.members-plan.is-selected .members-dot { box-shadow: inset 0 0 0 2px var(--ux-accent); }
.members-plan.is-selected .members-dot::after { transform: none; }
.members-nm { flex: 1; min-width: 0; }
.members-nm b { display: flex; align-items: center; gap: 6px; font-size: 16px; font-weight: 800; letter-spacing: -.03em; }
.members-nm b em { height: 20px; padding: 0 7px; border-radius: 6px; display: inline-flex; align-items: center; background: var(--ux-accent-soft); color: var(--ux-accent); font-style: normal; font-size: 10.5px; font-weight: 800; }
.members-nm small { display: block; margin-top: 3px; font-size: 12.5px; font-weight: 600; color: var(--ux-ink-3); }
.members-pr { text-align: right; }
.members-price { font-size: 22px; font-weight: 850; line-height: 30px; letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
.members-pr small { display: block; font-size: 11.5px; font-weight: 650; color: var(--ux-ink-3); }
.members-feat { margin: 10px 0 0; padding: 4px 4px 0; list-style: none; }
.members-feat li { display: flex; align-items: center; gap: 10px; height: 30px; font-size: 13.5px; font-weight: 620; color: var(--ux-ink-2); animation: members-in .45s var(--ux-spring) backwards; animation-delay: calc(var(--i, 0) * 50ms); }
.members-feat svg { width: 18px; height: 18px; flex: none; fill: none; stroke: var(--ux-mint); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
@keyframes members-in { from { opacity: 0; transform: translateX(-10px); } }
.members-plan-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.members-open, .members-orders { border-top: 1px solid var(--border-subtle); padding-top: 12px; }
.members-open h3, .members-orders h3 { margin: 0 0 6px; font-size: 14px; }
.members-open-form, .members-preview { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.members-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); }
.members-last { font-size: 12px; color: var(--text-secondary); margin: 8px 0 0; }
.members-user-rows { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; font-size: 12px; }
.members-user-row { display: flex; align-items: center; gap: 10px; }
.members-preview h4 { width: 100%; margin: 0; font-size: 13px; }
.members-preview-result { font-size: 12px; color: var(--text-secondary); }
.members-lines { display: flex; flex-direction: column; gap: 6px; width: 100%; }
.members-line-row { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); }
.members-order-actions { display: flex; gap: 4px; justify-content: flex-end; }
@media (max-width: 760px) {
  .members-plan { min-height: 64px; padding: 12px 14px; }
  .members-price { font-size: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .members-feat li, .members-badge { animation-duration: .001ms !important; animation-iteration-count: 1 !important; }
  .members-plan { transition-duration: .001ms !important; }
}
</style>
