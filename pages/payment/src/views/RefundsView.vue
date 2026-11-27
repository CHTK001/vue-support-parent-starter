<!--
  退款管理页。

  <p>真实对接 /api/refund/page（pageNum/pageSize）与 PUT /api/refund/{id}/success|fail。
  标记成功/失败走表单确认，写入后刷新列表。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import PaymentSummary from "../components/PaymentSummary.vue";
import {
  REFUND_STATUSES,
  type RefundOrderVO,
  type RefundOperateDTO,
  fetchRefundDetail,
  fetchRefundPage,
  operateRefund,
} from "../api/paymentApi";
import { REFUND_STATUS_TAG, type TagType, fmtAmount, fmtTime, sumDecimalStrings } from "./payCommon";

const filters = reactive({
  merchantId: "",
  orderNo: "",
  refundNo: "",
  status: "",
});
const rows = ref<RefundOrderVO[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);

async function load(page = pageNum.value): Promise<void> {
  loading.value = true;
  try {
    const result = await fetchRefundPage({
      pageNum: page,
      pageSize: pageSize.value,
      merchantId: filters.merchantId ? Number(filters.merchantId) : undefined,
      orderNo: filters.orderNo.trim() || undefined,
      refundNo: filters.refundNo.trim() || undefined,
      status: filters.status || undefined,
    });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    pageNum.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载退款单失败");
  } finally {
    loading.value = false;
  }
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.orderNo = "";
  filters.refundNo = "";
  filters.status = "";
  void load(1);
}

// ---------- 退款单操作 ----------
const opVisible = ref(false);
const opAction = ref<"success" | "fail">("success");
const opRow = ref<RefundOrderVO | null>(null);
const opSubmitting = ref(false);
const opForm = reactive({
  operator: "admin",
  remark: "",
  refundAmount: "",
  thirdPartyRefundNo: "",
});

function openOperate(action: "success" | "fail", row: RefundOrderVO): void {
  opAction.value = action;
  opRow.value = row;
  opForm.operator = "admin";
  opForm.remark = "";
  // 退款金额取自退款单本身，只读展示：金额在申请时已锁定，
  // 由列表侧临时改写会与真实资金流水不符（后端 refundFail 只用 remark 作为失败原因）。
  opForm.refundAmount = row.refundAmount == null ? "" : String(row.refundAmount);
  opForm.thirdPartyRefundNo = row.thirdPartyRefundNo ?? "";
  opVisible.value = true;
}

async function submitOperate(): Promise<void> {
  const row = opRow.value;
  if (!row) return;
  if (opAction.value === "fail" && !opForm.remark.trim()) {
    ElMessage.warning("请填写退款失败原因");
    return;
  }
  const body: RefundOperateDTO = {
    operator: opForm.operator || undefined,
    remark: opForm.remark.trim() || undefined,
    refundAmount: opForm.refundAmount || undefined,
    thirdPartyRefundNo: opForm.thirdPartyRefundNo || undefined,
  };
  opSubmitting.value = true;
  try {
    await operateRefund(row.id, opAction.value, body);
    ElMessage.success(opAction.value === "success" ? "已标记退款成功" : "已标记退款失败");
    opVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "操作失败");
  } finally {
    opSubmitting.value = false;
  }
}

// ---------- 详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<RefundOrderVO | null>(null);

async function openDetail(row: RefundOrderVO): Promise<void> {
  detail.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchRefundDetail(row.id);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载退款单详情失败");
  } finally {
    detailLoading.value = false;
  }
}

function statusTag(status: string): TagType {
  return REFUND_STATUS_TAG[status] ?? "info";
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
        <h1 class="pay-hero__title">退款管理</h1>
        <p class="pay-hero__description">关联原支付订单查看退款进度；登记结果前核对金额、原因与第三方退款单号。</p>
      </div>
      <div class="pay-hero__aside"><span class="pay-hero__mark">RF</span><span>退款案卷</span></div>
    </header>
    <PaymentSummary scope="当前查询 · 退款金额仅汇总本页" :loading="loading" :items="[
      { label: '匹配退款单', value: total, unit: '笔' },
      { label: '本页退款金额', value: sumDecimalStrings(rows.map((row: RefundOrderVO) => row.refundAmount)), unit: '元', tone: 'brand' },
      { label: '本页处理中', value: rows.filter((row: RefundOrderVO) => row.status === 'PROCESSING').length, unit: '笔' },
      { label: '本页失败', value: rows.filter((row: RefundOrderVO) => row.status === 'FAILED').length, unit: '笔', tone: 'danger' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="退款状态快捷筛选">
        <button type="button" :aria-pressed="!filters.status" @click="filters.status = ''; load(1)">全部退款</button>
        <button v-for="s in REFUND_STATUSES" :key="s.value" type="button" :aria-pressed="filters.status === s.value" @click="filters.status = s.value; load(1)">{{ s.label }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <el-form-item label="退款单号">
          <el-input
            v-model="filters.refundNo"
            placeholder="退款单号"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="订单号">
          <el-input
            v-model="filters.orderNo"
            placeholder="订单号"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 140px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="filters.status" placeholder="全部" clearable style="width: 150px">
            <el-option
              v-for="s in REFUND_STATUSES"
              :key="s.value"
              :label="s.label"
              :value="s.value"
            />
          </el-select>
        </el-form-item>
        <div class="pay-filter-actions">
          <el-button type="primary" :loading="loading" @click="load(1)">查询</el-button>
          <el-button @click="resetFilters">重置</el-button>
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">退款管理</span>
        <span class="pay-toolbar-tip">共 {{ total }} 条</span>
      </div>
      <el-table v-loading="loading" :data="rows" class="pay-table" border stripe>
        <el-table-column label="退款单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.refundNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="订单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.orderNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.merchantName ?? row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="退款金额" width="120" align="right">
          <template #default="{ row }">
            <span class="pay-amount pay-amount--out">{{ fmtAmount(row.refundAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status)" size="small">
              {{ row.statusDesc ?? row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="退款原因" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.reason ?? "-" }}</template>
        </el-table-column>
        <el-table-column prop="operator" label="操作人" width="100">
          <template #default="{ row }">{{ row.operator ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">详情</el-button>
            <el-button link type="success" @click="openOperate('success', row)">标记成功</el-button>
            <el-button link type="danger" @click="openOperate('fail', row)">标记失败</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无退款单</div>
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

    <!-- 退款单操作对话框 -->
    <el-dialog
      v-model="opVisible"
      :title="`${opAction === 'success' ? '标记退款成功' : '标记退款失败'}${opRow ? '：' + opRow.refundNo : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="130px">
        <el-form-item label="操作人">
          <el-input v-model="opForm.operator" placeholder="操作人" style="width: 260px" />
        </el-form-item>
        <el-form-item label="退款金额">
          <el-input v-model="opForm.refundAmount" readonly placeholder="退款金额（元）" style="width: 260px" />
        </el-form-item>
        <el-form-item label="第三方退款单号">
          <el-input v-model="opForm.thirdPartyRefundNo" placeholder="第三方退款单号" style="width: 260px" />
        </el-form-item>
        <el-form-item :label="opAction === 'fail' ? '失败原因' : '备注'" :required="opAction === 'fail'">
          <el-input
            v-model="opForm.remark"
            type="textarea"
            :rows="2"
            :placeholder="opAction === 'fail' ? '请填写退款失败原因（必填）' : '备注（可选）'"
            style="width: 300px"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="opVisible = false">取消</el-button>
        <el-button type="primary" :loading="opSubmitting" @click="submitOperate">确认</el-button>
      </template>
    </el-dialog>

    <!-- 退款单详情对话框 -->
    <el-drawer v-model="detailVisible" title="退款单详情" size="760px" class="pay-drawer" destroy-on-close>
      <div v-loading="detailLoading" class="pay-detail">
        <template v-if="detail">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="退款单号">{{ detail.refundNo }}</el-descriptions-item>
            <el-descriptions-item label="订单号">{{ detail.orderNo }}</el-descriptions-item>
            <el-descriptions-item label="商户">
              {{ detail.merchantName ?? detail.merchantId }}
            </el-descriptions-item>
            <el-descriptions-item label="状态">
              <el-tag :type="statusTag(detail.status)" size="small">
                {{ detail.statusDesc ?? detail.status }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="退款金额">
              <span class="pay-amount pay-amount--out">{{ fmtAmount(detail.refundAmount) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="第三方退款单号">
              {{ detail.thirdPartyRefundNo ?? "-" }}
            </el-descriptions-item>
            <el-descriptions-item label="退款原因">{{ detail.reason ?? "-" }}</el-descriptions-item>
            <el-descriptions-item label="操作人">{{ detail.operator ?? "-" }}</el-descriptions-item>
            <el-descriptions-item label="创建时间">{{ fmtTime(detail.createdAt) }}</el-descriptions-item>
            <el-descriptions-item label="更新时间">{{ fmtTime(detail.updatedAt) }}</el-descriptions-item>
            <el-descriptions-item label="回调状态">{{ detail.notifyStatus ?? "-" }}</el-descriptions-item>
            <el-descriptions-item label="源订单状态">
              {{ detail.sourceOrderStatusDesc ?? detail.sourceOrderStatus ?? "-" }}
            </el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ detail.remark ?? "-" }}</el-descriptions-item>
            <el-descriptions-item label="请求报文" :span="2">
              <pre class="pay-payload">{{ detail.requestPayload ?? "-" }}</pre>
            </el-descriptions-item>
            <el-descriptions-item label="响应报文" :span="2">
              <pre class="pay-payload">{{ detail.responsePayload ?? "-" }}</pre>
            </el-descriptions-item>
          </el-descriptions>
        </template>
        <div v-else class="pay-empty">暂无详情</div>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-drawer>
  </div>
</template>
