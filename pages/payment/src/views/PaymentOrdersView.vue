<!--
  支付订单管理页。

  <p>真实对接 /api/order/*：分页列表（page/size 命名）、详情、状态日志、
  状态操作（发起支付/支付成功/支付失败/完成/取消/退款申请）。全部为后端
  契约端点，无 mock；操作均需二次确认或表单录入，写入后刷新列表。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { ArrowDown } from "@element-plus/icons-vue";
import { reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import { ReFormItem, ReOption, ReDropdown, ReDropdownMenu, ReDropdownItem, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import {
  ORDER_STATES,
  type OrderStateLogVO,
  type OrderVO,
  cancelOrder,
  enumLabel,
  fetchOrderLogs,
  fetchOrderPage,
  fetchOrderDetail,
  operateOrder,
  refundOrder,
} from "../api/paymentApi";
import {
  CHANNEL_TYPES,
  CHANNEL_TYPE_TAG,
  ORDER_STATE_TAG,
  sumDecimalStrings,
  type TagType,
  fmtAmount,
  fmtTime,
} from "./payCommon";

/** 列表查询条件（merchantId 输入框存字符串，请求时转数字） */
const filters = reactive({ orderNo: "", merchantId: "", status: "" });
const rows = ref<OrderVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const orderTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<OrderVO>> {
  loading.value = true;
  try {
    const result = await fetchOrderPage({
      page,
      size,
      orderNo: filters.orderNo.trim() || undefined,
      merchantId: filters.merchantId ? Number(filters.merchantId) : undefined,
      status: filters.status || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载订单失败");
    return { data: [], total: 0 };
  } finally {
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

function resetFilters(): void {
  filters.orderNo = "";
  filters.merchantId = "";
  filters.status = "";
  void load(1);
}

// ---------- 详情与日志 ----------
const detailVisible = ref(false);
const detailRow = ref<OrderVO | null>(null);
const detailLogs = ref<OrderStateLogVO[]>([]);
const detailLoading = ref(false);

async function openDetail(row: OrderVO): Promise<void> {
  detailRow.value = row;
  detailLogs.value = [];
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    const results = await Promise.allSettled([fetchOrderDetail(row.id), fetchOrderLogs(row.id)]);
    const [fresh, logs] = results;
    if (fresh.status === "fulfilled") detailRow.value = fresh.value;
    if (logs.status === "fulfilled") detailLogs.value = logs.value;
    if (results.some((result) => result.status === "rejected")) ElMessage.warning("订单详情或状态日志加载失败，请关闭后重试");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载订单详情失败");
  } finally {
    detailLoading.value = false;
  }
}

// ---------- 状态操作 ----------
type OrderAction = "pay-start" | "pay-success" | "pay-fail" | "complete" | "cancel" | "refund";

const ACTION_TITLES: Record<OrderAction, string> = {
  "pay-start": "发起支付",
  "pay-success": "标记支付成功",
  "pay-fail": "标记支付失败",
  complete: "完成订单",
  cancel: "取消订单",
  refund: "订单退款申请",
};

const opVisible = ref(false);
const opAction = ref<OrderAction>("pay-start");
const opRow = ref<OrderVO | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({
  operator: "admin",
  remark: "",
  paidAmount: "",
  thirdPartyOrderNo: "",
  refund: true,
  refundAmount: "",
  refundReason: "",
});

function openOperate(action: OrderAction, row: OrderVO): void {
  opAction.value = action;
  opRow.value = row;
  opForm.operator = "admin";
  opForm.remark = "";
  opForm.paidAmount = row.paidAmount != null ? String(row.paidAmount) : row.orderAmount != null ? String(row.orderAmount) : "";
  opForm.thirdPartyOrderNo = "";
  opForm.refund = true;
  opForm.refundAmount = row.refundAmount && Number(row.refundAmount) > 0
    ? String(row.refundAmount)
    : row.paidAmount != null ? String(row.paidAmount) : "";
  opForm.refundReason = "";
  opVisible.value = true;
}

function onCommand(command: string, row: OrderVO): void {
  openOperate(command as OrderAction, row);
}

async function submitOperate(): Promise<void> {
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
    } else if (opAction.value === "cancel") {
      await cancelOrder(
        row.id,
        opForm.refund,
        { operator: opForm.operator || undefined, remark: opForm.remark || undefined },
      );
    } else {
      await operateOrder(row.id, opAction.value, {
        operator: opForm.operator || undefined,
        remark: opForm.remark || undefined,
        paidAmount: opAction.value === "pay-success" ? opForm.paidAmount || undefined : undefined,
        thirdPartyOrderNo:
          opAction.value === "pay-success" ? opForm.thirdPartyOrderNo || undefined : undefined,
      });
    }
    ElMessage.success(`${ACTION_TITLES[opAction.value]}成功`);
    opVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}

function statusTag(status: string): TagType {
  return ORDER_STATE_TAG[status] ?? "info";
}

</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="当前查询 · 金额仅汇总本页订单" :loading="loading" :items="[
      { label: '匹配订单', value: total, unit: '笔' },
      { label: '本页订单金额', value: sumDecimalStrings(rows.map((row: OrderVO) => row.orderAmount)), unit: '元', tone: 'brand' },
      { label: '本页实付金额', value: sumDecimalStrings(rows.map((row: OrderVO) => row.paidAmount)), unit: '元' },
      { label: '本页待支付', value: rows.filter((row: OrderVO) => row.status === 'PENDING').length, unit: '笔' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="订单状态快捷筛选">
        <button type="button" :aria-pressed="!filters.status" @click="filters.status = ''; load(1)">全部订单</button>
        <button v-for="state in ORDER_STATES" :key="state.value" type="button" :aria-pressed="filters.status === state.value" @click="filters.status = state.value; load(1)">{{ state.label }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <ReFormItem label="订单号">
          <el-input
            v-model="filters.orderNo"
            placeholder="订单号"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </ReFormItem>
        <ReFormItem label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 140px"
            @keyup.enter="load(1)"
          />
        </ReFormItem>
        <ReFormItem label="订单状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 160px">
            <ReOption
              v-for="state in ORDER_STATES"
              :key="state.value"
              :label="state.label"
              :value="state.value"
            />
          </el-select>
        </ReFormItem>
        <div class="pay-filter-actions">
          <ReButton type="primary" :loading="loading" @click="load(1)">查询</ReButton>
          <ReButton @click="resetFilters">重置</ReButton>
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付订单</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <ReTable
        ref="orderTable"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNo"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="false"
        :layout-table="{ fill: false, minHeight: 0 }"
        :config="{ selection: { enable: false } }"
        @load="onRowsLoaded"
      >
        <el-table-column label="订单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.orderNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.merchantName ?? row.merchantId }}
          </template>
        </el-table-column>
        <el-table-column label="渠道" width="110">
          <template #default="{ row }">
            <ReTag v-if="row.channelType" :type="CHANNEL_TYPE_TAG[row.channelType] ?? 'info'" size="small">
              {{ enumLabel(CHANNEL_TYPES, row.channelType) }}
            </ReTag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column prop="subject" label="商品 subject" min-width="150" show-overflow-tooltip />
        <el-table-column label="订单金额" width="110" align="right">
          <template #default="{ row }">
            <span class="pay-amount">{{ fmtAmount(row.orderAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="已付金额" width="110" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--in">{{ fmtAmount(row.paidAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="退款金额" width="110" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--out">{{ fmtAmount(row.refundAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <ReTag :type="statusTag(row.status)" size="small">
              {{ row.statusDesc ?? enumLabel(ORDER_STATES, row.status) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="支付时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.payTime) }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="210" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
            <ReDropdown trigger="click" @command="(cmd: string) => onCommand(cmd, row)">
              <ReButton layout="square" icon="MoreFilled" tip="状态操作" />
              <template #dropdown>
                <ReDropdownMenu>
                  <ReDropdownItem command="pay-start">发起支付</ReDropdownItem>
                  <ReDropdownItem command="pay-success">标记支付成功</ReDropdownItem>
                  <ReDropdownItem command="pay-fail">标记支付失败</ReDropdownItem>
                  <ReDropdownItem command="complete">完成订单</ReDropdownItem>
                  <ReDropdownItem command="cancel">取消订单</ReDropdownItem>
                  <ReDropdownItem command="refund" divided>退款申请</ReDropdownItem>
                </ReDropdownMenu>
              </template>
            </ReDropdown>
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无订单数据</div>
        </template>
      </ReTable>
    </div>

    <!-- 订单详情 + 状态日志 -->
    <ReDrawer v-model="detailVisible" title="订单详情" size="760px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
      <ReDescriptions v-if="detailRow" :column="2" border size="small" class="pay-desc">
        <ReDescriptionsItem label="订单号">{{ detailRow.orderNo }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户订单号">{{ detailRow.businessOrderNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户">{{ detailRow.merchantName ?? detailRow.merchantId }}</ReDescriptionsItem>
        <ReDescriptionsItem label="用户ID">{{ detailRow.userId ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="渠道">
          {{ detailRow.channelName ?? detailRow.channelType ?? "-" }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="渠道类型">
          {{ enumLabel(CHANNEL_TYPES, detailRow.channelType) }}
        </ReDescriptionsItem>
        <ReDescriptionsItem label="订单金额">{{ fmtAmount(detailRow.orderAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="已付金额">{{ fmtAmount(detailRow.paidAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="退款金额">{{ fmtAmount(detailRow.refundAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="优惠金额">{{ fmtAmount(detailRow.discountAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="币种">{{ detailRow.currency ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">
          <ReTag :type="statusTag(detailRow.status)" size="small">
            {{ detailRow.statusDesc ?? enumLabel(ORDER_STATES, detailRow.status) }}
          </ReTag>
        </ReDescriptionsItem>
        <ReDescriptionsItem label="商品 subject" :span="2">{{ detailRow.subject ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="第三方单号">{{ detailRow.thirdPartyOrderNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="回调地址">{{ detailRow.notifyUrl ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="过期时间">{{ fmtTime(detailRow.expireTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="支付时间">{{ fmtTime(detailRow.payTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="完成时间">{{ fmtTime(detailRow.completeTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="退款时间">{{ fmtTime(detailRow.refundTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="备注" :span="2">{{ detailRow.remark ?? "-" }}</ReDescriptionsItem>
      </ReDescriptions>

      <div class="pay-toolbar" style="margin-top: 4px">
        <span class="pay-toolbar-title">状态日志</span>
      </div>
      <div v-loading="detailLoading">
        <el-timeline v-if="detailLogs.length" style="padding-left: 4px">
          <el-timeline-item
            v-for="log in detailLogs"
            :key="log.id"
            :timestamp="fmtTime(log.createdAt)"
            placement="top"
          >
            <div>
              <ReTag size="small" type="info">{{ log.fromState ?? "-" }}</ReTag>
              <span style="margin: 0 4px">→</span>
              <ReTag size="small">{{ log.toState ?? "-" }}</ReTag>
              <span style="margin-left: 4px; color: var(--text-secondary)">{{ log.event ?? "" }}</span>
            </div>
            <div class="pay-form-tip">
              {{ log.operator ?? "-" }}<template v-if="log.remark"> · {{ log.remark }}</template>
            </div>
          </el-timeline-item>
        </el-timeline>
        <div v-else-if="!detailLoading" class="pay-empty">暂无状态日志</div>
      </div>
      </div>
    </ReDrawer>

    <!-- 状态操作对话框 -->
    <ReDialog
      v-model="opVisible"
      :title="`${ACTION_TITLES[opAction]}${opRow ? '：' + opRow.orderNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px">
        <ReFormItem label="操作人">
          <el-input v-model="opForm.operator" placeholder="操作人" style="width: 260px" />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'pay-success'" label="实付金额">
          <el-input v-model="opForm.paidAmount" placeholder="实付金额（元）" style="width: 260px" />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'pay-success'" label="第三方单号">
          <el-input v-model="opForm.thirdPartyOrderNo" placeholder="第三方支付单号" style="width: 260px" />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'cancel'" label="已支付先退款">
          <el-switch v-model="opForm.refund" />
          <span class="pay-form-tip" style="margin-left: 4px">开启后已支付订单将先退款再取消</span>
        </ReFormItem>
        <ReFormItem v-if="opAction === 'refund'" label="退款金额">
          <el-input v-model="opForm.refundAmount" placeholder="退款金额（元）" style="width: 260px" />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'refund'" label="退款原因">
          <el-input v-model="opForm.refundReason" placeholder="退款原因" style="width: 260px" />
        </ReFormItem>
        <ReFormItem v-if="opAction !== 'refund'" label="备注">
          <el-input v-model="opForm.remark" placeholder="备注" style="width: 260px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="opVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="opSubmitting" @click="submitOperate">确认</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
