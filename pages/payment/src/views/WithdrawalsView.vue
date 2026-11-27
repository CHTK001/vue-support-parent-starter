<!--
  提现审核页。

  <p>真实对接 /api/wallet/withdraw-approval/*：分页（pageNum/pageSize）、
  通过（POST /{id}/approve，成功消息「审批通过，提现订单已创建」）、
  拒绝（POST /{id}/reject?reason=）、到账确认（POST /{orderNo}/withdrawal/success）、
  提现失败（POST /{orderNo}/withdrawal/fail）。操作均有确认或表单录入。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import { ReFormItem, ReOption, ReAlert, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import {
  type WalletWithdrawApproval,
  approveWithdraw,
  confirmWithdrawFail,
  confirmWithdrawSuccess,
  fetchWithdrawApprovalPage,
  fetchWithdrawApproval,
  rejectWithdraw,
} from "../api/paymentApi";
import {
  WITHDRAW_APPROVAL_STATUSES,
  WITHDRAW_APPROVAL_TAG,
  type TagType,
  fmtAmount,
  fmtTime,
} from "./payCommon";

const filters = reactive({ status: "", keyword: "" });
const rows = ref<WalletWithdrawApproval[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const withdrawalTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

/**
 * 关键词过滤：后端 /wallet/withdraw-approval/page 只接受 pageNum/pageSize/status，
 * 因此单号、商户、用户、收款人只在「当前页」做前端过滤，界面已明确标注「本页」。
 */
const displayRows = computed<WalletWithdrawApproval[]>(() => {
  const kw = filters.keyword.trim().toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) => {
    const haystack = [
      row.withdrawNo ?? "",
      String(row.merchantId),
      String(row.userId),
      row.accountName ?? "",
      row.bankName ?? "",
      row.bankAccount ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(kw);
  });
});

const pendingPageCount = computed(() => rows.value.filter((row) => row.status === "PENDING").length);
const approvedPageCount = computed(() => rows.value.filter((row) => row.status === "APPROVED").length);
const rejectedPageCount = computed(() => rows.value.filter((row) => row.status === "REJECTED").length);

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<WalletWithdrawApproval>> {
  loading.value = true;
  try {
    const result = await fetchWithdrawApprovalPage({
      pageNum: page,
      pageSize: size,
      status: filters.status || undefined,
    });
    rows.value = result.data ?? [];
    return { data: displayRows.value, total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载提现审批失败");
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<WalletWithdrawApproval>): void {
  total.value = result.total ?? 0;
}

async function load(page = pageNum.value): Promise<void> {
  await withdrawalTable.value?.goto(page, pageSize.value);
}

function resetFilters(): void {
  filters.status = "";
  filters.keyword = "";
  void load(1);
}

// ---------- 详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detailError = ref("");
const detail = ref<WalletWithdrawApproval | null>(null);

async function openDetail(row: WalletWithdrawApproval): Promise<void> {
  detail.value = null;
  detailError.value = "";
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchWithdrawApproval(row.id);
  } catch (error) {
    detailError.value = error instanceof Error ? error.message : "加载提现申请详情失败";
  } finally {
    detailLoading.value = false;
  }
}

function statusTag(status: string | null): TagType {
  return WITHDRAW_APPROVAL_TAG[status ?? ""] ?? "info";
}

/** 审批通过（二次确认） */
async function onApprove(row: WalletWithdrawApproval): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认通过该提现申请？通过后将创建提现订单（金额 ${fmtAmount(row.amount)} 元）。`,
      "审批通过",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    const message = await approveWithdraw(row.id);
    ElMessage.success(message || "审批通过，提现订单已创建");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "审批失败");
  }
}

// ---------- 拒绝 / 到账确认 / 提现失败 ----------
const opVisible = ref(false);
const opAction = ref<"reject" | "success" | "fail">("reject");
const opRow = ref<WalletWithdrawApproval | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({ reason: "", thirdPartyOrderNo: "" });

const OP_TITLES: Record<typeof opAction.value, string> = {
  reject: "审批拒绝",
  success: "提现到账确认",
  fail: "提现失败记录",
};

function openOperate(action: "reject" | "success" | "fail", row: WalletWithdrawApproval): void {
  opAction.value = action;
  opRow.value = row;
  opForm.reason = "";
  opForm.thirdPartyOrderNo = "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  const row = opRow.value;
  if (!row) return;
  if (opAction.value === "reject" && !opForm.reason.trim()) {
    ElMessage.warning("请填写拒绝原因");
    return;
  }
  opSubmitting.value = true;
  try {
    let message = "";
    if (opAction.value === "reject") {
      message = await rejectWithdraw(row.id, opForm.reason.trim());
    } else if (opAction.value === "success") {
      message = await confirmWithdrawSuccess(row.withdrawNo ?? "", opForm.thirdPartyOrderNo.trim() || undefined);
    } else {
      message = await confirmWithdrawFail(row.withdrawNo ?? "", opForm.reason.trim() || undefined);
    }
    ElMessage.success(message || "操作成功");
    opVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}

</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="匹配申请为分页总数 · 审批计数基于整页，关键词仅过滤表格" :loading="loading" :items="[
      { label: '匹配申请', value: total, unit: '笔' },
      { label: '本页待审批', value: pendingPageCount, unit: '笔', tone: 'brand' },
      { label: '本页已通过', value: approvedPageCount, unit: '笔', tone: 'success' },
      { label: '本页已拒绝', value: rejectedPageCount, unit: '笔' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="提现审批状态快捷筛选">
        <button type="button" :aria-pressed="!filters.status" @click="filters.status = ''; load(1)">全部申请</button>
        <button v-for="s in WITHDRAW_APPROVAL_STATUSES" :key="s.value" type="button" :aria-pressed="filters.status === s.value" @click="filters.status = s.value; load(1)">{{ s.label }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <ReFormItem label="审批状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 160px">
            <ReOption
              v-for="s in WITHDRAW_APPROVAL_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="单号 / 商户ID / 用户ID / 收款人"
            clearable
            style="width: 240px"
          />
        </ReFormItem>
        <div class="pay-filter-actions">
          <ReButton type="primary" :loading="loading" @click="load(1)">查询</ReButton>
          <ReButton @click="resetFilters">重置</ReButton>
        </div>
        <div class="pay-form-tip" style="width: 100%">
          关键词在本页内过滤（后端分页仅支持审批状态筛选）；待审批 {{ pendingPageCount }} 条、已通过
          {{ approvedPageCount }} 条（本页）。
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">提现审核</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <ReTable
        ref="withdrawalTable"
        :loader="loadPage"
        :loading="loading"
        v-model:page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="false"
        :layout-table="{ fill: false, minHeight: 0 }"
        :config="{ selection: { enable: false } }"
        @load="onRowsLoaded"
      >
        <el-table-column label="提现单号" min-width="190" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.withdrawNo ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户ID" width="90" align="center">
          <template #default="{ row }">{{ row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="用户ID" width="90" align="center">
          <template #default="{ row }">{{ row.userId }}</template>
        </el-table-column>
        <el-table-column label="提现金额" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--out">{{ fmtAmount(row.amount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="收款人" width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.accountName ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="银行" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.bankName ?? "-" }} {{ row.bankAccount ?? "" }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <ReTag :type="statusTag(row.status)" size="small">
              {{ row.status ?? "-" }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column prop="operator" label="审批人" width="100">
          <template #default="{ row }">{{ row.operator ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="审批时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.approveTime) }}</template>
        </el-table-column>
        <el-table-column label="申请时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="280" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
            <template v-if="row.status === 'PENDING'">
              <ReButton layout="square" type="success" icon="Check" tip="通过" @click="onApprove(row)" />
              <ReButton layout="square" type="danger" icon="Close" tip="拒绝" @click="openOperate('reject', row)" />
            </template>
            <template v-else-if="row.status === 'APPROVED'">
              <ReButton layout="square" type="primary" icon="CircleCheck" tip="到账确认" @click="openOperate('success', row)" />
              <ReButton layout="square" type="danger" icon="CircleClose" tip="提现失败" @click="openOperate('fail', row)" />
            </template>
            <span v-else class="pay-form-tip">无可执行操作</span>
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无提现审批单</div>
        </template>
      </ReTable>
    </div>

    <!-- 拒绝 / 到账确认 / 提现失败 对话框 -->
    <ReDialog
      v-model="opVisible"
      :title="`${OP_TITLES[opAction]}${opRow?.withdrawNo ? '：' + opRow.withdrawNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px">
        <ReFormItem v-if="opAction === 'reject' || opAction === 'fail'" label="原因">
          <el-input
            v-model="opForm.reason"
            :placeholder="opAction === 'reject' ? '拒绝原因（必填）' : '失败原因'"
            style="width: 260px"
          />
        </ReFormItem>
        <ReFormItem v-if="opAction === 'success'" label="第三方单号">
          <el-input v-model="opForm.thirdPartyOrderNo" placeholder="第三方打款单号" style="width: 260px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="opVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="opSubmitting" @click="submitOperate">确认</ReButton>
      </template>
    </ReDialog>

    <!-- 提现单详情对话框 -->
    <ReDrawer v-model="detailVisible" title="提现申请详情" size="720px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading" class="pay-detail">
      <ReAlert v-if="detailError" :title="detailError" type="error" show-icon :closable="false" />
      <ReDescriptions v-if="detail" :column="2" border size="small">
        <ReDescriptionsItem label="提现单号">{{ detail.withdrawNo ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">
          <ReTag :type="statusTag(detail.status)" size="small">{{ detail.status ?? "-" }}</ReTag>
        </ReDescriptionsItem>
        <ReDescriptionsItem label="商户ID">{{ detail.merchantId }}</ReDescriptionsItem>
        <ReDescriptionsItem label="用户ID">{{ detail.userId }}</ReDescriptionsItem>
        <ReDescriptionsItem label="提现金额">
          <span class="pay-amount pay-amount--out">{{ fmtAmount(detail.amount) }}</span>
        </ReDescriptionsItem>
        <ReDescriptionsItem label="收款人">{{ detail.accountName ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="开户银行">{{ detail.bankName ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="银行账号">{{ detail.bankAccount ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="审批人">{{ detail.operator ?? "-" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="审批时间">{{ fmtTime(detail.approveTime) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="申请时间">{{ fmtTime(detail.createdAt) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="更新时间">{{ fmtTime(detail.updatedAt) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="备注" :span="2">{{ detail.remark ?? "-" }}</ReDescriptionsItem>
      </ReDescriptions>
      <div v-else-if="!detailLoading && !detailError" class="pay-empty">暂无详情</div>
      </div>
    </ReDrawer>
  </div>
</template>
