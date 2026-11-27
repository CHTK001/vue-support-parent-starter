<!--
  微信支付分订单页。

  <p>真实对接 /api/wechat/payscore/order/*：分页列表、详情、下单、同步、完结、取消。
   支付分只做订单侧管理，create/sync/complete/cancel 全部由后端
  向微信发起，前端只收集入参与展示返回状态；无 mock、无本地状态推断。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import {
  cancelPayScoreOrder,
  completePayScoreOrder,
  createPayScoreOrder,
  fetchPayScoreOrder,
  fetchPayScoreOrderPage,
  syncPayScoreOrder,
  type WechatPayScoreOrderVO,
} from "../api/paymentApi";
import { fmtAmount, fmtTime, payScoreStateTag, sumDecimalStrings } from "./payCommon";

const filters = reactive({ merchantId: "", channelId: "", openId: "", state: "" });
const rows = ref<WechatPayScoreOrderVO[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const orderTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadPage({ page, pageSize: size }: ReTableLoadParams): Promise<RePageResult<WechatPayScoreOrderVO>> {
  loading.value = true;
  try {
    const result = await fetchPayScoreOrderPage({
      pageNum: page,
      pageSize: size,
      merchantId: filters.merchantId ? Number(filters.merchantId) : undefined,
      channelId: filters.channelId ? Number(filters.channelId) : undefined,
      openId: filters.openId.trim() || undefined,
      state: filters.state.trim() || undefined,
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载支付分订单失败");
    return { data: [], total: 0 };
  } finally {
    loading.value = false;
  }
}

function onRowsLoaded(result: RePageResult<WechatPayScoreOrderVO>): void {
  rows.value = result.data ?? result.records ?? [];
  total.value = result.total ?? 0;
}

async function load(page = pageNo.value): Promise<void> {
  await orderTable.value?.goto(page, pageSize.value);
}

function resetFilters(): void {
  filters.merchantId = "";
  filters.channelId = "";
  filters.openId = "";
  filters.state = "";
  void load(1);
}

// ---------- 详情 ----------
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<WechatPayScoreOrderVO | null>(null);

async function openDetail(row: WechatPayScoreOrderVO): Promise<void> {
  detail.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detail.value = await fetchPayScoreOrder(row.outOrderNo);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载支付分订单详情失败");
  } finally {
    detailLoading.value = false;
  }
}

// ---------- 创建 ----------
const createVisible = ref(false);
const createSubmitting = ref(false);
const createForm = reactive({
  channelId: "",
  merchantId: "",
  userId: "",
  openId: "",
  totalAmount: "",
  outOrderNo: "",
  serviceId: "",
  serviceIntroduction: "",
  startTime: "",
  endTime: "",
  notifyUrl: "",
  finishType: "",
  needUserConfirm: false,
  attach: "",
  remark: "",
  postPayments: "",
  postDiscounts: "",
  extraParams: "",
});

/** 解析 JSON 数组文本：留空返回 undefined，格式错给出提示并返回 null */
function parseJsonArray(text: string, label: string): Array<Record<string, unknown>> | undefined | null {
  const raw = text.trim();
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      ElMessage.warning(`${label}需为 JSON 数组`);
      return null;
    }
    return parsed as Array<Record<string, unknown>>;
  } catch {
    ElMessage.warning(`${label}不是合法 JSON`);
    return null;
  }
}

/** 解析 JSON 对象文本：留空返回 undefined，格式错给出提示并返回 null */
function parseJsonObject(text: string, label: string): Record<string, unknown> | undefined | null {
  const raw = text.trim();
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      ElMessage.warning(`${label}需为 JSON 对象`);
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    ElMessage.warning(`${label}不是合法 JSON`);
    return null;
  }
}

function openCreate(): void {
  createForm.channelId = "";
  createForm.merchantId = filters.merchantId;
  createForm.userId = "";
  createForm.openId = filters.openId;
  createForm.totalAmount = "";
  createForm.outOrderNo = "";
  createForm.serviceId = "";
  createForm.serviceIntroduction = "";
  createForm.startTime = "";
  createForm.endTime = "";
  createForm.notifyUrl = "";
  createForm.finishType = "";
  createForm.needUserConfirm = false;
  createForm.attach = "";
  createForm.remark = "";
  createForm.postPayments = "";
  createForm.postDiscounts = "";
  createForm.extraParams = "";
  createVisible.value = true;
}

async function submitCreate(): Promise<void> {
  const channelId = Number(createForm.channelId);
  if (!Number.isFinite(channelId) || channelId <= 0) {
    ElMessage.warning("请填写有效的渠道ID");
    return;
  }
  if (!createForm.openId.trim()) {
    ElMessage.warning("请填写用户 openId");
    return;
  }
  const amount = Number(createForm.totalAmount);
  if (!createForm.totalAmount.trim() || Number.isNaN(amount) || amount <= 0) {
    ElMessage.warning("请填写大于 0 的订单金额");
    return;
  }
  createSubmitting.value = true;
  try {
    const merchantId = Number(createForm.merchantId);
    const userId = Number(createForm.userId);
    const postPayments = parseJsonArray(createForm.postPayments, "后付费项目");
    if (postPayments === null) return;
    const postDiscounts = parseJsonArray(createForm.postDiscounts, "后付费优惠");
    if (postDiscounts === null) return;
    const extraParams = parseJsonObject(createForm.extraParams, "扩展参数");
    if (extraParams === null) return;
    await createPayScoreOrder({
      channelId,
      openId: createForm.openId.trim(),
      totalAmount: createForm.totalAmount.trim(),
      merchantId: Number.isFinite(merchantId) && merchantId > 0 ? merchantId : undefined,
      userId: Number.isFinite(userId) && userId > 0 ? userId : undefined,
      outOrderNo: createForm.outOrderNo.trim() || undefined,
      serviceId: createForm.serviceId.trim() || undefined,
      serviceIntroduction: createForm.serviceIntroduction.trim() || undefined,
      startTime: createForm.startTime || undefined,
      endTime: createForm.endTime || undefined,
      notifyUrl: createForm.notifyUrl.trim() || undefined,
      finishType: createForm.finishType.trim() || undefined,
      needUserConfirm: createForm.needUserConfirm || undefined,
      attach: createForm.attach.trim() || undefined,
      postPayments,
      postDiscounts,
      extraParams,
      remark: createForm.remark.trim() || undefined,
    });
    ElMessage.success("支付分订单已创建");
    createVisible.value = false;
    await load(1);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "创建支付分订单失败");
  } finally {
    createSubmitting.value = false;
  }
}

// ---------- 同步 / 完结 / 取消 ----------
const actionLoading = ref<string>("");

async function onSync(row: WechatPayScoreOrderVO): Promise<void> {
  actionLoading.value = `${row.outOrderNo}:sync`;
  try {
    await syncPayScoreOrder(row.outOrderNo);
    ElMessage.success("已同步渠道状态");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "同步失败");
  } finally {
    actionLoading.value = "";
  }
}

const completeVisible = ref(false);
const completeSubmitting = ref(false);
const completeTarget = ref<WechatPayScoreOrderVO | null>(null);
const completeForm = reactive({ totalAmount: "", finishType: "", reason: "", endTime: "", remark: "", postPayments: "", postDiscounts: "", extraParams: "" });

function openComplete(row: WechatPayScoreOrderVO): void {
  completeTarget.value = row;
  completeForm.totalAmount = row.totalAmount == null ? "" : String(row.totalAmount);
  completeForm.finishType = row.finishType ?? "";
  completeForm.reason = "";
  completeForm.endTime = "";
  completeForm.remark = "";
  completeForm.postPayments = "";
  completeForm.postDiscounts = "";
  completeForm.extraParams = "";
  completeVisible.value = true;
}

async function submitComplete(): Promise<void> {
  const target = completeTarget.value;
  if (!target) return;
  const postPayments = parseJsonArray(completeForm.postPayments, "后付费项目");
  if (postPayments === null) return;
  const postDiscounts = parseJsonArray(completeForm.postDiscounts, "后付费优惠");
  if (postDiscounts === null) return;
  const extraParams = parseJsonObject(completeForm.extraParams, "扩展参数");
  if (extraParams === null) return;
  completeSubmitting.value = true;
  try {
    await completePayScoreOrder(target.outOrderNo, {
      totalAmount: completeForm.totalAmount.trim() || undefined,
      finishType: completeForm.finishType.trim() || undefined,
      reason: completeForm.reason.trim() || undefined,
      endTime: completeForm.endTime || undefined,
      postPayments,
      postDiscounts,
      extraParams,
      remark: completeForm.remark.trim() || undefined,
    });
    ElMessage.success("完结指令已提交");
    completeVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "完结支付分订单失败");
  } finally {
    completeSubmitting.value = false;
  }
}

async function onCancel(row: WechatPayScoreOrderVO): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认取消支付分订单「${row.outOrderNo}」？取消会向微信发起撤销，不可恢复。`,
      "取消支付分订单",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  actionLoading.value = `${row.outOrderNo}:cancel`;
  try {
    await cancelPayScoreOrder(row.outOrderNo);
    ElMessage.success("取消指令已提交");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "取消支付分订单失败");
  } finally {
    actionLoading.value = "";
  }
}

</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="当前查询 · 状态计数与金额仅包含当前页服务单" :loading="loading" :items="[
      { label: '匹配服务单', value: total, unit: '单' },
      { label: '本页服务中', value: rows.filter((row: WechatPayScoreOrderVO) => row.state === 'DOING').length, unit: '单', tone: 'brand' },
      { label: '本页已完成', value: rows.filter((row: WechatPayScoreOrderVO) => row.state === 'DONE').length, unit: '单', tone: 'success' },
      { label: '本页订单金额', value: sumDecimalStrings(rows.map((row: WechatPayScoreOrderVO) => row.totalAmount)), unit: '元' },
    ]" />
    <div class="pay-filter">
      <nav class="pay-queue" aria-label="支付分状态快捷筛选">
        <button type="button" :aria-pressed="!filters.state" @click="filters.state = ''; load(1)">全部服务单</button>
        <button v-for="state in ['CREATED', 'DOING', 'DONE', 'REVOKED']" :key="state" type="button" :aria-pressed="filters.state === state" @click="filters.state = state; load(1)">{{ state }}</button>
      </nav>
      <el-form inline :model="filters" @submit.prevent>
        <el-form-item label="商户ID">
          <el-input
            v-model="filters.merchantId"
            placeholder="商户ID"
            clearable
            style="width: 130px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="渠道ID">
          <el-input
            v-model="filters.channelId"
            placeholder="渠道ID"
            clearable
            style="width: 120px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="openId">
          <el-input
            v-model="filters.openId"
            placeholder="用户 openId"
            clearable
            style="width: 200px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <el-form-item label="订单状态">
          <el-input
            v-model="filters.state"
            placeholder="如 CREATED / DOING / COMPLETE"
            clearable
            style="width: 220px"
            @keyup.enter="load(1)"
          />
        </el-form-item>
        <div class="pay-filter-actions">
          <el-button type="primary" :loading="loading" @click="load(1)">查询</el-button>
          <el-button @click="resetFilters">重置</el-button>
          <el-button type="primary" plain @click="openCreate">创建支付分订单</el-button>
        </div>
      </el-form>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付分订单</span>
        <span class="pay-toolbar-tip">
          共 {{ total }} 条 · 状态为微信支付分上游回填，未知状态按「其他」展示
        </span>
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
        <el-table-column label="商户订单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.outOrderNo }}</span>
          </template>
        </el-table-column>
        <el-table-column label="微信服务单号" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.serviceOrderNo ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="商户" width="90">
          <template #default="{ row }">{{ row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="渠道" width="90">
          <template #default="{ row }">{{ row.channelId ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="openId" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.openId ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="订单金额" width="110" align="right">
          <template #default="{ row }">
            <span class="pay-amount">{{ fmtAmount(row.totalAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="120">
          <template #default="{ row }">
            <el-tag :type="payScoreStateTag(row.state)" size="small">
              {{ row.state ?? "未知" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createTime) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="240" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="View" tip="详情" @click="openDetail(row)" />
            <ReButton
              layout="square"
              icon="Refresh"
              :loading="actionLoading === `${row.outOrderNo}:sync`"
              tip="同步"
              @click="onSync(row)"
            />
            <ReButton layout="square" type="primary" icon="CircleCheck" tip="完结" @click="openComplete(row)" />
            <ReButton
              layout="square"
              type="danger"
              icon="Close"
              :loading="actionLoading === `${row.outOrderNo}:cancel`"
              tip="取消"
              @click="onCancel(row)"
            />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无支付分订单</div>
        </template>
      </ReTable>
    </div>

    <!-- 详情 -->
    <ReDrawer v-model="detailVisible" title="支付分订单详情" size="820px" class="pay-drawer" destroy-on-close close-only>
      <div v-loading="detailLoading">
        <el-descriptions v-if="detail" :column="2" border size="small" class="pay-desc">
          <el-descriptions-item label="商户订单号" :span="2">{{ detail.outOrderNo }}</el-descriptions-item>
          <el-descriptions-item label="微信服务单号">{{ detail.serviceOrderNo ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="payScoreStateTag(detail.state)" size="small">{{ detail.state ?? "未知" }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="商户ID">{{ detail.merchantId }}</el-descriptions-item>
          <el-descriptions-item label="渠道ID">{{ detail.channelId ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="用户ID">{{ detail.userId ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="openId">{{ detail.openId ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="服务ID">{{ detail.serviceId ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="订单金额">{{ fmtAmount(detail.totalAmount) }}</el-descriptions-item>
          <el-descriptions-item label="服务开始">{{ fmtTime(detail.startTime) }}</el-descriptions-item>
          <el-descriptions-item label="服务结束">{{ fmtTime(detail.endTime) }}</el-descriptions-item>
          <el-descriptions-item label="取消时间">{{ fmtTime(detail.cancelledAt) }}</el-descriptions-item>
          <el-descriptions-item label="完成时间">{{ fmtTime(detail.completedAt) }}</el-descriptions-item>
          <el-descriptions-item label="完结类型">{{ detail.finishType ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="完结原因">{{ detail.finishReason ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="取消原因">{{ detail.reason ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="回调地址" :span="2">{{ detail.notifyUrl ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="服务说明" :span="2">
            {{ detail.serviceIntroduction ?? "-" }}
          </el-descriptions-item>
          <el-descriptions-item label="attach" :span="2">{{ detail.attach ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="微信支付凭证" :span="2">
            <pre class="pay-payload">{{ detail.packageInfo || "（无）" }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="请求报文" :span="2">
            <pre class="pay-payload">{{ detail.requestPayload || "（无）" }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="响应报文" :span="2">
            <pre class="pay-payload">{{ detail.responsePayload || "（无）" }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="备注" :span="2">{{ detail.remark ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ fmtTime(detail.createTime) }}</el-descriptions-item>
          <el-descriptions-item label="更新时间">{{ fmtTime(detail.updateTime) }}</el-descriptions-item>
        </el-descriptions>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </ReDrawer>

    <!-- 创建 -->
    <ReDialog v-model="createVisible" title="创建支付分订单" width="640px" destroy-on-close>
      <el-form label-width="120px">
        <el-form-item label="渠道ID" required>
          <el-input v-model="createForm.channelId" placeholder="微信支付渠道ID" style="width: 220px" />
        </el-form-item>
        <el-form-item label="商户ID">
          <el-input v-model="createForm.merchantId" placeholder="商户ID（可留空由渠道推导）" style="width: 220px" />
        </el-form-item>
        <el-form-item label="用户ID">
          <el-input v-model="createForm.userId" placeholder="平台用户ID（可选）" style="width: 220px" />
        </el-form-item>
        <el-form-item label="openId" required>
          <el-input v-model="createForm.openId" placeholder="微信用户 openId" style="width: 300px" />
        </el-form-item>
        <el-form-item label="订单金额" required>
          <el-input v-model="createForm.totalAmount" placeholder="元，如 1.00" style="width: 200px" />
        </el-form-item>
        <el-form-item label="商户订单号">
          <el-input v-model="createForm.outOrderNo" placeholder="留空由后端生成" style="width: 300px" />
        </el-form-item>
        <el-form-item label="服务ID">
          <el-input v-model="createForm.serviceId" placeholder="支付分服务ID（可留空）" style="width: 300px" />
        </el-form-item>
        <el-form-item label="服务开始">
          <el-date-picker
            v-model="createForm.startTime"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="服务开始时间"
            style="width: 220px"
          />
        </el-form-item>
        <el-form-item label="服务结束">
          <el-date-picker
            v-model="createForm.endTime"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="服务结束时间"
            style="width: 220px"
          />
        </el-form-item>
        <el-form-item label="回调地址">
          <el-input v-model="createForm.notifyUrl" placeholder="留空使用渠道默认回调" style="width: 360px" />
        </el-form-item>
        <el-form-item label="完结类型">
          <el-input v-model="createForm.finishType" placeholder="如 DELIVERED / VOID 等（可选）" style="width: 260px" />
        </el-form-item>
        <el-form-item label="需用户确认">
          <el-switch v-model="createForm.needUserConfirm" />
        </el-form-item>
        <el-form-item label="attach">
          <el-input v-model="createForm.attach" placeholder="附加数据（可选）" style="width: 300px" />
        </el-form-item>
        <el-form-item label="后付费项目">
          <el-input
            v-model="createForm.postPayments"
            type="textarea"
            :rows="2"
            placeholder='JSON 数组，如 [{"name":"服务费","amount":100}]（可选）'
            style="width: 460px"
          />
        </el-form-item>
        <el-form-item label="后付费优惠">
          <el-input
            v-model="createForm.postDiscounts"
            type="textarea"
            :rows="2"
            placeholder="JSON 数组，留空表示无（可选）"
            style="width: 460px"
          />
        </el-form-item>
        <el-form-item label="扩展参数">
          <el-input
            v-model="createForm.extraParams"
            type="textarea"
            :rows="2"
            placeholder="JSON 对象，原样透传微信（可选）"
            style="width: 460px"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="createForm.remark" type="textarea" :rows="2" style="width: 340px" />
        </el-form-item>
      </el-form>
      <div class="pay-form-tip">
        下单会真实调用微信支付分接口，需渠道已开通支付分并配置服务ID；返回的 packageInfo 用于拉起用户确认。
      </div>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">确认创建</el-button>
      </template>
    </ReDialog>

    <!-- 完结 -->
    <ReDialog v-model="completeVisible" title="完结支付分订单" width="560px" destroy-on-close>
      <el-descriptions v-if="completeTarget" :column="2" border size="small" class="pay-desc">
        <el-descriptions-item label="商户订单号" :span="2">{{ completeTarget.outOrderNo }}</el-descriptions-item>
        <el-descriptions-item label="当前状态">{{ completeTarget.state ?? "未知" }}</el-descriptions-item>
        <el-descriptions-item label="订单金额">{{ fmtAmount(completeTarget.totalAmount) }}</el-descriptions-item>
      </el-descriptions>
      <el-form label-width="110px" style="margin-top: 12px">
        <el-form-item label="完结金额">
          <el-input v-model="completeForm.totalAmount" placeholder="实际结算金额（元）" style="width: 220px" />
        </el-form-item>
        <el-form-item label="完结类型">
          <el-input v-model="completeForm.finishType" placeholder="如 DELIVERED" style="width: 220px" />
        </el-form-item>
        <el-form-item label="完结原因">
          <el-input v-model="completeForm.reason" placeholder="完结原因（可选）" style="width: 300px" />
        </el-form-item>
        <el-form-item label="结束时间">
          <el-date-picker
            v-model="completeForm.endTime"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="服务结束时间（可选）"
            style="width: 220px"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="completeForm.remark" type="textarea" :rows="2" style="width: 300px" />
        </el-form-item>
        <el-form-item label="后付费项目">
          <el-input
            v-model="completeForm.postPayments"
            type="textarea"
            :rows="2"
            placeholder="JSON 数组，留空沿用下单配置（可选）"
            style="width: 420px"
          />
        </el-form-item>
        <el-form-item label="后付费优惠">
          <el-input
            v-model="completeForm.postDiscounts"
            type="textarea"
            :rows="2"
            placeholder="JSON 数组，留空表示无（可选）"
            style="width: 420px"
          />
        </el-form-item>
        <el-form-item label="扩展参数">
          <el-input
            v-model="completeForm.extraParams"
            type="textarea"
            :rows="2"
            placeholder="JSON 对象，原样透传微信（可选）"
            style="width: 420px"
          />
        </el-form-item>
      </el-form>
      <div class="pay-form-tip">留空字段由后端按默认策略补全；完结后用户将按实际金额扣款。</div>
      <template #footer>
        <el-button @click="completeVisible = false">取消</el-button>
        <el-button type="primary" :loading="completeSubmitting" @click="submitComplete">确认完结</el-button>
      </template>
    </ReDialog>
  </div>
</template>
