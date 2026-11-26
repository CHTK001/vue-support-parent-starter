<!--
  提现审核页。

  <p>真实对接 /api/wallet/withdraw-approval/*：分页（pageNum/pageSize）、
  通过（POST /{id}/approve，成功消息「审批通过，提现订单已创建」）、
  拒绝（POST /{id}/reject?reason=）、到账确认（POST /{orderNo}/withdrawal/success）、
  提现失败（POST /{orderNo}/withdrawal/fail）。操作均有确认或表单录入。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import PaymentSummary from "../components/PaymentSummary.vue";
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

async function load(page = pageNum.value): Promise<void> {
  loading.value = true;
  try {
    const result = await fetchWithdrawApprovalPage({
      pageNum: page,
      pageSize: pageSize.value,
      status: filters.status || undefined,
    });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    pageNum.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载提现审批失败");
  } finally {
    loading.value = false;
  }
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

onMounted(() => {
  void load(1);
});
</script>

<template>
  <div class="pay-page">
    <header class="pay-hero">
      <div class="pay-hero__copy">
        <p class="pay-hero__eyebrow">Payment operations</p>
        <h1 class="pay-hero__title">提现审核</h1>
        <p class="pay-hero__description">优先处理待审批申请，随后回看到账结果。关键词匹配和状态统计限定在当前页。</p>
      </div>
      <div class="pay-hero__aside"><span class="pay-hero__mark">WD</span><span>审核队列</span></div>
    </header>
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
        <el-form-item label="审批状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 160px">
            <el-option
              v-for="s in WITHDRAW_APPROVAL_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="单号 / 商户ID / 用户ID / 收款人"
            clearable
            style="width: 240px"
          />
        </el-form-item>
        <div class="pay-filter-actions">
          <el-button type="primary" :loading="loading" @click="load(1)">查询</el-button>
          <el-button @click="resetFilters">重置</el-button>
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
      <el-table v-loading="loading" :data="displayRows" class="pay-table" border stripe>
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
            <el-tag :type="statusTag(row.status)" size="small">
              {{ row.status ?? "-" }}
            </el-tag>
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
            <el-button link type="primary" @click="openDetail(row)">详情</el-button>
            <template v-if="row.status === 'PENDING'">
              <el-button link type="success" @click="onApprove(row)">通过</el-button>
              <el-button link type="danger" @click="openOperate('reject', row)">拒绝</el-button>
            </template>
            <template v-else-if="row.status === 'APPROVED'">
              <el-button link type="primary" @click="openOperate('success', row)">到账确认</el-button>
              <el-button link type="danger" @click="openOperate('fail', row)">提现失败</el-button>
            </template>
            <span v-else class="pay-form-tip">无可执行操作</span>
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无提现审批单</div>
        </template>
      </el-table>
      <div class="pay-pagination">
        <el-pagination
          v-model:current-page="pageNum"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="(p: number) => load(p)"
          @size-change="(s: number) => { pageSize = s; load(1); }"
        />
      </div>
    </div>

    <!-- 拒绝 / 到账确认 / 提现失败 对话框 -->
    <el-dialog
      v-model="opVisible"
      :title="`${OP_TITLES[opAction]}${opRow?.withdrawNo ? '：' + opRow.withdrawNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px">
        <el-form-item v-if="opAction === 'reject' || opAction === 'fail'" label="原因">
          <el-input
            v-model="opForm.reason"
            :placeholder="opAction === 'reject' ? '拒绝原因（必填）' : '失败原因'"
            style="width: 260px"
          />
        </el-form-item>
        <el-form-item v-if="opAction === 'success'" label="第三方单号">
          <el-input v-model="opForm.thirdPartyOrderNo" placeholder="第三方打款单号" style="width: 260px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="opVisible = false">取消</el-button>
        <el-button type="primary" :loading="opSubmitting" @click="submitOperate">确认</el-button>
      </template>
    </el-dialog>

    <!-- 提现单详情对话框 -->
    <el-drawer v-model="detailVisible" title="提现申请详情" size="720px" class="pay-drawer" destroy-on-close>
      <div v-loading="detailLoading" class="pay-detail">
      <el-alert v-if="detailError" :title="detailError" type="error" show-icon :closable="false" />
      <el-descriptions v-if="detail" :column="2" border size="small">
        <el-descriptions-item label="提现单号">{{ detail.withdrawNo ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="statusTag(detail.status)" size="small">{{ detail.status ?? "-" }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="商户ID">{{ detail.merchantId }}</el-descriptions-item>
        <el-descriptions-item label="用户ID">{{ detail.userId }}</el-descriptions-item>
        <el-descriptions-item label="提现金额">
          <span class="pay-amount pay-amount--out">{{ fmtAmount(detail.amount) }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="收款人">{{ detail.accountName ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="开户银行">{{ detail.bankName ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="银行账号">{{ detail.bankAccount ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="审批人">{{ detail.operator ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="审批时间">{{ fmtTime(detail.approveTime) }}</el-descriptions-item>
        <el-descriptions-item label="申请时间">{{ fmtTime(detail.createdAt) }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{ fmtTime(detail.updatedAt) }}</el-descriptions-item>
        <el-descriptions-item label="备注" :span="2">{{ detail.remark ?? "-" }}</el-descriptions-item>
      </el-descriptions>
      <div v-else-if="!detailLoading && !detailError" class="pay-empty">暂无详情</div>
      </div>
    </el-drawer>
  </div>
</template>
