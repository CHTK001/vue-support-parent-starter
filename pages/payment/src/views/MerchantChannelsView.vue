<!--
  商户配置页。

  <p>真实对接 /api/merchant/*（page/size 分页、payment-config、wallet-limit）
  与 /api/channel/*（列表、新建、编辑、启停、删除）。商户与渠道的业务规则
  （判重、级联、凭据校验）由后端负责，前端只做表单收集与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, { type RePageResult, type ReTableLoadParams } from "@repo/ui/re-table";
import { ReFormItem, ReOption } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import PaymentMethodLogo from "../components/PaymentMethodLogo.vue";
import {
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
const BOOLEAN_OPTIONS = [{ label: "关闭", value: false }, { label: "开启", value: true }];
const STATUS_OPTIONS = [{ label: "禁用", value: 0 }, { label: "启用", value: 1 }];
const PAYMENT_METHODS = [
  { value: "WECHAT", label: "微信支付", channelType: "WECHAT", subTypes: ["NATIVE", "JSAPI", "APP"], description: "扫码、公众号与应用内收款" },
  { value: "MINI_PROGRAM", label: "小程序支付", channelType: "WECHAT", subTypes: ["MINI_PROGRAM"], description: "微信小程序内发起支付" },
  { value: "WALLET", label: "钱包支付", channelType: "WALLET", subTypes: ["BALANCE"], description: "使用当前商户的站内钱包余额" },
  { value: "ALIPAY", label: "支付宝支付", channelType: "ALIPAY", subTypes: ["FACE_TO_FACE", "APP", "SANDBOX"], description: "当面扫码与应用内收款" },
  { value: "WECHAT_WEB", label: "微信Web支付", channelType: "WECHAT", subTypes: ["H5"], description: "手机浏览器 H5 支付" },
  { value: "ALIPAY_WEB", label: "支付宝Web支付", channelType: "ALIPAY", subTypes: ["WEB", "WAP"], description: "电脑网站与手机网站收款" },
];
type PaymentMethod = typeof PAYMENT_METHODS[number];

function channelMethod(channel: Pick<MerchantChannelVO, "channelType" | "channelSubType">): PaymentMethod | undefined {
  return PAYMENT_METHODS.find(method => method.channelType === channel.channelType && method.subTypes.includes(channel.channelSubType ?? ""))
    ?? (!channel.channelSubType ? PAYMENT_METHODS.find(method => method.channelType === channel.channelType) : undefined);
}

const methodCards = computed(() => PAYMENT_METHODS.map(method => ({
  ...method,
  channels: channels.value.filter(channel => channelMethod(channel)?.value === method.value),
  guides: catalog.value.filter((guide: PaymentMethodGuideVO) => guide.channelType === method.channelType && method.subTypes.includes(guide.channelSubType ?? "")),
})));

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
  refundNotifyUrl: "",
  h5Type: "",
  appName: "",
  appUrl: "",
  charset: "",
  format: "",
  signType: "",
});
const editingMethod = ref<PaymentMethod>(PAYMENT_METHODS[0]!);
// 仅保存本页各入口的展开状态，不影响渠道启停，也不清空收起的配置。
const advancedOpen = reactive<Record<string, boolean>>({});
const channelAdvancedOpen = computed({
  get: () => advancedOpen[editingMethod.value.value] ?? false,
  set: (value: boolean) => { advancedOpen[editingMethod.value.value] = value; },
});
const channelEnabled = computed(() => channelForm.status === 1);
type RequiredChannelField = "appId" | "merchantNo" | "apiKey" | "privateKey" | "publicKey" | "merchantSerialNumber";
const requiredChannelFields = computed<RequiredChannelField[]>(() => channelForm.channelType === "WECHAT"
  ? ["appId", "merchantNo", "apiKey", "privateKey", "merchantSerialNumber"]
  : channelForm.channelType === "ALIPAY" ? ["appId", "privateKey", "publicKey"] : []);
function isSecretConfigured(field: "apiKey" | "privateKey" | "publicKey"): boolean {
  if (!channelEditing.value) return false;
  if (field === "apiKey") return channelEditing.value.apiKeyConfigured === true;
  if (field === "privateKey") return channelEditing.value.privateKeyConfigured === true;
  return channelEditing.value.publicKeyConfigured === true;
}
function channelFieldRequired(field: RequiredChannelField): boolean {
  if (!channelEnabled.value || !requiredChannelFields.value.includes(field)) return false;
  return field === "apiKey" || field === "privateKey" || field === "publicKey"
    ? !isSecretConfigured(field)
    : true;
}
function credentialTip(field: "apiKey" | "privateKey" | "publicKey"): string {
  if (isSecretConfigured(field)) return "已配置的凭据不会回显；留空保持原凭据不变。";
  if (channelEnabled.value) return "渠道启用时必填，请填写平台提供的凭据。";
  return "凭据不会回显；启用渠道前请填写平台提供的凭据。";
}
type AdvancedFieldKey = "refundNotifyUrl" | "h5Type" | "appName" | "appUrl" | "serverUrl" | "charset" | "format" | "signType";
interface AdvancedField {
  key: AdvancedFieldKey;
  label: string;
  placeholder: string;
  tip: string;
}
const WECHAT_ADVANCED_FIELDS: AdvancedField[] = [
  { key: "refundNotifyUrl", label: "退款通知地址", placeholder: "留空使用退款链路默认地址", tip: "优先使用此地址；留空时使用退款请求解析后的通知地址，再回退到渠道通知地址。" },
];
const H5_ADVANCED_FIELDS: AdvancedField[] = [
  { key: "h5Type", label: "H5 场景类型", placeholder: "留空使用 Wap", tip: "填写微信 H5 支付的网站场景类型；留空时使用 Wap。" },
  { key: "appName", label: "网站名称", placeholder: "留空使用 payment-console", tip: "用于微信 H5 支付的网站名称；留空时使用 payment-console。" },
  { key: "appUrl", label: "网站地址", placeholder: "微信 H5 支付的网站地址", tip: "用于微信 H5 支付；支付请求中的有效回跳地址优先于此配置，留空时不补充网站地址。" },
];
const ALIPAY_ADVANCED_FIELDS: AdvancedField[] = [
  { key: "serverUrl", label: "支付宝网关", placeholder: "留空使用默认网关", tip: "留空使用生产或沙箱环境的默认网关，由沙箱模式决定。" },
  { key: "charset", label: "字符编码", placeholder: "留空使用 UTF-8", tip: "填写支付宝请求的字符编码；留空时使用 UTF-8。" },
  { key: "format", label: "数据格式", placeholder: "留空使用 json", tip: "填写支付宝请求的数据格式；留空时使用 json。" },
  { key: "signType", label: "签名类型", placeholder: "留空使用 RSA2", tip: "填写与支付宝应用密钥匹配的签名类型；留空时使用 RSA2。" },
];
const channelAdvancedFields = computed(() => {
  switch (editingMethod.value.value) {
    case "WECHAT":
    case "MINI_PROGRAM":
      return WECHAT_ADVANCED_FIELDS;
    case "WECHAT_WEB":
      return [...WECHAT_ADVANCED_FIELDS, ...H5_ADVANCED_FIELDS];
    case "ALIPAY":
    case "ALIPAY_WEB":
      return ALIPAY_ADVANCED_FIELDS;
    default:
      return [];
  }
});
const channelGuides = computed(() => catalog.value.filter((guide: PaymentMethodGuideVO) => guide.channelType === editingMethod.value.channelType
  && editingMethod.value.subTypes.includes(guide.channelSubType ?? "")));
const selectedGuide = computed(() => channelGuides.value.find(guide => guide.channelSubType === channelForm.channelSubType));

function openChannelCreate(method: PaymentMethod): void {
  if (!channelMerchant.value || !cLoaded.value) return;
  channelEditing.value = null;
  editingMethod.value = method;
  Object.assign(channelForm, {
    channelType: method.channelType,
    channelSubType: method.subTypes[0],
    channelName: method.label,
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
    refundNotifyUrl: "",
    h5Type: "",
    appName: "",
    appUrl: "",
    charset: "",
    format: "",
    signType: "",
  });
  channelVisible.value = true;
}

function openChannelEdit(row: MerchantChannelVO): void {
  const method = channelMethod(row);
  if (!method) return;
  editingMethod.value = method;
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
    refundNotifyUrl: "",
    h5Type: "",
    appName: "",
    appUrl: "",
    charset: "",
    format: "",
    signType: "",
  });
  try {
    const ext: unknown = JSON.parse(row.extConfig || "{}");
    if (!ext || typeof ext !== "object" || Array.isArray(ext)) throw new Error();
    const values = ext as Record<string, unknown>;
    channelForm.merchantSerialNumber = String(values.merchantSerialNumber ?? "");
    for (const field of channelAdvancedFields.value) {
      channelForm[field.key] = String(values[field.key] ?? "");
    }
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
  for (const field of channelAdvancedFields.value) {
    const value = channelForm[field.key].trim();
    if (value || Object.hasOwn(ext, field.key)) ext[field.key] = value;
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
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <ReButton layout="square" icon="Edit" tip="编辑商户" @click="openMerchantEdit(row)" />
            <ReButton layout="square" icon="Setting" tip="商户设置" @click="openMerchantConfig(row)" />
            <ReButton layout="square" icon="CreditCard" tip="支付方式" @click="openChannels(row)" />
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

    <!-- 支付方式始终归属于当前商户，不提供可修改的商户 ID。 -->
    <ReDrawer v-model="channelsVisible" :title="`支付方式：${channelMerchant?.merchantName ?? ''}`" size="900px" destroy-on-close close-only footer-hidden>
      <div class="pay-methods" :aria-busy="cLoading">
        <div class="pay-methods-context">
          <div><strong>{{ channelMerchant?.merchantName }}</strong><span class="pay-form-tip">选择支付方式配置收款参数，再启用渠道。</span></div>
          <ReButton icon="Refresh" :loading="cLoading" @click="loadChannels">刷新</ReButton>
        </div>
        <p v-if="!cLoading && !cLoaded" role="alert" class="pay-form-tip">支付方式读取失败，请刷新后重试。</p>
        <div class="pay-method-grid">
          <section v-for="method in methodCards" :key="method.value" class="pay-method-card" :data-method="method.value">
            <div class="pay-method-card__head">
              <PaymentMethodLogo :type="method.channelType" :label="method.label" />
              <div class="pay-method-card__heading"><strong>{{ method.label }}</strong><span class="pay-form-tip">{{ method.description }}</span></div>
              <ReButton v-if="method.guides.length" layout="square" icon="InfoFilled" :aria-label="`${method.label}配置提示`" :tip="method.guides.map((guide: PaymentMethodGuideVO) => guide.summary).filter(Boolean).join('；')" />
            </div>
            <template v-if="cLoaded">
              <div v-for="channel in method.channels" :key="channel.id" class="pay-method-channel" :data-channel-id="channel.id">
                <div class="pay-method-channel__name"><strong>{{ channel.channelName || method.label }}</strong><ReTag v-if="channel.sandboxMode === 1" type="warning" size="small">沙箱</ReTag></div>
                <span class="pay-form-tip">{{ channel.channelSubType || '默认场景' }} · {{ channel.status === 1 ? '已启用' : '已禁用' }}</span>
                <div class="pay-method-channel__actions">
                  <ReSegmented :model-value="channel.status" :options="STATUS_OPTIONS" :aria-label="`${channel.channelName || method.label}状态`" :disabled="channelOperating !== null || cLoading" @change="(value: string | number | boolean) => onChannelOperate(channel, value === 1 ? 'enable' : 'disable')" />
                  <ReButton layout="square" icon="Edit" :tip="`编辑${channel.channelName || method.label}`" @click="openChannelEdit(channel)" />
                  <ReButton layout="square" icon="Delete" type="danger" :tip="`删除${channel.channelName || method.label}`" @click="onChannelDelete(channel)" />
                </div>
              </div>
              <div v-if="!method.channels.length" class="pay-method-unconfigured"><span class="pay-form-tip">未配置</span><ReSegmented :model-value="0" :options="STATUS_OPTIONS" disabled :aria-label="`${method.label}状态，请先配置`" /></div>
            </template>
            <p v-else class="pay-form-tip">{{ cLoading ? '读取配置中…' : '配置未读取' }}</p>
            <ReButton type="primary" plain :disabled="!cLoaded || cLoading" @click="openChannelCreate(method)">{{ method.channels.length ? '添加配置' : '配置' }}{{ method.label }}</ReButton>
          </section>
        </div>
      </div>
    </ReDrawer>

    <!-- 商户新建/编辑 -->
    <ReDialog
      v-model="merchantVisible"
      :title="merchantEditing ? `编辑商户：${merchantEditing.merchantName}` : '新建商户'"
      width="640px"
      destroy-on-close
    >
      <el-form label-width="110px" class="pay-merchant-form" @submit.prevent>
        <ReFormItem label="商户名称" required>
          <el-input v-model="merchantForm.merchantName" placeholder="商户名称" />
        </ReFormItem>
        <ReFormItem label="联系人">
          <el-input v-model="merchantForm.contactName" placeholder="联系人" />
        </ReFormItem>
        <ReFormItem label="联系电话">
          <el-input v-model="merchantForm.contactPhone" placeholder="联系电话" />
        </ReFormItem>
        <ReFormItem label="联系邮箱">
          <el-input v-model="merchantForm.contactEmail" placeholder="联系邮箱" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="merchantForm.remark" placeholder="备注" />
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
          <el-form label-width="120px">
            <ReFormItem label="默认通知地址">
              <el-input v-model="merchantConfigForm.defaultNotifyUrl" placeholder="通知地址">
                <template #suffix><el-tooltip content="通知地址优先级：订单请求 → 渠道 → 商户默认 → 全局回调模板。留空时回退到全局模板。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="默认通知地址说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
              </el-input>
            </ReFormItem>
            <ReFormItem label="默认回跳地址">
              <el-input v-model="merchantConfigForm.defaultReturnUrl" placeholder="回跳地址">
                <template #suffix><el-tooltip content="回跳地址优先级：订单请求 → 渠道 → 商户默认。留空时不设置商户默认地址。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="默认回跳地址说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
              </el-input>
            </ReFormItem>
            <ReFormItem label="启用商户钱包">
              <ReSegmented v-model="merchantConfigForm.paymentWalletEnabled" :options="BOOLEAN_OPTIONS" aria-label="启用商户钱包" />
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
              <ReSegmented v-model="payCfgForm.orderReusable" :options="BOOLEAN_OPTIONS" :disabled="!payCfgLoaded" aria-label="订单可重复支付" />
            </ReFormItem>
            <ReFormItem label="订单超时时间（分钟）">
              <el-input-number v-model="payCfgForm.orderTimeoutMinutes" :min="1" :max="1440" :disabled="!payCfgLoaded" />
            </ReFormItem>
            <ReFormItem label="待支付订单上限">
              <el-input-number v-model="payCfgForm.pendingOrderLimit" :min="0" :max="9999" :disabled="!payCfgLoaded" />
            </ReFormItem>
            <ReFormItem label="超时订单自动取消">
              <ReSegmented v-model="payCfgForm.autoCancelTimeoutOrder" :options="BOOLEAN_OPTIONS" :disabled="!payCfgLoaded" aria-label="超时订单自动取消" />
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
      <el-form label-width="130px" class="pay-merchant-form" @submit.prevent>
        <ReFormItem v-for="f in LIMIT_FIELDS" :key="f.key" :label="f.label">
          <el-input v-model="limitForm[f.key]" placeholder="金额（元）">
            <template #suffix><el-tooltip content="金额单位为元，留空表示不限额。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" :aria-label="`${f.label}说明`"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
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
      :title="`${channelEditing ? '编辑' : '配置'}${editingMethod.label}`"
      width="680px"
      destroy-on-close
    >
      <div class="pay-channel-context"><PaymentMethodLogo :type="channelForm.channelType" :label="editingMethod.label" /><span>{{ channelMerchant?.merchantName }}</span></div>
      <el-form label-width="140px" class="pay-channel-form" @submit.prevent>
        <ReFormItem v-if="channelGuides.length" label="支付场景">
          <el-select v-model="channelForm.channelSubType" placeholder="选择支付场景" :disabled="!!channelEditing">
            <ReOption v-if="channelForm.channelSubType && !channelGuides.some((guide: PaymentMethodGuideVO) => guide.channelSubType === channelForm.channelSubType)" :label="channelForm.channelSubType" :value="channelForm.channelSubType" />
            <ReOption v-for="guide in channelGuides" :key="guide.channelSubType ?? ''" :label="guide.title ?? guide.channelSubType ?? '默认场景'" :value="guide.channelSubType ?? ''" />
          </el-select>
          <ReButton v-if="selectedGuide" layout="square" icon="InfoFilled" aria-label="支付场景配置提示" :tip="[selectedGuide.summary, ...(selectedGuide.tips ?? []), ...(selectedGuide.requiredMaterials ?? [])].filter(Boolean).join('；')" />
        </ReFormItem>
        <ReFormItem label="渠道名称">
          <el-input v-model="channelForm.channelName" placeholder="渠道名称">
            <template #suffix><el-tooltip content="用于区分当前商户下同一支付方式的不同配置。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="渠道名称说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem v-if="['WECHAT', 'ALIPAY'].includes(channelForm.channelType)" :label="channelForm.channelType === 'ALIPAY' ? '支付宝应用 ID' : '应用 AppID'" :required="channelFieldRequired('appId')">
          <el-input v-model="channelForm.appId" placeholder="支付平台分配的应用 ID" />
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType === 'WECHAT'" label="渠道商户号" :required="channelFieldRequired('merchantNo')">
          <el-input v-model="channelForm.merchantNo" placeholder="支付平台分配的商户号" />
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType === 'WECHAT'" label="APIv3 密钥" :required="channelFieldRequired('apiKey')">
          <el-input v-model="channelForm.apiKey" placeholder="填写支付平台密钥" show-password autocomplete="new-password">
            <template #suffix><el-tooltip :content="credentialTip('apiKey')" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="APIv3密钥说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem v-if="['WECHAT', 'ALIPAY'].includes(channelForm.channelType)" :label="channelForm.channelType === 'WECHAT' ? '商户私钥' : '应用私钥'" :required="channelFieldRequired('privateKey')">
          <div class="pay-textarea-tip">
            <el-input v-model="channelForm.privateKey" type="textarea" :rows="3" placeholder="填写应用或商户私钥" />
            <el-tooltip :content="credentialTip('privateKey')" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="私钥说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType === 'ALIPAY'" label="支付宝公钥" :required="channelFieldRequired('publicKey')">
          <div class="pay-textarea-tip">
            <el-input v-model="channelForm.publicKey" type="textarea" :rows="3" placeholder="填写支付宝公钥" />
            <el-tooltip :content="credentialTip('publicKey')" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="支付宝公钥说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType === 'WECHAT'" label="商户证书序列号" :required="channelFieldRequired('merchantSerialNumber')">
          <el-input v-model="channelForm.merchantSerialNumber" placeholder="微信商户 API 证书序列号" />
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType === 'ALIPAY'" label="沙箱模式">
          <ReSegmented v-model="channelForm.sandboxMode" :options="BOOLEAN_OPTIONS" aria-label="沙箱模式" />
        </ReFormItem>
        <p v-if="channelForm.channelType === 'WALLET'" class="pay-form-tip">钱包支付无需第三方密钥。请同时在商户设置中开启钱包，并配置钱包限额。</p>
        <ReFormItem v-if="channelForm.channelType !== 'WALLET'" label="回调地址">
          <el-input v-model="channelForm.notifyUrl" placeholder="回调地址">
            <template #suffix><el-tooltip content="优先级：订单请求 → 渠道 → 商户默认 → 全局模板。留空时继承商户默认或全局模板。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="渠道回调地址说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem v-if="channelForm.channelType !== 'WALLET'" label="回跳地址">
          <el-input v-model="channelForm.returnUrl" placeholder="回跳地址">
            <template #suffix><el-tooltip content="优先级：订单请求 → 渠道 → 商户默认。留空时不设置渠道回跳地址。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="渠道回跳地址说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="状态">
          <ReSegmented v-model="channelForm.status" :options="STATUS_OPTIONS" aria-label="渠道状态" />
        </ReFormItem>
        <p v-if="channelEnabled" class="pay-form-tip pay-channel-required-hint">启用时，带星号字段按平台规则必填；已配置的密钥不会回显，留空保留原凭据。</p>
        <section class="pay-advanced-config" :data-advanced-method="editingMethod.value">
          <ReFormItem label="高级配置">
            <ReSegmented v-model="channelAdvancedOpen" :options="BOOLEAN_OPTIONS" :aria-label="`${editingMethod.label}高级配置`" />
          </ReFormItem>
          <div v-if="channelAdvancedOpen" class="pay-advanced-config__fields">
            <ReFormItem v-for="field in channelAdvancedFields" :key="field.key" :label="field.label">
              <el-input v-model="channelForm[field.key]" :placeholder="field.placeholder">
                <template #suffix><el-tooltip :content="field.tip" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" :aria-label="`${field.label}说明`"><el-icon><InfoFilled /></el-icon></button></el-tooltip></template>
              </el-input>
            </ReFormItem>
            <ReFormItem label="扩展配置 JSON">
              <div class="pay-textarea-tip">
                <el-input v-model="channelForm.extConfig" type="textarea" :rows="3" placeholder="JSON 对象" />
                <el-tooltip content="补充配置须为 JSON 对象；上方专用字段优先，其他已有字段会保留。" :trigger="['hover', 'focus', 'click']"><button type="button" class="pay-input-tip" aria-label="扩展配置说明"><el-icon><InfoFilled /></el-icon></button></el-tooltip>
              </div>
            </ReFormItem>
          </div>
        </section>
      </el-form>
      <template #footer>
        <ReButton @click="channelVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="channelSubmitting" @click="submitChannel">保存</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
