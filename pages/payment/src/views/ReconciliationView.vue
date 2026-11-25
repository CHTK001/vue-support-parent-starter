<!--
  渠道对账页。

  <p>真实对接 /api/reconciliation/*：对账单分页（pageNum/pageSize）、
  触发对账（POST /run，可按商户/渠道/账期）、差异分页、单据差异明细。
  对账执行、差异判定均为后端业务，前端只做触发与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import {
  type ReconciliationDiffVO,
  type ReconciliationStatementVO,
  type ReconciliationTriggerDTO,
  fetchDiffPage,
  fetchStatementDiffs,
  fetchStatementPage,
  runReconciliation,
} from "../api/paymentApi";
import { CHANNEL_TYPES, RECON_DIFF_TYPES, RECON_DIFF_TAG, RECON_STATUSES, RECON_STATUS_TAG, enumLabel, fmtAmount, fmtTime, type TagType } from "./payCommon";

const activeTab = ref("statements");

// ==================== 对账单 ====================
const filters = reactive({ merchantId: "", channelType: "", billDateFrom: "", billDateTo: "", status: "" });
const rows = ref<ReconciliationStatementVO[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(10);
const loading = ref(false);

async function load(page = pageNum.value): Promise<void> {
  loading.value = true;
  try {
    const result = await fetchStatementPage({
      pageNum: page,
      pageSize: pageSize.value,
      merchantId: filters.merchantId ? Number(filters.merchantId) : undefined,
      channelType: filters.channelType || undefined,
      billDateFrom: filters.billDateFrom || undefined,
      billDateTo: filters.billDateTo || undefined,
      status: filters.status || undefined,
    });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    pageNum.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载对账单失败");
  } finally {
    loading.value = false;
  }
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.channelType = "";
  filters.billDateFrom = "";
  filters.billDateTo = "";
  filters.status = "";
  void load(1);
}

function statusTag(status: string): TagType {
  return RECON_STATUS_TAG[status] ?? "info";
}

// ---------- 触发对账 ----------
const runVisible = ref(false);
const runSubmitting = ref(false);
const runForm = reactive({ merchantId: "", channelType: "", billDate: "" });

function openRun(): void {
  runForm.merchantId = "";
  runForm.channelType = "";
  runForm.billDate = "";
  runVisible.value = true;
}

async function submitRun(): Promise<void> {
  runSubmitting.value = true;
  try {
    const body: ReconciliationTriggerDTO = {
      merchantId: runForm.merchantId ? Number(runForm.merchantId) : undefined,
      channelType: runForm.channelType || undefined,
      billDate: runForm.billDate || undefined,
    };
    const created = await runReconciliation(body);
    ElMessage.success(`对账执行完成，生成 ${created.length} 张对账单`);
    runVisible.value = false;
    activeTab.value = "statements";
    await load(1);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "触发对账失败");
  } finally {
    runSubmitting.value = false;
  }
}

/** 单据差异明细 */
const detailVisible = ref(false);
const detailStatement = ref<ReconciliationStatementVO | null>(null);
const detailRows = ref<ReconciliationDiffVO[]>([]);
const detailLoading = ref(false);

async function openDetail(row: ReconciliationStatementVO): Promise<void> {
  detailStatement.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detailRows.value = await fetchStatementDiffs(row.statementNo);
  } catch (error) {
    detailRows.value = [];
    ElMessage.error(error instanceof Error ? error.message : "加载差异明细失败");
  } finally {
    detailLoading.value = false;
  }
}

function diffTag(type: string): TagType {
  return RECON_DIFF_TAG[type] ?? "info";
}

// ==================== 差异列表 ====================
const dFilters = reactive({ statementNo: "", merchantId: "", channelType: "", diffType: "" });
const dRows = ref<ReconciliationDiffVO[]>([]);
const dTotal = ref(0);
const dPageNum = ref(1);
const dPageSize = ref(10);
const dLoading = ref(false);

async function loadDiffs(page = dPageNum.value): Promise<void> {
  dLoading.value = true;
  try {
    const result = await fetchDiffPage({
      pageNum: page,
      pageSize: dPageSize.value,
      statementNo: dFilters.statementNo.trim() || undefined,
      merchantId: dFilters.merchantId ? Number(dFilters.merchantId) : undefined,
      channelType: dFilters.channelType || undefined,
      diffType: dFilters.diffType || undefined,
    });
    dRows.value = result.data ?? [];
    dTotal.value = result.total ?? 0;
    dPageNum.value = page;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载对账差异失败");
  } finally {
    dLoading.value = false;
  }
}

function resetDiffFilters(): void {
  dFilters.statementNo = "";
  dFilters.merchantId = "";
  dFilters.channelType = "";
  dFilters.diffType = "";
  void loadDiffs(1);
}

onMounted(() => {
  void load(1);
  void loadDiffs(1);
});
</script>

<template>
  <div class="pay-page">
    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">渠道对账</span>
        <el-button type="primary" @click="openRun">触发对账</el-button>
      </div>

      <el-tabs v-model="activeTab">
        <!-- 对账单 -->
        <el-tab-pane label="对账单" name="statements">
          <el-form inline :model="filters" @submit.prevent>
            <el-form-item label="商户ID">
              <el-input v-model="filters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="load(1)" />
            </el-form-item>
            <el-form-item label="渠道类型">
              <el-select v-model="filters.channelType" placeholder="全部" clearable style="width: 140px">
                <el-option v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="账期起">
              <el-date-picker
                v-model="filters.billDateFrom"
                type="date"
                placeholder="开始日期"
                value-format="YYYY-MM-DD"
                style="width: 150px"
              />
            </el-form-item>
            <el-form-item label="账期止">
              <el-date-picker
                v-model="filters.billDateTo"
                type="date"
                placeholder="结束日期"
                value-format="YYYY-MM-DD"
                style="width: 150px"
              />
            </el-form-item>
            <el-form-item label="状态">
              <el-select v-model="filters.status" placeholder="全部" clearable style="width: 130px">
                <el-option v-for="s in RECON_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="loading" @click="load(1)">查询</el-button>
              <el-button @click="resetFilters">重置</el-button>
            </el-form-item>
          </el-form>

          <el-table v-loading="loading" :data="rows" class="pay-table" border stripe>
            <el-table-column label="对账单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.statementNo }}</span></template>
            </el-table-column>
            <el-table-column label="商户ID" width="90" align="center">
              <template #default="{ row }">{{ row.merchantId }}</template>
            </el-table-column>
            <el-table-column label="渠道类型" width="110">
              <template #default="{ row }">{{ enumLabel(CHANNEL_TYPES, row.channelType) }}</template>
            </el-table-column>
            <el-table-column label="账期" width="110">
              <template #default="{ row }">{{ row.billDate ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="渠道笔数" width="100" align="right">
              <template #default="{ row }">{{ row.channelCount ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="渠道金额" width="120" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.channelAmount) }}</span></template>
            </el-table-column>
            <el-table-column label="本地笔数" width="100" align="right">
              <template #default="{ row }">{{ row.localCount ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="本地金额" width="120" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.localAmount) }}</span></template>
            </el-table-column>
            <el-table-column label="差异数" width="90" align="center">
              <template #default="{ row }">
                <el-tag :type="(row.diffCount ?? 0) > 0 ? 'danger' : 'success'" size="small">
                  {{ row.diffCount ?? 0 }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="statusTag(row.status)" size="small">{{ row.statusDesc ?? row.status }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="失败原因" min-width="140" show-overflow-tooltip>
              <template #default="{ row }">{{ row.failReason ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="生成时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="100" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openDetail(row)">差异明细</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无对账单</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <el-pagination
              v-model:current-page="pageNum"
              v-model:page-size="pageSize"
              :total="total"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next"
              background
              @current-change="(p: number) => load(p)"
              @size-change="(s: number) => { pageSize = s; load(1); }"
            />
          </div>
        </el-tab-pane>

        <!-- 差异列表 -->
        <el-tab-pane label="对账差异" name="diffs">
          <el-form inline :model="dFilters" @submit.prevent>
            <el-form-item label="对账单号">
              <el-input v-model="dFilters.statementNo" placeholder="对账单号" clearable style="width: 200px" @keyup.enter="loadDiffs(1)" />
            </el-form-item>
            <el-form-item label="商户ID">
              <el-input v-model="dFilters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="loadDiffs(1)" />
            </el-form-item>
            <el-form-item label="渠道类型">
              <el-select v-model="dFilters.channelType" placeholder="全部" clearable style="width: 140px">
                <el-option v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="差异类型">
              <el-select v-model="dFilters.diffType" placeholder="全部" clearable style="width: 170px">
                <el-option v-for="t in RECON_DIFF_TYPES" :key="t.value" :label="t.label" :value="t.value" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="dLoading" @click="loadDiffs(1)">查询</el-button>
              <el-button @click="resetDiffFilters">重置</el-button>
            </el-form-item>
          </el-form>

          <el-table v-loading="dLoading" :data="dRows" class="pay-table" border stripe>
            <el-table-column label="对账单号" min-width="190" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.statementNo ?? "-" }}</span></template>
            </el-table-column>
            <el-table-column label="差异类型" width="140">
              <template #default="{ row }">
                <el-tag :type="diffTag(row.diffType)" size="small">
                  {{ row.diffTypeDesc ?? enumLabel(RECON_DIFF_TYPES, row.diffType) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="本地订单号" min-width="170" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.orderNo ?? "-" }}</span></template>
            </el-table-column>
            <el-table-column label="渠道单号" min-width="170" show-overflow-tooltip>
              <template #default="{ row }"><span class="pay-no">{{ row.thirdPartyNo ?? "-" }}</span></template>
            </el-table-column>
            <el-table-column label="渠道金额" width="120" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.channelAmount) }}</span></template>
            </el-table-column>
            <el-table-column label="本地金额" width="120" align="right">
              <template #default="{ row }"><span class="pay-amount">{{ fmtAmount(row.localAmount) }}</span></template>
            </el-table-column>
            <el-table-column label="差额" width="110" align="right">
              <template #default="{ row }">
                <span class="pay-amount pay-amount--out">{{ fmtAmount(row.diffAmount) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="备注" min-width="140" show-overflow-tooltip>
              <template #default="{ row }">{{ row.remark ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="账期" width="110">
              <template #default="{ row }">{{ row.billDate ?? "-" }}</template>
            </el-table-column>
            <el-table-column label="发现时间" width="170">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <template #empty>
              <div class="pay-empty">暂无对账差异</div>
            </template>
          </el-table>
          <div class="pay-pagination">
            <el-pagination
              v-model:current-page="dPageNum"
              v-model:page-size="dPageSize"
              :total="dTotal"
              :page-sizes="[10, 20, 50]"
              layout="total, sizes, prev, pager, next"
              background
              @current-change="(p: number) => loadDiffs(p)"
              @size-change="(s: number) => { dPageSize = s; loadDiffs(1); }"
            />
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <!-- 触发对账对话框 -->
    <el-dialog v-model="runVisible" title="触发对账" width="480px" destroy-on-close>
      <el-form label-width="120px">
        <el-form-item label="商户ID">
          <el-input v-model="runForm.merchantId" placeholder="留空为全部商户" style="width: 240px" />
        </el-form-item>
        <el-form-item label="渠道类型">
          <el-select v-model="runForm.channelType" placeholder="全部渠道" clearable style="width: 240px">
            <el-option v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="账期日期">
          <el-date-picker
            v-model="runForm.billDate"
            type="date"
            placeholder="留空为最近账期"
            value-format="YYYY-MM-DD"
            style="width: 240px"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="runVisible = false">取消</el-button>
        <el-button type="primary" :loading="runSubmitting" @click="submitRun">执行对账</el-button>
      </template>
    </el-dialog>

    <!-- 差异明细对话框 -->
    <el-dialog
      v-model="detailVisible"
      :title="`差异明细${detailStatement ? '：' + detailStatement.statementNo : ''}`"
      width="860px"
      destroy-on-close
    >
      <el-descriptions v-if="detailStatement" :column="3" border size="small" class="pay-desc">
        <el-descriptions-item label="账期">{{ detailStatement.billDate ?? "-" }}</el-descriptions-item>
        <el-descriptions-item label="商户ID">{{ detailStatement.merchantId }}</el-descriptions-item>
        <el-descriptions-item label="渠道">{{ enumLabel(CHANNEL_TYPES, detailStatement.channelType) }}</el-descriptions-item>
        <el-descriptions-item label="渠道笔数/金额">
          {{ detailStatement.channelCount ?? 0 }} / {{ fmtAmount(detailStatement.channelAmount) }}
        </el-descriptions-item>
        <el-descriptions-item label="本地笔数/金额">
          {{ detailStatement.localCount ?? 0 }} / {{ fmtAmount(detailStatement.localAmount) }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ detailStatement.statusDesc ?? detailStatement.status }}
        </el-descriptions-item>
      </el-descriptions>
      <el-table v-loading="detailLoading" :data="detailRows" class="pay-table" border size="small" style="margin-top: 12px">
        <el-table-column label="差异类型" width="140">
          <template #default="{ row }">
            <el-tag :type="diffTag(row.diffType)" size="small">
              {{ row.diffTypeDesc ?? enumLabel(RECON_DIFF_TYPES, row.diffType) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="本地订单号" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.orderNo ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="渠道单号" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.thirdPartyNo ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="渠道金额" width="110" align="right">
          <template #default="{ row }">{{ fmtAmount(row.channelAmount) }}</template>
        </el-table-column>
        <el-table-column label="本地金额" width="110" align="right">
          <template #default="{ row }">{{ fmtAmount(row.localAmount) }}</template>
        </el-table-column>
        <el-table-column label="差额" width="100" align="right">
          <template #default="{ row }">{{ fmtAmount(row.diffAmount) }}</template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">该对账单无差异</div>
        </template>
      </el-table>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>
