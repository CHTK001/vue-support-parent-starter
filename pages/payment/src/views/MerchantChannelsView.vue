<!--
  商户配置页。

  <p>真实对接 /api/merchant/*（page/size 分页、payment-config、wallet-limit）
  与 /api/channel/*（列表、新建、编辑、启停、删除）。商户与渠道的业务规则
  （判重、级联、凭据校验）由后端负责，前端只做表单收集与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import { ReFormItem, ReOption, ReRadioGroup, ReRadio } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import PaymentMethodLogo from "../components/PaymentMethodLogo.vue";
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
  MERCHANT_STATUS_TAG,
  type TagType,
  enumLabel,
  fmtTime,
} from "./payCommon";

// ==================== 商户列表 ====================
const mFilters = reactive({ merchantName: "", status: "" as string | number | null | undefined });
const mPage = ref(1);
const mSize = ref(10);
const mLoading = ref(false);
const merchantTable = ref<{ goto: (page?: number, size?: number) => Promise<void> } | null>(null);

async function loadMerchantPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult> {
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
    return {
      data: (result.data ?? []) as unknown as Record<string, unknown>[],
      total: result.total ?? 0,
    };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载商户失败");
    return { data: [], total: 0 };
  } finally {
    mLoading.value = false;
  }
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
  remark: "",
});

function openMerchantCreate(): void {
  merchantEditing.value = null;
  Object.assign(merchantForm, {
    merchantName: "",
    contactName: "",
    contactPhone: "",
    contactEmail: "",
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
    ...(merchantEditing.value ? {
      businessLicense: merchantEditing.value.businessLicense ?? undefined,
      legalPerson: merchantEditing.value.legalPerson ?? undefined,
      defaultNotifyUrl: merchantEditing.value.defaultNotifyUrl ?? undefined,
      defaultReturnUrl: merchantEditing.value.defaultReturnUrl ?? undefined,
      paymentWalletEnabled: merchantEditing.value.paymentWalletEnabled ?? false,
      paymentAutoCloseEnabled: merchantEditing.value.paymentAutoCloseEnabled ?? false,
      paymentAutoCloseMinutes: merchantEditing.value.paymentAutoCloseMinutes ?? 30,
      paymentSplitTableEnabled: merchantEditing.value.paymentSplitTableEnabled ?? false,
      paymentProfitSharingEnabled: merchantEditing.value.paymentProfitSharingEnabled ?? false,
      paymentCouponEnabled: merchantEditing.value.paymentCouponEnabled ?? false,
    } : {}),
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

// ---------- 商户统一配置 ----------
const merchantConfigVisible = ref(false);
const merchantConfigMerchant = ref<MerchantVO | null>(null);
const merchantConfigSubmitting = ref(false);
const merchantConfigForm = reactive({
  defaultNotifyUrl: "",
  defaultReturnUrl: "",
  paymentWalletEnabled: false,
});
const payCfgMerchant = ref<MerchantVO | null>(null);
const payCfgSubmitting = ref(false);
const payCfgLoading = ref(false);
const payCfgLoaded = ref(false);
let payCfgLoadVersion = 0;
const payCfgForm = reactive({
  orderReusable: false,
  orderTimeoutMinutes: 30,
  pendingOrderLimit: 0,
  autoCancelTimeoutOrder: false,
});

async function openMerchantConfig(row: MerchantVO): Promise<void> {
  const loadVersion = ++payCfgLoadVersion;
  merchantConfigMerchant.value = row;
  Object.assign(merchantConfigForm, {
    defaultNotifyUrl: row.defaultNotifyUrl ?? "",
    defaultReturnUrl: row.defaultReturnUrl ?? "",
    paymentWalletEnabled: row.paymentWalletEnabled ?? false,
  });
  payCfgMerchant.value = row;
  Object.assign(payCfgForm, {
    orderReusable: false,
    orderTimeoutMinutes: 30,
    pendingOrderLimit: 0,
    autoCancelTimeoutOrder: false,
  });
  merchantConfigVisible.value = true;
  payCfgLoading.value = true;
  payCfgLoaded.value = false;
  try {
    const cfg: MerchantPaymentConfigVO = await fetchMerchantPaymentConfig(row.id);
    if (loadVersion !== payCfgLoadVersion) return;
    payCfgForm.orderReusable = cfg.orderReusable ?? false;
    payCfgForm.orderTimeoutMinutes = cfg.orderTimeoutMinutes ?? 30;
    payCfgForm.pendingOrderLimit = cfg.pendingOrderLimit ?? 0;
    payCfgForm.autoCancelTimeoutOrder = cfg.autoCancelTimeoutOrder ?? false;
    payCfgLoaded.value = true;
  } catch (error) {
    if (loadVersion === payCfgLoadVersion) {
      ElMessage.error(error instanceof Error ? error.message : "读取商户支付配置失败");
    }
  } finally {
    if (loadVersion === payCfgLoadVersion) payCfgLoading.value = false;
  }
}

async function submitMerchantConfig(): Promise<void> {
  const merchant = merchantConfigMerchant.value;
  if (!merchant) return;
  merchantConfigSubmitting.value = true;
  try {
    const updatedMerchant = await updateMerchant(merchant.id, {
      merchantName: merchant.merchantName,
      contactName: merchant.contactName ?? undefined,
      contactPhone: merchant.contactPhone ?? undefined,
      contactEmail: merchant.contactEmail ?? undefined,
      businessLicense: merchant.businessLicense ?? undefined,
      legalPerson: merchant.legalPerson ?? undefined,
      defaultNotifyUrl: merchantConfigForm.defaultNotifyUrl.trim(),
      defaultReturnUrl: merchantConfigForm.defaultReturnUrl.trim(),
      paymentWalletEnabled: merchantConfigForm.paymentWalletEnabled,
      paymentAutoCloseEnabled: merchant.paymentAutoCloseEnabled ?? false,
      paymentAutoCloseMinutes: merchant.paymentAutoCloseMinutes ?? 30,
      paymentSplitTableEnabled: merchant.paymentSplitTableEnabled ?? false,
      paymentProfitSharingEnabled: merchant.paymentProfitSharingEnabled ?? false,
      paymentCouponEnabled: merchant.paymentCouponEnabled ?? false,
      remark: merchant.remark ?? undefined,
    });
    merchantConfigMerchant.value = updatedMerchant;
    ElMessage.success("商户配置已保存");
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存商户配置失败");
  } finally {
    merchantConfigSubmitting.value = false;
  }
}

function openMerchantChannels(): void {
  const merchant = merchantConfigMerchant.value;
  if (!merchant) return;
  merchantConfigVisible.value = false;
  openChannels(merchant);
}

async function submitPayConfig(): Promise<void> {
  const merchant = payCfgMerchant.value;
  if (!merchant || !payCfgLoaded.value || payCfgLoading.value) return;
  payCfgSubmitting.value = true;
  try {
    await saveMerchantPaymentConfig(merchant.id, { ...payCfgForm });
    ElMessage.success("支付配置已保存");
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

// ==================== 当前商户的支付方式 ====================
const channelMerchant = ref<MerchantVO | null>(null);
const channels = ref<MerchantChannelVO[]>([]);
const cLoading = ref(false);
const cLoaded = ref(false);
let channelLoadVersion = 0;
const catalog = ref<PaymentMethodGuideVO[]>([]);
const channelsVisible = ref(false);
const channelOperating = ref<number | null>(null);
const methodCards = computed(() => CHANNEL_TYPES.map(method => ({
  ...method,
  channels: channels.value.filter(channel => channel.channelType === method.value),
  guides: catalog.value.filter(guide => guide.channelType === method.value),
})));

const METHOD_DESCRIPTIONS: Record<string, string> = {
  WECHAT: "公众号、小程序、H5、APP 与扫码收款",
  ALIPAY: "电脑网站、手机网站、APP 与当面付",
  EPAY: "通过易支付网关接入收款",
  COMPOSITE: "将支付请求路由到已有渠道",
  WALLET: "使用商户的站内钱包余额支付",
};

function openChannels(row: MerchantVO): void {
  channelMerchant.value = row;
  channels.value = [];
  cLoaded.value = false;
  channelsVisible.value = true;
  void loadChannels();
}

async function loadChannels(): Promise<void> {
  const merchant = channelMerchant.value;
  if (!merchant) return;
  const version = ++channelLoadVersion;
  cLoading.value = true;
  cLoaded.value = false;
  try {
    const result = await fetchChannelList({ merchantId: merchant.id });
    if (version !== channelLoadVersion) return;
    channels.value = result;
    cLoaded.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载渠道失败");
  } finally {
    if (version === channelLoadVersion) cLoading.value = false;
  }
}

async function loadCatalog(): Promise<void> {
  try {
    catalog.value = await fetchChannelCatalog();
  } catch {
    catalog.value = []; // 目录为辅助信息，失败不阻塞页面
  }
}

// ---------- 渠道新建 / 编辑 ----------
const channelVisible = ref(false);
const channelEditing = ref<MerchantChannelVO | null>(null);
const channelSubmitting = ref(false);
const channelForm = reactive({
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
  status: 0,
  extConfig: "",
  merchantSerialNumber: "",
  serverUrl: "",
  targetChannelId: null as number | null,
});
const channelGuides = computed(() => catalog.value.filter(guide => guide.channelType === channelForm.channelType));
const selectedGuide = computed(() => channelGuides.value.find(guide => guide.channelSubType === channelForm.channelSubType));
const routeTargets = computed(() => channels.value.filter(channel => channel.channelType !== "COMPOSITE"));

function openChannelCreate(type: string): void {
  if (!channelMerchant.value || !cLoaded.value) return;
  channelEditing.value = null;
  Object.assign(channelForm, {
    channelType: type,
    channelSubType: type === "COMPOSITE" ? "AGGREGATE_ROUTE" : catalog.value.find(guide => guide.channelType === type)?.channelSubType ?? "",
    channelName: enumLabel(CHANNEL_TYPES, type),
    appId: "",
    merchantNo: "",
    apiKey: "",
    privateKey: "",
    publicKey: "",
    certPath: "",
    sandboxMode: false,
    notifyUrl: "",
    returnUrl: "",
    status: 0,
    extConfig: "",
    merchantSerialNumber: "",
    serverUrl: "",
    targetChannelId: null,
  });
  channelVisible.value = true;
}

function openChannelEdit(row: MerchantChannelVO): void {
  channelEditing.value = row;
  Object.assign(channelForm, {
    channelType: row.channelType,
    channelSubType: row.channelSubType ?? "",
    channelName: row.channelName ?? "",
    appId: row.appId ?? "",
    merchantNo: row.merchantNo ?? "",
    apiKey: "",
    privateKey: "",
    publicKey: "",
    certPath: "",
    sandboxMode: row.sandboxMode === 1,
    notifyUrl: row.notifyUrl ?? "",
    returnUrl: row.returnUrl ?? "",
    status: row.status,
    extConfig: row.extConfig ?? "",
    merchantSerialNumber: "",
    serverUrl: "",
    targetChannelId: null,
  });
  try {
    const ext = JSON.parse(row.extConfig || "{}");
    channelForm.merchantSerialNumber = String(ext.merchantSerialNumber ?? "");
    channelForm.serverUrl = String(ext.serverUrl ?? "");
    channelForm.targetChannelId = ext.targetChannelId ?? ext.defaultChannelId ?? null;
  } catch { /* 原始 JSON 保留在高级配置中，由提交校验给出提示。 */ }
  channelVisible.value = true;
}

async function submitChannel(): Promise<void> {
  const merchant = channelMerchant.value;
  if (!merchant) return;
  let ext: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(channelForm.extConfig || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    ext = parsed as Record<string, unknown>;
  } catch {
    ElMessage.warning("扩展配置须为 JSON 对象");
    return;
  }
  if (channelForm.channelType === "WECHAT") ext.merchantSerialNumber = channelForm.merchantSerialNumber.trim();
  if (channelForm.channelType === "ALIPAY") ext.serverUrl = channelForm.serverUrl.trim();
  if (channelForm.channelType === "COMPOSITE") {
    delete ext.defaultChannelId;
    ext.targetChannelId = channelForm.targetChannelId;
  }
  const body: ChannelConfigDTO = {
    merchantId: merchant.id,
    channelType: channelForm.channelType,
    channelSubType: channelForm.channelSubType || undefined,
    channelName: channelForm.channelName || undefined,
    appId: channelForm.appId || undefined,
    merchantNo: channelForm.merchantNo || undefined,
    apiKey: channelForm.apiKey || undefined,
    privateKey: channelForm.privateKey || undefined,
    publicKey: channelForm.publicKey || undefined,
    certPath: channelForm.certPath || undefined,
    sandboxMode: channelForm.sandboxMode ? 1 : 0,
    notifyUrl: channelForm.notifyUrl || undefined,
    returnUrl: channelForm.returnUrl || undefined,
    status: channelForm.status,
    extConfig: JSON.stringify(ext),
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
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存渠道失败");
  } finally {
    channelSubmitting.value = false;
  }
}

/** 渠道启停 */
async function onChannelOperate(row: MerchantChannelVO, action: "enable" | "disable"): Promise<void> {
  if (channelOperating.value !== null) return;
  const label = action === "enable" ? "启用" : "禁用";
  try {
    await ElMessageBox.confirm(`确认${label}渠道「${row.channelName ?? row.channelType}」？`, `${label}渠道`, {
      type: "warning",
    });
  } catch {
    return; // 用户取消
  }
  channelOperating.value = row.id;
  try {
    await operateChannel(row.id, action);
    ElMessage.success(`渠道已${label}`);
    await loadChannels();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `${label}渠道失败`);
  } finally {
    channelOperating.value = null;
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
    await loadMerchants();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除渠道失败");
  }
}

onMounted(() => {
  void loadCatalog();
});
</script>

<template>
  <div class="pay-page pay-page--merchant">
    <!-- 商户列表 -->
    <div class="pay-card pay-card--merchant">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">商户管理</span>
        <ReButton type="primary" @click="openMerchantCreate">新建商户</ReButton>
      </div>
      <el-form inline :model="mFilters" @submit.prevent>
        <ReFormItem label="商户名称">
          <el-input v-model="mFilters.merchantName" placeholder="商户名称" clearable style="width: 200px" @keyup.enter="loadMerchants(1)" />
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="mFilters.status" placeholder="全部" clearable style="width: 140px">
            <ReOption v-for="s in MERCHANT_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem>
          <ReButton type="primary" :loading="mLoading" @click="loadMerchants(1)">查询</ReButton>
          <ReButton @click="mFilters.merchantName = ''; mFilters.status = ''; loadMerchants(1)">重置</ReButton>
        </ReFormItem>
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
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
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
            <ReTag :type="row.paymentWalletEnabled ? 'success' : 'info'" size="small">
              {{ row.paymentWalletEnabled ? "开启" : "关闭" }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <ReTag :type="merchantStatusTag(row.status)" size="small">
              {{ row.statusDesc ?? enumLabel(MERCHANT_STATUSES, row.status) }}
            </ReTag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="370" fixed="right">
          <template #default="{ row }">
            <ReButton icon="Edit" size="small" @click="openMerchantEdit(row)">编辑</ReButton>
            <ReButton icon="Setting" size="small" @click="openMerchantConfig(row)">设置</ReButton>
            <ReButton icon="CreditCard" size="small" @click="openChannels(row)">支付方式</ReButton>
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
    <ReDrawer v-model="channelsVisible" title="商户支付渠道" size="900px" class="pay-drawer" destroy-on-close close-only footer-hidden>
    <div class="pay-card pay-card--drawer">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付渠道</span>
        <ReButton type="primary" @click="openChannelCreate">新建渠道</ReButton>
      </div>
      <el-form inline :model="cFilters" @submit.prevent>
        <ReFormItem label="商户ID">
          <el-input v-model="cFilters.merchantId" placeholder="商户ID" clearable style="width: 130px" @keyup.enter="loadChannels" />
        </ReFormItem>
        <ReFormItem label="渠道类型">
          <el-select v-model="cFilters.channelType" placeholder="全部" clearable style="width: 150px">
            <ReOption v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="cFilters.status" placeholder="全部" clearable style="width: 130px">
            <ReOption v-for="s in CHANNEL_STATUSES" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem>
          <ReButton type="primary" :loading="cLoading" @click="loadChannels">查询</ReButton>
          <ReButton @click="cFilters.merchantId = ''; cFilters.channelType = ''; cFilters.status = ''; loadChannels()">重置</ReButton>
        </ReFormItem>
      </el-form>

      <ReTable :data="channels" :loading="cLoading" engine="element" class="pay-table" :toolbar="false" :page-sizes="[10, 20, 50]" :layout-table="{ fill: false, minHeight: 0 }" :config="{ selection: { enable: false } }">
        <el-table-column label="渠道ID" width="80" align="center">
          <template #default="{ row }">{{ row.id }}</template>
        </el-table-column>
        <el-table-column label="商户" width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.merchantName ?? row.merchantId }}</template>
        </el-table-column>
        <el-table-column label="渠道类型" width="110">
          <template #default="{ row }">
            <ReTag :type="CHANNEL_TYPE_TAG[row.channelType] ?? 'info'" size="small">
              {{ enumLabel(CHANNEL_TYPES, row.channelType) }}
            </ReTag>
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
            <ReTag :type="row.sandboxMode ? 'warning' : 'info'" size="small">{{ row.sandboxMode ? "是" : "否" }}</ReTag>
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
            <ReTag :type="channelStatusTag(row.status)" size="small">{{ row.status === 1 ? "启用" : "禁用" }}</ReTag>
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
      </ReTable>

      <!-- 渠道开通指南（来自 /channel/catalog） -->
      <div v-if="catalog.length" class="pay-toolbar" style="margin-top: 4px">
        <span class="pay-toolbar-title">渠道开通指南</span>
      </div>
      <ReTable v-if="catalog.length" :data="catalog" engine="element" class="pay-table" :toolbar="false" size="small" :page-sizes="[5, 10, 20]" :layout-table="{ fill: false, minHeight: 0 }" :config="{ selection: { enable: false } }">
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
      </ReTable>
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
        <ReFormItem label="商户名称" required>
          <el-input v-model="merchantForm.merchantName" placeholder="商户名称" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="联系人">
          <el-input v-model="merchantForm.contactName" placeholder="联系人" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="联系电话">
          <el-input v-model="merchantForm.contactPhone" placeholder="联系电话" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="联系邮箱">
          <el-input v-model="merchantForm.contactEmail" placeholder="联系邮箱" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="merchantForm.remark" placeholder="备注" style="width: 320px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="merchantVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="merchantSubmitting" @click="submitMerchant">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 按商户集中配置回调、订单策略、钱包与支付方式 -->
    <ReDrawer
      v-model="merchantConfigVisible"
      :title="`商户配置${merchantConfigMerchant ? '：' + merchantConfigMerchant.merchantName : ''}`"
      size="620px"
      class="pay-drawer"
      destroy-on-close
      close-only
      footer-hidden
    >
      <div class="pay-config-stack">
        <section class="pay-config-section">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">商户默认回调</span>
          </div>
          <p class="pay-config-hint">渠道可覆盖商户默认地址。通知地址留空时由全局回调模板补全；回跳地址留空时沿用订单请求地址。</p>
          <el-form label-width="120px">
            <ReFormItem label="默认通知地址">
              <el-input v-model="merchantConfigForm.defaultNotifyUrl" placeholder="留空时由支付全局回调模板补全" />
            </ReFormItem>
            <ReFormItem label="默认回跳地址">
              <el-input v-model="merchantConfigForm.defaultReturnUrl" placeholder="留空时由订单请求决定" />
            </ReFormItem>
            <ReFormItem label="启用商户钱包">
              <el-switch v-model="merchantConfigForm.paymentWalletEnabled" />
            </ReFormItem>
          </el-form>
          <div class="pay-config-actions">
            <ReButton type="primary" :loading="merchantConfigSubmitting" @click="submitMerchantConfig">保存商户配置</ReButton>
            <ReButton @click="merchantConfigMerchant && openWalletLimit(merchantConfigMerchant)">钱包限额</ReButton>
          </div>
        </section>

        <section class="pay-config-section">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">订单支付策略</span>
          </div>
          <el-form label-width="150px">
            <ReFormItem label="订单可重复支付">
              <el-switch v-model="payCfgForm.orderReusable" :disabled="!payCfgLoaded" />
            </ReFormItem>
            <ReFormItem label="订单超时时间（分钟）">
              <el-input-number v-model="payCfgForm.orderTimeoutMinutes" :min="1" :max="1440" :disabled="!payCfgLoaded" />
            </ReFormItem>
            <ReFormItem label="待支付订单上限">
              <el-input-number v-model="payCfgForm.pendingOrderLimit" :min="0" :max="9999" :disabled="!payCfgLoaded" />
            </ReFormItem>
            <ReFormItem label="超时订单自动取消">
              <el-switch v-model="payCfgForm.autoCancelTimeoutOrder" :disabled="!payCfgLoaded" />
            </ReFormItem>
          </el-form>
          <p v-if="!payCfgLoading && !payCfgLoaded" class="pay-config-hint" role="alert">订单策略读取失败，请关闭抽屉后重新打开；读取成功前不能保存。</p>
          <div class="pay-config-actions">
            <ReButton type="primary" :loading="payCfgSubmitting || payCfgLoading" :disabled="!payCfgLoaded" @click="submitPayConfig">保存订单策略</ReButton>
          </div>
        </section>

        <section class="pay-config-section pay-config-section--channels">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">支付方式</span>
            <ReButton type="primary" @click="openMerchantChannels">管理支付方式</ReButton>
          </div>
          <p class="pay-config-hint">为该商户开通多种支付渠道；通知地址依次使用订单请求、渠道、商户默认值，最后回退到支付全局模板。回跳地址依次使用订单请求、渠道、商户默认值。</p>
        </section>
      </div>
    </ReDrawer>

    <!-- 商户钱包限额 -->
    <ReDialog
      v-model="limitVisible"
      :title="`商户钱包限额${limitMerchant ? '：' + limitMerchant.merchantName : ''}`"
      width="560px"
      destroy-on-close
    >
      <el-form label-width="150px">
        <ReFormItem v-for="f in LIMIT_FIELDS" :key="f.key" :label="f.label">
          <el-input v-model="limitForm[f.key]" placeholder="金额（元），留空为不限" style="width: 240px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="limitVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="limitSubmitting" @click="submitWalletLimit">保存</ReButton>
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
        <ReFormItem label="商户ID" required>
          <el-input v-model="channelForm.merchantId" placeholder="商户ID" style="width: 240px" />
        </ReFormItem>
        <ReFormItem label="渠道类型" required>
          <el-select v-model="channelForm.channelType" style="width: 240px">
            <ReOption v-for="t in CHANNEL_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="渠道名称">
          <el-input v-model="channelForm.channelName" placeholder="渠道名称" style="width: 240px" />
        </ReFormItem>
        <ReFormItem label="AppID">
          <el-input v-model="channelForm.appId" placeholder="应用 AppID" style="width: 240px" />
        </ReFormItem>
        <ReFormItem label="商户号">
          <el-input v-model="channelForm.merchantNo" placeholder="渠道商户号" style="width: 240px" />
        </ReFormItem>
        <ReFormItem label="API Key">
          <el-input v-model="channelForm.apiKey" placeholder="留空保持原凭据不变" style="width: 240px" show-password />
        </ReFormItem>
        <ReFormItem label="私钥">
          <el-input v-model="channelForm.privateKey" type="textarea" :rows="2" placeholder="留空保持原凭据不变" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="公钥">
          <el-input v-model="channelForm.publicKey" type="textarea" :rows="2" placeholder="留空保持原凭据不变" style="width: 320px" />
        </ReFormItem>
        <ReFormItem label="证书路径">
          <el-input v-model="channelForm.certPath" placeholder="证书路径" style="width: 240px" />
        </ReFormItem>
        <ReFormItem label="沙箱模式">
          <el-switch v-model="channelForm.sandboxMode" />
        </ReFormItem>
        <ReFormItem label="回调地址">
          <el-input v-model="channelForm.notifyUrl" placeholder="留空时继承商户默认或支付全局模板" style="width: 320px" />
          <span class="pay-form-tip">优先级：订单请求 → 渠道 → 商户默认 → 全局模板</span>
        </ReFormItem>
        <ReFormItem label="回跳地址">
          <el-input v-model="channelForm.returnUrl" placeholder="留空时继承商户默认或使用订单请求地址" style="width: 320px" />
          <span class="pay-form-tip">优先级：订单请求 → 渠道 → 商户默认</span>
        </ReFormItem>
        <ReFormItem label="状态">
          <ReRadioGroup v-model="channelForm.status" layout="el">
            <ReRadio :value="1">启用</ReRadio>
            <ReRadio :value="0">禁用</ReRadio>
          </ReRadioGroup>
        </ReFormItem>
        <ReFormItem label="扩展配置(JSON)">
          <el-input v-model="channelForm.extConfig" type="textarea" :rows="2" placeholder='{"key":"value"}' style="width: 320px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="channelVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="channelSubmitting" @click="submitChannel">保存</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
