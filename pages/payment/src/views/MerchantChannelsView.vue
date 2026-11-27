<!--
  商户渠道配置页。

  <p>真实对接 /api/merchant/*（page/size 分页、payment-config、wallet-limit）
  与 /api/channel/*（列表、新建、编辑、启停、删除）。商户与渠道的业务规则
  （判重、级联、凭据校验）由后端负责，前端只做表单收集与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { nextTick, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import {
  CHANNEL_TYPES,
  MERCHANT_STATUSES,
  type ChannelConfigDTO,
  type MerchantChannelVO,
  type MerchantDTO,
  type MerchantPaymentConfigVO,
  type MerchantVO,
  type MerchantWalletLimitVO,
  type PaymentMethodGuideVO,
  createChannel,
  createMerchant,
  deleteChannel,
  deleteMerchant,
  fetchChannelCatalog,
  fetchChannelList,
  fetchMerchantPage,
  fetchMerchantPaymentConfig,
  fetchMerchantWalletLimit,
  operateChannel,
  operateMerchant,
  saveMerchantPaymentConfig,
  saveMerchantWalletLimit,
  updateChannel,
  updateMerchant,
} from "../api/paymentApi";
import {
  CHANNEL_STATUSES,
  CHANNEL_TYPE_TAG,
  MERCHANT_STATUS_TAG,
  type TagType,
  enumLabel,
  fmtTime,
} from "./payCommon";

// ==================== 商户列表 ====================
const mFilters = reactive({ merchantName: "", status: "" as string | number | null | undefined });
const merchants = ref<MerchantVO[]>([]);
const mTotal = ref(0);
const mPage = ref(1);
const mSize = ref(10);
const mLoading = ref(false);
const merchantTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadMerchantPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<MerchantVO>> {
  mLoading.value = true;
  try {
    const result = await fetchMerchantPage({
      page,
      size: pageSize,
      merchantName: mFilters.merchantName.trim() || undefined,
      status: mFilters.status === "" || mFilters.status === null || mFilters.status === undefined
        ? undefined
        : Number(mFilters.status),
    });
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载商户失败");
    return { data: [], total: 0 };
  } finally {
    mLoading.value = false;
  }
}

function onMerchantsLoaded(result: RePageResult<MerchantVO>): void {
  merchants.value = result.data ?? result.records ?? [];
  mTotal.value = result.total ?? 0;
}

async function loadMerchants(page = mPage.value): Promise<void> {
  await merchantTable.value?.goto(page, mSize.value);
}

function merchantStatusTag(status: number): TagType {
  return MERCHANT_STATUS_TAG[status] ?? "info";
}

// ---------- 商户新建 / 编辑 ----------
const merchantVisible = ref(false);
const merchantEditing = ref<MerchantVO | null>(null);
const merchantSubmitting = ref(false);
const merchantForm = reactive({
  merchantName: "",
  contactName: "",
  contactPhone: "",
  contactEmail: "",
  defaultNotifyUrl: "",
  defaultReturnUrl: "",
  paymentWalletEnabled: true,
  paymentAutoCloseEnabled: false,
  paymentAutoCloseMinutes: 30,
  remark: "",
});

function openMerchantCreate(): void {
  merchantEditing.value = null;
  Object.assign(merchantForm, {
    merchantName: "",
    contactName: "",
    contactPhone: "",
    contactEmail: "",
    defaultNotifyUrl: "",
    defaultReturnUrl: "",
    paymentWalletEnabled: true,
    paymentAutoCloseEnabled: false,
    paymentAutoCloseMinutes: 30,
    remark: "",
  });
  merchantVisible.value = true;
}

function openMerchantEdit(row: MerchantVO): void {
  merchantEditing.value = row;
  Object.assign(merchantForm, {
    merchantName: row.merchantName ?? "",
    contactName: row.contactName ?? "",
    contactPhone: row.contactPhone ?? "",
    contactEmail: row.contactEmail ?? "",
    defaultNotifyUrl: row.defaultNotifyUrl ?? "",
    defaultReturnUrl: row.defaultReturnUrl ?? "",
    paymentWalletEnabled: row.paymentWalletEnabled ?? false,
    paymentAutoCloseEnabled: row.paymentAutoCloseEnabled ?? false,
    paymentAutoCloseMinutes: row.paymentAutoCloseMinutes ?? 30,
    remark: row.remark ?? "",
  });
  merchantVisible.value = true;
}

async function submitMerchant(): Promise<void> {
  if (!merchantForm.merchantName.trim()) {
    ElMessage.warning("请填写商户名称");
    return;
  }
  const body: MerchantDTO = {
    merchantName: merchantForm.merchantName.trim(),
    contactName: merchantForm.contactName || undefined,
    contactPhone: merchantForm.contactPhone || undefined,
    contactEmail: merchantForm.contactEmail || undefined,
    defaultNotifyUrl: merchantForm.defaultNotifyUrl || undefined,
    defaultReturnUrl: merchantForm.defaultReturnUrl || undefined,
    paymentWalletEnabled: merchantForm.paymentWalletEnabled,
    paymentAutoCloseEnabled: merchantForm.paymentAutoCloseEnabled,
    paymentAutoCloseMinutes: merchantForm.paymentAutoCloseMinutes,
    remark: merchantForm.remark || undefined,
  };
  merchantSubmitting.value = true;
  try {
    if (merchantEditing.value) {
      await updateMerchant(merchantEditing.value.id, body);
      ElMessage.success("商户已更新");
    } else {
      await createMerchant(body);
      ElMessage.success("商户已创建");
    }
    merchantVisible.value = false;
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存商户失败");
  } finally {
    merchantSubmitting.value = false;
  }
}

/** 商户激活/停用 */
async function onMerchantOperate(row: MerchantVO, action: "activate" | "deactivate"): Promise<void> {
  const label = action === "activate" ? "激活" : "停用";
  try {
    await ElMessageBox.confirm(`确认${label}商户「${row.merchantName}」？`, `${label}商户`, { type: "warning" });
  } catch {
    return; // 用户取消
  }
  try {
    await operateMerchant(row.id, action);
    ElMessage.success(`商户已${label}`);
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `${label}商户失败`);
  }
}

/** 删除商户（后端级联校验，失败提示后端 message） */
async function onMerchantDelete(row: MerchantVO): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认删除商户「${row.merchantName}」？后端将做级联校验（存在渠道/订单时可能拒绝）。`,
      "删除商户",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    await deleteMerchant(row.id);
    ElMessage.success("商户已删除");
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除商户失败");
  }
}

// ---------- 商户支付配置 ----------
const payCfgVisible = ref(false);
const payCfgMerchant = ref<MerchantVO | null>(null);
const payCfgSubmitting = ref(false);
const payCfgForm = reactive({
  orderReusable: false,
  orderTimeoutMinutes: 30,
  pendingOrderLimit: 0,
  autoCancelTimeoutOrder: false,
});

async function openPayConfig(row: MerchantVO): Promise<void> {
  payCfgMerchant.value = row;
  payCfgVisible.value = true;
  try {
    const cfg: MerchantPaymentConfigVO = await fetchMerchantPaymentConfig(row.id);
    payCfgForm.orderReusable = cfg.orderReusable ?? false;
    payCfgForm.orderTimeoutMinutes = cfg.orderTimeoutMinutes ?? 30;
    payCfgForm.pendingOrderLimit = cfg.pendingOrderLimit ?? 0;
    payCfgForm.autoCancelTimeoutOrder = cfg.autoCancelTimeoutOrder ?? false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "读取商户支付配置失败");
  }
}

async function submitPayConfig(): Promise<void> {
  const merchant = payCfgMerchant.value;
  if (!merchant) return;
  payCfgSubmitting.value = true;
  try {
    await saveMerchantPaymentConfig(merchant.id, { ...payCfgForm });
    ElMessage.success("支付配置已保存");
    payCfgVisible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存支付配置失败");
  } finally {
    payCfgSubmitting.value = false;
  }
}

// ---------- 商户钱包限额 ----------
const limitVisible = ref(false);
const limitMerchant = ref<MerchantVO | null>(null);
const limitSubmitting = ref(false);
const limitForm = reactive({
  singleRechargeLimit: "",
  dailyRechargeLimit: "",
  singleWithdrawLimit: "",
  dailyWithdrawLimit: "",
  singleTransferLimit: "",
  dailyTransferLimit: "",
  balanceLimit: "",
});

const LIMIT_FIELDS: Array<{ key: keyof typeof limitForm; label: string }> = [
  { key: "singleRechargeLimit", label: "单笔充值限额" },
  { key: "dailyRechargeLimit", label: "单日充值限额" },
  { key: "singleWithdrawLimit", label: "单笔提现限额" },
  { key: "dailyWithdrawLimit", label: "单日提现限额" },
  { key: "singleTransferLimit", label: "单笔转账限额" },
  { key: "dailyTransferLimit", label: "单日转账限额" },
  { key: "balanceLimit", label: "余额上限" },
];

async function openWalletLimit(row: MerchantVO): Promise<void> {
  limitMerchant.value = row;
  limitVisible.value = true;
  try {
    const limit: MerchantWalletLimitVO = await fetchMerchantWalletLimit(row.id);
    for (const f of LIMIT_FIELDS) {
      limitForm[f.key] = (limit[f.key] as string | null) ?? "";
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "读取钱包限额失败");
  }
}

async function submitWalletLimit(): Promise<void> {
  const merchant = limitMerchant.value;
  if (!merchant) return;
  limitSubmitting.value = true;
  try {
    const body: Record<string, string | undefined> = {};
    for (const f of LIMIT_FIELDS) {
      body[f.key] = limitForm[f.key] || undefined;
    }
    await saveMerchantWalletLimit(merchant.id, body as never);
    ElMessage.success("钱包限额已保存");
    limitVisible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存钱包限额失败");
  } finally {
    limitSubmitting.value = false;
  }
}

// ==================== 渠道列表 ====================
const cFilters = reactive({ merchantId: "", channelType: "", status: "" });
const channels = ref<MerchantChannelVO[]>([]);
const cLoading = ref(false);
const catalog = ref<PaymentMethodGuideVO[]>([]);
const channelsVisible = ref(false);
const channelTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

function openChannels(row?: MerchantVO): void {
  if (row) cFilters.merchantId = String(row.id);
  channelsVisible.value = true;
}

async function loadChannelPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<MerchantChannelVO>> {
  cLoading.value = true;
  try {
    const result = await fetchChannelList({
      pageNum: page,
      pageSize,
      merchantId: cFilters.merchantId ? Number(cFilters.merchantId) : undefined,
      channelType: cFilters.channelType || undefined,
      status: cFilters.status === "" ? undefined : Number(cFilters.status),
    });
    return { data: result.data ?? [], total: result.total ?? result.data?.length ?? 0 };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载渠道失败");
    return { data: [], total: 0 };
  } finally {
    cLoading.value = false;
  }
}

function onChannelsLoaded(result: RePageResult<MerchantChannelVO>): void {
  channels.value = result.data ?? result.records ?? [];
}

async function loadChannels(page = 1): Promise<void> {
  await nextTick();
  await channelTable.value?.goto(page);
}

async function loadCatalog(): Promise<void> {
  try {
    catalog.value = await fetchChannelCatalog();
  } catch {
    catalog.value = []; // 目录为辅助信息，失败不阻塞页面
  }
}

function channelStatusTag(status: number): TagType {
  if (status === 1) return "success";
  if (status === 0) return "danger";
  return "info";
}

// ---------- 渠道新建 / 编辑 ----------
const channelVisible = ref(false);
const channelEditing = ref<MerchantChannelVO | null>(null);
const channelSubmitting = ref(false);
const channelForm = reactive({
  merchantId: "",
  channelType: "WECHAT",
  channelSubType: "",
  channelName: "",
  appId: "",
  merchantNo: "",
  apiKey: "",
  privateKey: "",
  publicKey: "",
  certPath: "",
  sandboxMode: false,
  notifyUrl: "",
  returnUrl: "",
  status: 1,
  extConfig: "",
});

function openChannelCreate(): void {
  channelEditing.value = null;
  Object.assign(channelForm, {
    merchantId: cFilters.merchantId || "",
    channelType: "WECHAT",
    channelSubType: "",
    channelName: "",
    appId: "",
    merchantNo: "",
    apiKey: "",
    privateKey: "",
    publicKey: "",
    certPath: "",
    sandboxMode: false,
    notifyUrl: "",
    returnUrl: "",
    status: 1,
    extConfig: "",
  });
  channelVisible.value = true;
}

function openChannelEdit(row: MerchantChannelVO): void {
  channelEditing.value = row;
  Object.assign(channelForm, {
    merchantId: String(row.merchantId),
    channelType: row.channelType,
    channelSubType: row.channelSubType ?? "",
    channelName: row.channelName ?? "",
    appId: row.appId ?? "",
    merchantNo: row.merchantNo ?? "",
    apiKey: "",
    privateKey: "",
    publicKey: "",
    certPath: "",
    sandboxMode: row.sandboxMode ?? false,
    notifyUrl: row.notifyUrl ?? "",
    returnUrl: row.returnUrl ?? "",
    status: row.status,
    extConfig: row.extConfig ?? "",
  });
  channelVisible.value = true;
}

async function submitChannel(): Promise<void> {
  const merchantId = Number(channelForm.merchantId);
  if (!merchantId) {
    ElMessage.warning("请填写商户ID");
    return;
  }
  const body: ChannelConfigDTO = {
    merchantId,
    channelType: channelForm.channelType,
    channelSubType: channelForm.channelSubType || undefined,
    channelName: channelForm.channelName || undefined,
    appId: channelForm.appId || undefined,
    merchantNo: channelForm.merchantNo || undefined,
    apiKey: channelForm.apiKey || undefined,
    privateKey: channelForm.privateKey || undefined,
    publicKey: channelForm.publicKey || undefined,
    certPath: channelForm.certPath || undefined,
    sandboxMode: channelForm.sandboxMode,
    notifyUrl: channelForm.notifyUrl || undefined,
    returnUrl: channelForm.returnUrl || undefined,
    status: channelForm.status,
    extConfig: channelForm.extConfig || undefined,
  };
  channelSubmitting.value = true;
  try {
    if (channelEditing.value) {
      await updateChannel(channelEditing.value.id, body);
      ElMessage.success("渠道已更新");
    } else {
      await createChannel(body);
      ElMessage.success("渠道已创建");
    }
    channelVisible.value = false;
    await loadChannels();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存渠道失败");
  } finally {
    channelSubmitting.value = false;
  }
}

/** 渠道启停 */
async function onChannelOperate(row: MerchantChannelVO, action: "enable" | "disable"): Promise<void> {
  const label = action === "enable" ? "启用" : "禁用";
  try {
    await ElMessageBox.confirm(`确认${label}渠道「${row.channelName ?? row.channelType}」？`, `${label}渠道`, {
      type: "warning",
    });
  } catch {
    return; // 用户取消
  }
  try {
    await operateChannel(row.id, action);
    ElMessage.success(`渠道已${label}`);
    await loadChannels();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `${label}渠道失败`);
  }
}

/** 删除渠道（后端级联校验） */
async function onChannelDelete(row: MerchantChannelVO): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认删除渠道「${row.channelName ?? row.channelType}」？删除后该商户将无法使用此支付方式。`,
      "删除渠道",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  try {
    await deleteChannel(row.id);
    ElMessage.success("渠道已删除");
    await loadChannels();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除渠道失败");
  }
}

onMounted(() => {
  void loadCatalog();
});
</script>

<template>
  <div class="pay-page">
    <PaymentSummary scope="商户目录与渠道查询 · 两个查询区独立生效" :items="[
      { label: '匹配商户', value: mLoading ? null : mTotal, unit: '家' },
      { label: '本页已激活', value: mLoading ? null : merchants.filter((row: MerchantVO) => row.status === 1).length, unit: '家', tone: 'success' },
      { label: '渠道查询结果', value: cLoading ? null : channels.length, unit: '条', tone: 'brand' },
      { label: '结果中已启用', value: cLoading ? null : channels.filter((row: MerchantChannelVO) => row.status === 1).length, unit: '条' },
    ]" />
    <!-- 商户列表 -->
    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">商户管理</span>
        <el-button type="primary" @click="openMerchantCreate">新建商户</el-button>
      </div>
      <el-form inline :model="mFilters" @submit.prevent>
        <el-form-item label="商户名称">
          <el-input v-model="mFilters.merchantName" placeholder="商户名称" clearable style="width: 200px" @keyup.enter="loadMerchants(1)" />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="mFilters.status" placeholder="全部" clearable style="width: 140px">
            <el-option v-for="s in MERCHANT_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="mLoading" @click="loadMerchants(1)">查询</el-button>
          <el-button @click="mFilters.merchantName = ''; mFilters.status = ''; loadMerchants(1)">重置</el-button>
        </el-form-item>
      </el-form>

      <ReTable
        ref="merchantTable"
        :loader="loadMerchantPage"
        :loading="mLoading"
        v-model:page="mPage"
        v-model:page-size="mSize"
        :page-sizes="[10, 20, 50]"
        engine="element"
        class="pay-table"
        :toolbar="false"
        :layout-table="{ fill: false, minHeight: 0 }"
        :config="{ selection: { enable: false } }"
        @load="onMerchantsLoaded"
      >
        <el-table-column label="商户ID" width="80" align="center">
          <template #default="{ row }">{{ row.id }}</template>
        </el-table-column>
        <el-table-column label="商户编号" width="150" show-overflow-tooltip>
          <template #default="{ row }"><span class="pay-no">{{ row.merchantNo ?? "-" }}</span></template>
        </el-table-column>
        <el-table-column prop="merchantName" label="商户名称" min-width="160" show-overflow-tooltip />
        <el-table-column label="联系人" width="110">
          <template #default="{ row }">{{ row.contactName ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="联系电话" width="130">
          <template #default="{ row }">{{ row.contactPhone ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="渠道数" width="80" align="center">
          <template #default="{ row }">{{ row.channelCount ?? 0 }}</template>
        </el-table-column>
        <el-table-column label="钱包" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.paymentWalletEnabled ? 'success' : 'info'" size="small">
              {{ row.paymentWalletEnabled ? "开启" : "关闭" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="merchantStatusTag(row.status)" size="small">
              {{ row.statusDesc ?? enumLabel(MERCHANT_STATUSES, row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="330" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="Edit" tip="编辑商户" @click="openMerchantEdit(row)" />
            <ReButton layout="square" icon="Setting" tip="支付配置" @click="openPayConfig(row)" />
            <ReButton layout="square" icon="Wallet" tip="钱包限额" @click="openWalletLimit(row)" />
            <ReButton layout="square" icon="CreditCard" tip="查看渠道" @click="openChannels(row)" />
            <ReButton v-if="row.status !== 1" layout="square" icon="CircleCheck" type="success" tip="激活商户" @click="onMerchantOperate(row, 'activate')" />
            <ReButton v-if="row.status === 1" layout="square" icon="Remove" type="warning" tip="停用商户" @click="onMerchantOperate(row, 'deactivate')" />
            <ReButton layout="square" icon="Delete" type="danger" tip="删除商户" @click="onMerchantDelete(row)" />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无商户</div>
        </template>
      </ReTable>
    </div>

    <!-- 渠道列表 -->
    <ReDrawer v-model="channelsVisible" title="商户支付渠道" size="900px" class="pay-drawer" destroy-on-close close-only>
    <div class="pay-card pay-card--drawer">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付渠道</span>
        <el-button type="primary" @click="openChannelCreate">新建渠道</el-button>
      </div>
      <el-form inline :model="cFilters" @submit.prevent>
        <el-form-item label="商户ID">
          <el-input v-model="cFilters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="loadChannels" />
        </el-form-item>
        <el-form-item label="渠道类型">
          <el-select v-model="cFilters.channelType" placeholder="全部" clearable style="width: 150px">
            <el-option v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="cFilters.status" placeholder="全部" clearable style="width: 130px">
            <el-option v-for="s in CHANNEL_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="cLoading" @click="loadChannels">查询</el-button>
          <el-button @click="cFilters.merchantId = ''; cFilters.channelType = ''; cFilters.status = ''; loadChannels()">重置</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="cLoading" :data="channels" class="pay-table" border stripe>
        <el-table-column label="渠道ID" width="80" align="center">
          <template #default="{ row }">{{ row.id }}</template>
        </el-table-column>
        <el-table-column label="商户" width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.merchantName ?? row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="渠道类型" width="110">
          <template #default="{ row }">
            <el-tag :type="CHANNEL_TYPE_TAG[row.channelType] ?? 'info'" size="small">
              {{ enumLabel(CHANNEL_TYPES, row.channelType) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="channelName" label="渠道名称" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.channelName ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="AppID" min-width="140" show-overflow-tooltip>
          <template #default="{ row }"><span class="pay-no">{{ row.appId ?? "-" }}</span></template>
        </el-table-column>
        <el-table-column label="沙箱" width="70" align="center">
          <template #default="{ row }">
            <el-tag :type="row.sandboxMode ? 'warning' : 'info'" size="small">{{ row.sandboxMode ? "是" : "否" }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="凭据" min-width="170">
          <template #default="{ row }">
            <span class="pay-form-tip">
              {{ [row.apiKeyConfigured ? "Key" : null, row.privateKeyConfigured ? "私钥" : null, row.publicKeyConfigured ? "公钥" : null, row.certConfigured ? "证书" : null].filter(Boolean).join(" / ") || "未配置" }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="channelStatusTag(row.status)" size="small">{{ row.status === 1 ? "启用" : "禁用" }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
          <ReButton layout="square" icon="Edit" tip="编辑渠道" @click="openChannelEdit(row)" />
          <ReButton v-if="row.status !== 1" layout="square" icon="CircleCheck" type="success" tip="启用渠道" @click="onChannelOperate(row, 'enable')" />
          <ReButton v-if="row.status === 1" layout="square" icon="Remove" type="warning" tip="禁用渠道" @click="onChannelOperate(row, 'disable')" />
          <ReButton layout="square" icon="Delete" type="danger" tip="删除渠道" @click="onChannelDelete(row)" />
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无渠道</div>
        </template>
      </el-table>

      <!-- 渠道开通指南（来自 /channel/catalog） -->
      <div v-if="catalog.length" class="pay-toolbar" style="margin-top: 16px">
        <span class="pay-toolbar-title">渠道开通指南</span>
      </div>
      <el-table v-if="catalog.length" :data="catalog" class="pay-table" border size="small">
        <el-table-column label="渠道" width="110">
          <template #default="{ row }">{{ enumLabel(CHANNEL_TYPES, row.channelType) }}</template>
        </el-table-column>
        <el-table-column prop="title" label="名称" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.title ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="说明" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.summary ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="申请入口" min-width="180" show-overflow-tooltip>
          <template #default="{ row }"><span class="pay-no">{{ row.applyUrl ?? row.officialUrl ?? "-" }}</span></template>
        </el-table-column>
      </el-table>
    </div>
    </ReDrawer>

    <!-- 商户新建/编辑 -->
    <ReDialog
      v-model="merchantVisible"
      :title="merchantEditing ? `编辑商户：${merchantEditing.merchantName}` : '新建商户'"
      width="640px"
      destroy-on-close
    >
      <el-form label-width="150px">
        <el-form-item label="商户名称" required>
          <el-input v-model="merchantForm.merchantName" placeholder="商户名称" style="width: 320px" />
        </el-form-item>
        <el-form-item label="联系人">
          <el-input v-model="merchantForm.contactName" placeholder="联系人" style="width: 320px" />
        </el-form-item>
        <el-form-item label="联系电话">
          <el-input v-model="merchantForm.contactPhone" placeholder="联系电话" style="width: 320px" />
        </el-form-item>
        <el-form-item label="联系邮箱">
          <el-input v-model="merchantForm.contactEmail" placeholder="联系邮箱" style="width: 320px" />
        </el-form-item>
        <el-form-item label="默认回调地址">
          <el-input v-model="merchantForm.defaultNotifyUrl" placeholder="https://" style="width: 320px" />
        </el-form-item>
        <el-form-item label="默认回跳地址">
          <el-input v-model="merchantForm.defaultReturnUrl" placeholder="https://" style="width: 320px" />
        </el-form-item>
        <el-form-item label="开启钱包支付">
          <el-switch v-model="merchantForm.paymentWalletEnabled" />
        </el-form-item>
        <el-form-item label="订单自动关闭">
          <el-switch v-model="merchantForm.paymentAutoCloseEnabled" />
          <el-input-number
            v-model="merchantForm.paymentAutoCloseMinutes"
            :min="1"
            :max="1440"
            size="small"
            style="margin-left: 12px; width: 120px"
          />
          <span class="pay-form-tip" style="margin-left: 8px">分钟</span>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="merchantForm.remark" placeholder="备注" style="width: 320px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="merchantVisible = false">取消</el-button>
        <el-button type="primary" :loading="merchantSubmitting" @click="submitMerchant">保存</el-button>
      </template>
    </ReDialog>

    <!-- 商户支付配置 -->
    <ReDialog
      v-model="payCfgVisible"
      :title="`商户支付配置${payCfgMerchant ? '：' + payCfgMerchant.merchantName : ''}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="170px">
        <el-form-item label="订单可重复支付">
          <el-switch v-model="payCfgForm.orderReusable" />
        </el-form-item>
        <el-form-item label="订单超时时间（分钟）">
          <el-input-number v-model="payCfgForm.orderTimeoutMinutes" :min="1" :max="1440" style="width: 160px" />
        </el-form-item>
        <el-form-item label="待支付订单上限">
          <el-input-number v-model="payCfgForm.pendingOrderLimit" :min="0" :max="9999" style="width: 160px" />
        </el-form-item>
        <el-form-item label="超时订单自动取消">
          <el-switch v-model="payCfgForm.autoCancelTimeoutOrder" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="payCfgVisible = false">取消</el-button>
        <el-button type="primary" :loading="payCfgSubmitting" @click="submitPayConfig">保存</el-button>
      </template>
    </ReDialog>

    <!-- 商户钱包限额 -->
    <ReDialog
      v-model="limitVisible"
      :title="`商户钱包限额${limitMerchant ? '：' + limitMerchant.merchantName : ''}`"
      width="560px"
      destroy-on-close
    >
      <el-form label-width="150px">
        <el-form-item v-for="f in LIMIT_FIELDS" :key="f.key" :label="f.label">
          <el-input v-model="limitForm[f.key]" placeholder="金额（元），留空为不限" style="width: 240px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="limitVisible = false">取消</el-button>
        <el-button type="primary" :loading="limitSubmitting" @click="submitWalletLimit">保存</el-button>
      </template>
    </ReDialog>

    <!-- 渠道新建/编辑 -->
    <ReDialog
      v-model="channelVisible"
      :title="channelEditing ? `编辑渠道：${channelEditing.channelName ?? channelEditing.channelType}` : '新建渠道'"
      width="680px"
      destroy-on-close
    >
      <el-form label-width="150px">
        <el-form-item label="商户ID" required>
          <el-input v-model="channelForm.merchantId" placeholder="商户ID" style="width: 240px" />
        </el-form-item>
        <el-form-item label="渠道类型" required>
          <el-select v-model="channelForm.channelType" style="width: 240px">
            <el-option v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="渠道名称">
          <el-input v-model="channelForm.channelName" placeholder="渠道名称" style="width: 240px" />
        </el-form-item>
        <el-form-item label="AppID">
          <el-input v-model="channelForm.appId" placeholder="应用 AppID" style="width: 240px" />
        </el-form-item>
        <el-form-item label="商户号">
          <el-input v-model="channelForm.merchantNo" placeholder="渠道商户号" style="width: 240px" />
        </el-form-item>
        <el-form-item label="API Key">
          <el-input v-model="channelForm.apiKey" placeholder="留空保持原凭据不变" style="width: 240px" show-password />
        </el-form-item>
        <el-form-item label="私钥">
          <el-input v-model="channelForm.privateKey" type="textarea" :rows="2" placeholder="留空保持原凭据不变" style="width: 320px" />
        </el-form-item>
        <el-form-item label="公钥">
          <el-input v-model="channelForm.publicKey" type="textarea" :rows="2" placeholder="留空保持原凭据不变" style="width: 320px" />
        </el-form-item>
        <el-form-item label="证书路径">
          <el-input v-model="channelForm.certPath" placeholder="证书路径" style="width: 240px" />
        </el-form-item>
        <el-form-item label="沙箱模式">
          <el-switch v-model="channelForm.sandboxMode" />
        </el-form-item>
        <el-form-item label="回调地址">
          <el-input v-model="channelForm.notifyUrl" placeholder="https://" style="width: 320px" />
        </el-form-item>
        <el-form-item label="回跳地址">
          <el-input v-model="channelForm.returnUrl" placeholder="https://" style="width: 320px" />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="channelForm.status">
            <el-radio :value="1">启用</el-radio>
            <el-radio :value="0">禁用</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="扩展配置(JSON)">
          <el-input v-model="channelForm.extConfig" type="textarea" :rows="2" placeholder='{"key":"value"}' style="width: 320px" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="channelVisible = false">取消</el-button>
        <el-button type="primary" :loading="channelSubmitting" @click="submitChannel">保存</el-button>
      </template>
    </ReDialog>
  </div>
</template>
