<!-- 微信支付分：真实对接 /api/wechat/payscore/order/*（分页、详情、同步、完结、取消）。 -->
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, { type RePageResult, type ReTableColumn, type ReTableLoadParams, type ReTableSearchConfig } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import PayTableState from "../components/PayTableState.vue";
import {
  cancelPayScoreOrder,
  completePayScoreOrder,
  fetchPayScoreOrder,
  fetchPayScoreOrderPage,
  syncPayScoreOrder,
  PAY_SCORE_STATES,
  type WechatPayScoreOrderVO,
} from "../api/paymentApi";
import { fmtAmount, fmtTime } from "./payCommon";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { useSearchUrlSync } from "./useSearchUrlSync";

const detailColumnCount = useDetailColumnCount();
const searchModel = ref<Record<string, unknown>>({ merchantId: "", channelId: "", openId: "", state: "" });
// 筛选条件与 URL 同步：刷新/收藏/分享都能还原同一组条件
useSearchUrlSync(searchModel);
const stateFilter = ref<string | number>("");
function onStateChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  stateFilter.value = next;
  searchModel.value.state = next;
  void reload(1);
}
function onSearchReset(): void {
  stateFilter.value = "";
  searchModel.value.state = "";
  void reload(1);
}

const SEARCH: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    { key: "merchantId", label: "商户ID", type: "input", placeholder: "商户ID" },
    { key: "channelId", label: "渠道ID", type: "input", placeholder: "渠道ID" },
    { key: "openId", label: "OpenId", type: "input", placeholder: "用户 OpenId" },
  ],
};
const columns: ReTableColumn[] = [
  { prop: "outOrderNo", label: "商户订单号", slot: "outOrderNo", minWidth: 190 },
  { prop: "serviceOrderNo", label: "服务订单号", slot: "serviceOrderNo", minWidth: 170 },
  { prop: "serviceId", label: "服务标识", width: 140 },
  { prop: "state", label: "状态", slot: "state", width: 130 },
  { prop: "totalAmount", label: "总金额", slot: "totalAmount", width: 120 },
  { prop: "createTime", label: "创建时间", slot: "createTime", width: 160 },
  { prop: "actions", label: "操作", slot: "actions", width: 200, fixed: "right" },
];

const rows = ref<WechatPayScoreOrderVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const table = ref<{ reload: () => Promise<void>; goto: (page?: number, size?: number) => Promise<void> } | null>(null);
const busyKey = ref("");

async function load({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<WechatPayScoreOrderVO>> {
  loading.value = true;
  loadError.value = "";
  try {
    const merchantId = Number(searchModel.value.merchantId);
    const channelId = Number(searchModel.value.channelId);
    const result = await fetchPayScoreOrderPage({
      pageNum: page,
      pageSize: size || pageSize.value,
      merchantId: Number.isFinite(merchantId) && merchantId > 0 ? merchantId : undefined,
      channelId: Number.isFinite(channelId) && channelId > 0 ? channelId : undefined,
      openId: String(searchModel.value.openId ?? "").trim() || undefined,
      state: String(searchModel.value.state ?? "") || undefined,
    });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    return { data: rows.value, total: total.value };
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载微信支付分订单失败";
    rows.value = [];
    total.value = 0;
    return { data: [], total: 0 };
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}
async function reload(page = pageNo.value): Promise<void> { await table.value?.goto(page, pageSize.value); }

function stateText(state: string | null): string {
  return PAY_SCORE_STATES.find((item) => item.value === state)?.label ?? state ?? "—";
}
function stateTag(state: string | null): "primary" | "success" | "warning" | "info" | "danger" {
  if (state === "USER_PAID" || state === "MCH_COMPLETE") return "success";
  if (state === "CREATED" || state === "USER_CONFIRMED") return "warning";
  if (state === "MCH_CANCELLED" || state === "EXPIRED") return "danger";
  return "info";
}

/** 状态次级文案：终态取完成/取消时间，其余取最近更新时间（与订单页同口径） */
function stateSubText(row: WechatPayScoreOrderVO): string {
  if (row.state === "USER_PAID" || row.state === "MCH_COMPLETE") return row.completedAt ? `已完成 ${fmtTime(row.completedAt)}` : `更新于 ${fmtTime(row.updateTime)}`;
  if (row.state === "MCH_CANCELLED" || row.state === "EXPIRED") return row.cancelledAt ? `已取消 ${fmtTime(row.cancelledAt)}` : `更新于 ${fmtTime(row.updateTime)}`;
  return row.updateTime ? `更新于 ${fmtTime(row.updateTime)}` : "";
}

const detail = ref<WechatPayScoreOrderVO | null>(null);
const detailVisible = ref(false);
async function openDetail(row: WechatPayScoreOrderVO): Promise<void> {
  const no = row.outOrderNo;
  if (!no) return;
  busyKey.value = `detail:${no}`;
  try {
    detail.value = await fetchPayScoreOrder(no);
    detailVisible.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "详情加载失败");
  } finally { busyKey.value = ""; }
}

async function runAction(kind: "sync" | "complete" | "cancel", row: WechatPayScoreOrderVO): Promise<void> {
  const no = row.outOrderNo;
  if (!no || busyKey.value) return;
  const labels = { sync: "同步状态", complete: "完结订单", cancel: "取消订单" } as const;
  const tips = {
    sync: `将向微信同步订单 ${no} 的最新状态，确认执行？`,
    complete: `将完结支付分订单 ${no}（按订单总金额完结），确认执行？`,
    cancel: `将取消支付分订单 ${no}，取消后不可再完结，确认执行？`,
  } as const;
  try {
    await ElMessageBox.confirm(tips[kind], labels[kind], {
      type: kind === "cancel" ? "warning" : "info",
      confirmButtonText: kind === "cancel" ? "确认取消" : "确认执行",
      cancelButtonText: "取消",
    });
  } catch { return; }
  busyKey.value = `${kind}:${no}`;
  try {
    const next = kind === "sync"
      ? await syncPayScoreOrder(no)
      : kind === "complete"
        ? await completePayScoreOrder(no, { totalAmount: row.totalAmount, finishType: "NORMAL" })
        : await cancelPayScoreOrder(no, { reason: "控制台取消" });
    ElMessage.success(`${labels[kind]}完成，状态已回读：${stateText(next.state)}`);
    await reload(pageNo.value);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `${labels[kind]}失败`);
  } finally { busyKey.value = ""; }
}

onMounted(() => { void reload(1); });
</script>

<template>
  <div class="pay-page pay-page--payscore">
    <div class="pay-card pay-card--payscore">
      <PayTableState :bootstrapped="bootstrapped" :error="loadError" @retry="reload(1)">
        <ReTable ref="table" table-id="payment-payscore-orders" class="pay-table" :loader="load" :columns="columns" :loading="loading"
          v-model:page="pageNo" v-model:page-size="pageSize" :page-sizes="[10,20,50]" row-key="outOrderNo"
          :toolbar="true" :search="SEARCH" v-model:search-model="searchModel" :search-default-collapsed="false"
          :layout-table="{ fill: true }" :config="{ selection: { enable: false } }" @search="reload(1)" @search-reset="onSearchReset">
          <template #search-nav>
            <ReSegmented
              :model-value="stateFilter"
              :options="[...PAY_SCORE_STATES]"
              aria-label="微信支付分状态快捷筛选"
              @change="onStateChange"
            />
          </template>
          <template #col-outOrderNo="{ row }"><b>{{ (row as unknown as WechatPayScoreOrderVO).outOrderNo || "—" }}</b></template>
          <template #col-serviceOrderNo="{ row }">{{ (row as unknown as WechatPayScoreOrderVO).serviceOrderNo || "—" }}</template>
          <template #col-state="{ row }">
            <div class="pay-status-cell">
              <ReTag :type="stateTag((row as unknown as WechatPayScoreOrderVO).state)" size="small">{{ stateText((row as unknown as WechatPayScoreOrderVO).state) }}</ReTag>
              <span v-if="stateSubText(row as unknown as WechatPayScoreOrderVO)" class="pay-status-sub">{{ stateSubText(row as unknown as WechatPayScoreOrderVO) }}</span>
            </div>
          </template>
          <template #col-totalAmount="{ row }">¥{{ fmtAmount((row as unknown as WechatPayScoreOrderVO).totalAmount) }}</template>
          <template #col-createTime="{ row }">{{ fmtTime((row as unknown as WechatPayScoreOrderVO).createTime) }}</template>
          <template #col-actions="{ row }">
            <div class="payscore-actions">
              <ReButton layout="square" icon="View" tip="详情" aria-label="详情" :loading="busyKey === `detail:${(row as unknown as WechatPayScoreOrderVO).outOrderNo}`" :disabled="busyKey !== ''" @click="openDetail(row as unknown as WechatPayScoreOrderVO)" />
              <ReButton layout="square" type="primary" icon="RefreshRight" tip="同步状态" aria-label="同步状态" :loading="busyKey === `sync:${(row as unknown as WechatPayScoreOrderVO).outOrderNo}`" :disabled="busyKey !== ''" @click="runAction('sync', row as unknown as WechatPayScoreOrderVO)" />
              <ReButton layout="square" type="success" icon="Check" tip="完结订单" aria-label="完结订单" :loading="busyKey === `complete:${(row as unknown as WechatPayScoreOrderVO).outOrderNo}`" :disabled="busyKey !== ''" @click="runAction('complete', row as unknown as WechatPayScoreOrderVO)" />
              <ReButton layout="square" type="danger" icon="Close" tip="取消订单" aria-label="取消订单" :loading="busyKey === `cancel:${(row as unknown as WechatPayScoreOrderVO).outOrderNo}`" :disabled="busyKey !== ''" @click="runAction('cancel', row as unknown as WechatPayScoreOrderVO)" />
            </div>
          </template>
        </ReTable>
      </PayTableState>
    </div>

    <el-drawer v-model="detailVisible" title="微信支付分订单详情" size="640px" destroy-on-close>
      <ReDescriptions v-if="detail" :column="detailColumnCount" border size="small" class="pay-desc pay-desc--bordered">
        <ReDescriptionsItem label="商户订单号">{{ detail.outOrderNo || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="服务订单号">{{ detail.serviceOrderNo || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">{{ stateText(detail.state) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="总金额">¥{{ fmtAmount(detail.totalAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="服务标识">{{ detail.serviceId || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="服务介绍">{{ detail.serviceIntroduction || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="创建原因">{{ detail.reason || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="完结原因">{{ detail.finishReason || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="创建时间">{{ fmtTime(detail.createTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="完成时间">{{ fmtTime(detail.completedAt) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="取消时间">{{ fmtTime(detail.cancelledAt) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="更新时间">{{ fmtTime(detail.updateTime) }}</ReDescriptionsItem>
      </ReDescriptions>
    </el-drawer>
  </div>
</template>

<style scoped>
.pay-page--payscore { height: 100%; min-height: 0; }
.pay-card--payscore { display: flex; flex-direction: column; min-height: 0; }
.pay-card--payscore > .pay-table { flex: 1 1 0; min-height: 0; }
.payscore-actions { display: flex; gap: 4px; justify-content: flex-end; }
</style>
