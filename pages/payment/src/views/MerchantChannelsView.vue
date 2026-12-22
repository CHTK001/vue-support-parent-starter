<!--
  商户配置页。

  <p>真实对接 /api/merchant/*（page/size 分页、payment-config、wallet-limit）
  与 /api/channel/*（列表、新建、编辑、启停、删除）。商户与渠道的业务规则
  （判重、级联、凭据校验）由后端负责，前端只做表单收集与结果展示。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable, {
  type RePageResult,
  type ReTableColumn,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import { ReFormItem, ReOption } from "@repo/ui/re-kit";
import PayTableState from "../components/PayTableState.vue";
import ReTag from "@repo/ui/re-tag";
import ReRibbon from "@repo/ui/re-ribbon";
import ReTags, { type ReTagsIconItem } from "@repo/ui/re-tags";
import PaymentMethodLogo from "../components/PaymentMethodLogo.vue";
import {
  MERCHANT_STATUSES,
  type ChannelConfigDTO,
  type MerchantChannelVO,
  type MerchantDTO,
  type MerchantPaymentConfigVO,
  type MerchantVO,
  type MerchantWalletLimitVO,
  type MerchantWalletLimitDTO,
  type PaymentMethodGuideVO,
  createChannel,
  createMerchant,
  deleteChannel,
  deleteMerchant,
  fetchChannelCatalog,
  fetchChannelList,
  fetchMerchantDetail,
  fetchMerchantPage,
  fetchMerchantPaymentConfig,
  fetchMerchantWalletLimit,
  checkChannelCredential,
  fetchChannelBalance,
  operateChannel,
  type ChannelCredentialCheckVO,
  type ChannelBalanceVO,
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
  statusText,
} from "./payCommon";
import { useSearchUrlSync } from "./useSearchUrlSync";

// ==================== 商户列表 ====================
const merchantSearch = ref<Record<string, unknown>>({
  merchantName: "",
  status: "",
});
// 筛选条件与 URL 同步：刷新/收藏/分享都能还原商户名称与状态
useSearchUrlSync(merchantSearch);
/** 商户状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const MERCHANT_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...MERCHANT_STATUSES.map((s) => ({ label: s.label, value: s.value })),
];
/** 商户主表列定义与原 element 子列逐列对齐（服务端分页 loader 供数） */
const merchantColumns: ReTableColumn[] = [
  { prop: "id", label: "商户ID", slot: "id", width: 80, align: "center" },
  { prop: "merchantNo", label: "商户编号", slot: "merchantNo", width: 150, showOverflowTooltip: true },
  { prop: "merchantName", label: "商户名称", slot: "merchantName", minWidth: 210 },
  { prop: "contactName", label: "联系人", slot: "contactName", width: 110 },
  { prop: "contactPhone", label: "联系电话", slot: "contactPhone", width: 130 },
  { prop: "channelCount", label: "渠道数", slot: "channelCount", width: 80, align: "center" },
  { prop: "paymentWalletEnabled", label: "钱包", slot: "wallet", width: 80, align: "center" },
  { prop: "status", label: "状态", slot: "status", width: 90 },
  { prop: "createdAt", label: "创建时间", slot: "createdAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 220, fixed: "right" },
];
const merchantStatusFilter = ref<string | number>("");

function onMerchantStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  merchantStatusFilter.value = next;
  merchantSearch.value.status = next;
  void loadMerchants(1);
}

function onMerchantSearchReset(): void {
  merchantStatusFilter.value = "";
  merchantSearch.value.status = "";
  void loadMerchants(1);
}

const SEARCH_MERCHANT: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantName",
      label: "商户名称",
      type: "input",
      placeholder: "商户名称",
    },
  ],
};
const mPage = ref(1);
const mSize = ref(10);
const mLoading = ref(false);
/** 商户列表首载完成标志：骨架屏只在首次取数完成前显示 */
const merchantsReady = ref(false);
const merchantTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);
const merchantChannels = reactive<
  Record<number, MerchantChannelVO[] | undefined>
>({});
const merchantChannelErrors = reactive<Record<number, boolean>>({});
let merchantPageVersion = 0;

async function loadMerchantPage({
  page,
  pageSize,
}: ReTableLoadParams): Promise<RePageResult> {
  const version = ++merchantPageVersion;
  mLoading.value = true;
  try {
    const result = await fetchMerchantPage({
      page,
      size: pageSize,
      merchantName:
        String(merchantSearch.value.merchantName ?? "").trim() || undefined,
      status:
        String(merchantSearch.value.status ?? "") === ""
          ? undefined
          : Number(merchantSearch.value.status),
    });
    for (const merchant of result.data ?? []) {
      delete merchantChannels[merchant.id];
      delete merchantChannelErrors[merchant.id];
      void fetchChannelList({ merchantId: merchant.id })
        .then((result) => {
          if (version === merchantPageVersion)
            merchantChannels[merchant.id] = result;
        })
        .catch(() => {
          if (version === merchantPageVersion)
            merchantChannelErrors[merchant.id] = true;
        });
    }
    return {
      data: (result.data ?? []) as unknown as Record<string, unknown>[],
      total: result.total ?? 0,
    };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载商户失败");
    return { data: [], total: 0 };
  } finally {
    mLoading.value = false;
    merchantsReady.value = true;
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
/** 正在启停/删除的商户 id：同一时刻只允许一行写操作在途。 */
const merchantBusyId = ref<number | null>(null);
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
  if (merchantSubmitting.value) return;
  if (!merchantForm.merchantName.trim()) {
    ElMessage.warning("请填写商户名称");
    return;
  }
  const body: MerchantDTO = {
    merchantName: merchantForm.merchantName.trim(),
    contactName: merchantForm.contactName || undefined,
    contactPhone: merchantForm.contactPhone || undefined,
    contactEmail: merchantForm.contactEmail || undefined,
    ...(merchantEditing.value
      ? {
          businessLicense: merchantEditing.value.businessLicense ?? undefined,
          legalPerson: merchantEditing.value.legalPerson ?? undefined,
          defaultNotifyUrl: merchantEditing.value.defaultNotifyUrl ?? undefined,
          defaultReturnUrl: merchantEditing.value.defaultReturnUrl ?? undefined,
          paymentWalletEnabled:
            merchantEditing.value.paymentWalletEnabled ?? false,
          paymentAutoCloseEnabled:
            merchantEditing.value.paymentAutoCloseEnabled ?? false,
          paymentAutoCloseMinutes:
            merchantEditing.value.paymentAutoCloseMinutes ?? 30,
          paymentSplitTableEnabled:
            merchantEditing.value.paymentSplitTableEnabled ?? false,
          paymentProfitSharingEnabled:
            merchantEditing.value.paymentProfitSharingEnabled ?? false,
          paymentCouponEnabled:
            merchantEditing.value.paymentCouponEnabled ?? false,
        }
      : {}),
    remark: merchantForm.remark || undefined,
  };
  merchantSubmitting.value = true;
  try {
    const wasEditing = Boolean(merchantEditing.value);
    if (merchantEditing.value) {
      await updateMerchant(merchantEditing.value.id, body);
    } else {
      await createMerchant(body);
    }
    merchantVisible.value = false;
    await loadMerchants();
    ElMessage.success(wasEditing ? "商户已更新" : "商户已创建");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存商户失败");
  } finally {
    merchantSubmitting.value = false;
  }
}

/**
 * 商户开通/关闭支付。
 *
 * <p>开通 = 允许该商户收款，需要先确认；关闭会立即中断该商户全部收款，
 * 确认框写明后果，避免误点导致线上支付中断。</p>
 */
async function onMerchantOperate(
  row: MerchantVO,
  action: "activate" | "deactivate",
): Promise<void> {
  if (merchantBusyId.value !== null) return;
  const label = action === "activate" ? "开通" : "关闭";
  try {
    await ElMessageBox.confirm(
      action === "activate"
        ? `确认开通商户「${row.merchantName}」？开通后该商户可对用户收款。`
        : `确认关闭商户「${row.merchantName}」的支付？关闭后该商户立即停止收款，进行中的下单会失败。`,
      `${label}支付`,
      {
        type: "warning",
        confirmButtonText: label,
        cancelButtonText: "取消",
      },
    );
  } catch {
    return; // 用户取消
  }
  if (merchantBusyId.value !== null) return;
  merchantBusyId.value = row.id;
  try {
    await operateMerchant(row.id, action);
    await loadMerchants();
    ElMessage.success(`商户已${label}`);
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : `${label}商户失败`,
    );
  } finally {
    merchantBusyId.value = null;
  }
}

/** 删除商户（后端级联校验，失败提示后端 message） */
async function onMerchantDelete(row: MerchantVO): Promise<void> {
  if (merchantBusyId.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `确认删除商户「${row.merchantName}」？后端将做级联校验（存在渠道/订单时可能拒绝）。`,
      "删除商户",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (merchantBusyId.value !== null) return;
  merchantBusyId.value = row.id;
  try {
    await deleteMerchant(row.id);
    await loadMerchants();
    ElMessage.success("商户已删除");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除商户失败");
  } finally {
    merchantBusyId.value = null;
  }
}

// ---------- 商户统一配置 ----------
const merchantConfigVisible = ref(false);
const merchantConfigMerchant = ref<MerchantVO | null>(null);
const merchantConfigSubmitting = ref(false);
const merchantConfigForm = reactive({
  defaultNotifyUrl: "",
  defaultReturnUrl: "",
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
    const cfg: MerchantPaymentConfigVO = await fetchMerchantPaymentConfig(
      row.id,
    );
    if (loadVersion !== payCfgLoadVersion) return;
    payCfgForm.orderReusable = cfg.orderReusable ?? false;
    payCfgForm.orderTimeoutMinutes = cfg.orderTimeoutMinutes ?? 30;
    payCfgForm.pendingOrderLimit = cfg.pendingOrderLimit ?? 0;
    payCfgForm.autoCancelTimeoutOrder = cfg.autoCancelTimeoutOrder ?? false;
    payCfgLoaded.value = true;
  } catch (error) {
    if (loadVersion === payCfgLoadVersion) {
      ElMessage.error(
        error instanceof Error ? error.message : "读取商户支付配置失败",
      );
    }
  } finally {
    if (loadVersion === payCfgLoadVersion) payCfgLoading.value = false;
  }
}

function merchantSettings(
  merchant: MerchantVO,
  overrides: Partial<MerchantDTO>,
): MerchantDTO {
  return {
    merchantName: merchant.merchantName,
    contactName: merchant.contactName ?? undefined,
    contactPhone: merchant.contactPhone ?? undefined,
    contactEmail: merchant.contactEmail ?? undefined,
    businessLicense: merchant.businessLicense ?? undefined,
    legalPerson: merchant.legalPerson ?? undefined,
    defaultNotifyUrl: merchant.defaultNotifyUrl ?? undefined,
    defaultReturnUrl: merchant.defaultReturnUrl ?? undefined,
    paymentWalletEnabled: merchant.paymentWalletEnabled ?? false,
    paymentAutoCloseEnabled: merchant.paymentAutoCloseEnabled ?? false,
    paymentAutoCloseMinutes: merchant.paymentAutoCloseMinutes ?? 30,
    paymentSplitTableEnabled: merchant.paymentSplitTableEnabled ?? false,
    paymentProfitSharingEnabled: merchant.paymentProfitSharingEnabled ?? false,
    paymentCouponEnabled: merchant.paymentCouponEnabled ?? false,
    remark: merchant.remark ?? undefined,
    ...overrides,
  };
}

async function submitMerchantConfig(): Promise<void> {
  if (merchantConfigSubmitting.value) return;
  const merchant = merchantConfigMerchant.value;
  if (!merchant) return;
  merchantConfigSubmitting.value = true;
  try {
    const updatedMerchant = await updateMerchant(
      merchant.id,
      merchantSettings(merchant, {
        defaultNotifyUrl: merchantConfigForm.defaultNotifyUrl.trim(),
        defaultReturnUrl: merchantConfigForm.defaultReturnUrl.trim(),
      }),
    );
    merchantConfigMerchant.value = updatedMerchant;
    await loadMerchants();
    ElMessage.success("商户配置已保存");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存商户配置失败",
    );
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
  if (payCfgSubmitting.value) return;
  const merchant = payCfgMerchant.value;
  if (!merchant || !payCfgLoaded.value || payCfgLoading.value) return;
  payCfgSubmitting.value = true;
  try {
    await saveMerchantPaymentConfig(merchant.id, { ...payCfgForm });
    const saved = await fetchMerchantPaymentConfig(merchant.id);
    payCfgForm.orderReusable = saved.orderReusable ?? false;
    payCfgForm.orderTimeoutMinutes = saved.orderTimeoutMinutes ?? 30;
    payCfgForm.pendingOrderLimit = saved.pendingOrderLimit ?? 0;
    payCfgForm.autoCancelTimeoutOrder = saved.autoCancelTimeoutOrder ?? false;
    ElMessage.success("支付配置已保存");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存支付配置失败",
    );
  } finally {
    payCfgSubmitting.value = false;
  }
}

// ---------- 商户钱包限额 ----------
const limitVisible = ref(false);
const limitMerchant = ref<MerchantVO | null>(null);
const limitSubmitting = ref(false);
const limitLoading = ref(false);
const limitLoaded = ref(false);
let limitLoadVersion = 0;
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
  if (!walletLimitAvailable(row) || limitSubmitting.value) return;
  const version = ++limitLoadVersion;
  limitMerchant.value = row;
  limitLoaded.value = false;
  limitLoading.value = true;
  for (const f of LIMIT_FIELDS) limitForm[f.key] = "";
  limitVisible.value = true;
  try {
    const limit: MerchantWalletLimitVO = await fetchMerchantWalletLimit(row.id);
    if (version !== limitLoadVersion || !walletLimitAvailable(row)) return;
    for (const f of LIMIT_FIELDS) {
      const value = limit[f.key];
      limitForm[f.key] =
        value == null || Number(value) === 0 ? "" : String(value);
    }
    limitLoaded.value = true;
  } catch (error) {
    if (version === limitLoadVersion)
      ElMessage.error(
        error instanceof Error ? error.message : "读取钱包限额失败",
      );
  } finally {
    if (version === limitLoadVersion) limitLoading.value = false;
  }
}

async function submitWalletLimit(): Promise<void> {
  const merchant = limitMerchant.value;
  if (
    !walletLimitAvailable(merchant) ||
    !limitLoaded.value ||
    limitLoading.value ||
    limitSubmitting.value
  )
    return;
  if (!merchant) return;
  const body: MerchantWalletLimitDTO = {};
  for (const f of LIMIT_FIELDS) {
    const value = limitForm[f.key].trim();
    if (value && !/^\d{1,16}(\.\d{1,2})?$/.test(value)) {
      ElMessage.warning(`${f.label}须为非负金额，最多两位小数`);
      return;
    }
    body[f.key] = !value || Number(value) === 0 ? null : value;
  }
  limitSubmitting.value = true;
  try {
    await saveMerchantWalletLimit(merchant.id, body);
    const saved = await fetchMerchantWalletLimit(merchant.id);
    for (const f of LIMIT_FIELDS) {
      if (
        body[f.key] === null
          ? saved[f.key] != null && Number(saved[f.key]) !== 0
          : Number(saved[f.key]) !== Number(body[f.key])
      ) {
        throw new Error(`${f.label}保存后回读不一致，请重新读取确认`);
      }
    }
    ElMessage.success("钱包限额已保存");
    limitVisible.value = false;
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存钱包限额失败",
    );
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
const catalogLoaded = ref(false);
const catalogError = ref("");
const channelsVisible = ref(false);
const channelOperating = ref<number | null>(null);
const walletSubmitting = ref(false);
const walletChannels = computed(() =>
  channels.value.filter(
    (channel) =>
      channel.channelType === "WALLET" && channel.channelSubType === "BALANCE",
  ),
);
const walletEnabled = computed(
  () =>
    cLoaded.value &&
    channelMerchant.value?.paymentWalletEnabled === true &&
    walletChannels.value.some((channel) => channel.status === 1),
);

function walletLimitAvailable(merchant: MerchantVO | null): boolean {
  return (
    merchant != null &&
    merchant.id === channelMerchant.value?.id &&
    walletEnabled.value &&
    !cLoading.value &&
    !walletSubmitting.value
  );
}

async function changeWalletEnabled(
  value: string | number | boolean,
): Promise<void> {
  const merchant = channelMerchant.value;
  if (
    !merchant ||
    walletSubmitting.value ||
    !cLoaded.value ||
    cLoading.value ||
    typeof value !== "boolean" ||
    value === walletEnabled.value ||
    !walletChannels.value.length
  )
    return;
  try {
    await ElMessageBox.confirm(
      `确认${value ? "开启" : "关闭"}当前商户的钱包支付？`,
      "钱包支付",
      { type: "warning" },
    );
  } catch {
    return;
  }
  if (
    channelMerchant.value?.id !== merchant.id ||
    !cLoaded.value ||
    cLoading.value ||
    walletSubmitting.value
  )
    return;
  const configuredWalletChannels = [...walletChannels.value];
  walletSubmitting.value = true;
  try {
    if (!value) {
      await updateMerchant(
        merchant.id,
        merchantSettings(merchant, { paymentWalletEnabled: false }),
      );
      for (const channel of configuredWalletChannels.filter(
        (channel) => channel.status === 1,
      ))
        await operateChannel(channel.id, "disable");
    } else {
      if (!configuredWalletChannels.some((channel) => channel.status === 1))
        await operateChannel(configuredWalletChannels[0]!.id, "enable");
      await updateMerchant(
        merchant.id,
        merchantSettings(merchant, { paymentWalletEnabled: true }),
      );
    }
    const [savedMerchant, savedChannels] = await Promise.all([
      fetchMerchantDetail(merchant.id),
      fetchChannelList({ merchantId: merchant.id }),
    ]);
    if (channelMerchant.value?.id === merchant.id) {
      channelMerchant.value = savedMerchant;
      channels.value = savedChannels;
    }
    if (merchantConfigMerchant.value?.id === merchant.id)
      merchantConfigMerchant.value = savedMerchant;
    const savedWalletChannels = savedChannels.filter(
      (channel) =>
        channel.channelType === "WALLET" &&
        channel.channelSubType === "BALANCE",
    );
    if (
      savedMerchant.paymentWalletEnabled !== value ||
      (value
        ? !savedWalletChannels.some((channel) => channel.status === 1)
        : savedWalletChannels.some((channel) => channel.status === 1))
    )
      throw new Error("钱包支付状态回读不一致，请刷新确认");
    ElMessage.success(`钱包支付已${value ? "开启" : "关闭"}`);
  } catch (error) {
    ElMessage.error(
      error instanceof Error
        ? error.message
        : "保存钱包支付状态失败，请刷新确认",
    );
    if (channelMerchant.value?.id === merchant.id) {
      cLoaded.value = false;
      try {
        const [savedMerchant, savedChannels] = await Promise.all([
          fetchMerchantDetail(merchant.id),
          fetchChannelList({ merchantId: merchant.id }),
        ]);
        if (channelMerchant.value?.id === merchant.id) {
          channelMerchant.value = savedMerchant;
          channels.value = savedChannels;
          cLoaded.value = true;
        }
      } catch {
        /* 保持未读取状态，禁止继续按旧状态操作。 */
      }
    }
  } finally {
    walletSubmitting.value = false;
    await loadMerchants();
  }
}
const BOOLEAN_OPTIONS = [
  { label: "关闭", value: false },
  { label: "开启", value: true },
];
const STATUS_OPTIONS = [
  { label: "关闭", value: 0 },
  { label: "开通", value: 1 },
];
const PAYMENT_METHODS = [
  {
    value: "WECHAT",
    label: "微信支付",
    channelType: "WECHAT",
    subTypes: ["NATIVE", "JSAPI", "APP"],
    description: "扫码、公众号与应用内收款",
  },
  {
    value: "MINI_PROGRAM",
    label: "小程序支付",
    channelType: "WECHAT",
    subTypes: ["MINI_PROGRAM"],
    description: "微信小程序内发起支付",
  },
  {
    value: "WALLET",
    label: "钱包支付",
    channelType: "WALLET",
    subTypes: ["BALANCE"],
    description: "使用当前商户的站内钱包余额",
  },
  {
    value: "ALIPAY",
    label: "支付宝支付",
    channelType: "ALIPAY",
    subTypes: ["FACE_TO_FACE", "APP", "SANDBOX"],
    description: "当面扫码与应用内收款",
  },
  {
    value: "WECHAT_WEB",
    label: "微信Web支付",
    channelType: "WECHAT",
    subTypes: ["H5"],
    description: "手机浏览器 H5 支付",
  },
  {
    value: "ALIPAY_WEB",
    label: "支付宝Web支付",
    channelType: "ALIPAY",
    subTypes: ["WEB", "WAP"],
    description: "电脑网站与手机网站收款",
  },
  {
    value: "QQ",
    label: "QQ钱包支付",
    channelType: "QQ",
    subTypes: ["NATIVE", "JSAPI", "APP", "H5"],
    description: "QQ 钱包统一下单收款（IJPay-QQ）",
  },
  {
    value: "UNIONPAY",
    label: "银联支付",
    channelType: "UNIONPAY",
    subTypes: ["NATIVE", "JSAPI", "APP", "WEB"],
    description: "银联网关统一收款（IJPay-UnionPay）",
  },
  {
    value: "JDPAY",
    label: "京东支付",
    channelType: "JDPAY",
    subTypes: ["WEB", "H5", "APP"],
    description: "京东支付收银台收款（IJPay-JDPay）",
  },
  {
    value: "PAYPAL",
    label: "PayPal支付",
    channelType: "PAYPAL",
    subTypes: ["WEB", "H5", "APP"],
    description: "PayPal Orders API 国际卡收款（IJPay-PayPal）",
  },
];
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

function channelMethod(
  channel: Pick<MerchantChannelVO, "channelType" | "channelSubType">,
): PaymentMethod | undefined {
  return (
    PAYMENT_METHODS.find(
      (method) =>
        method.channelType === channel.channelType &&
        method.subTypes.includes(channel.channelSubType ?? ""),
    ) ??
    (!channel.channelSubType
      ? PAYMENT_METHODS.find(
          (method) => method.channelType === channel.channelType,
        )
      : undefined)
  );
}

type MethodState = "active" | "disabled" | "unconfigured" | "loading" | "error";
const METHOD_STATE_LABEL: Record<MethodState, string> = {
  active: "已启用",
  disabled: "已配置，已关闭",
  unconfigured: "未配置",
  loading: "读取中",
  error: "读取失败，请刷新",
};
const METHOD_STATE_RANK: Record<MethodState, number> = {
  active: 0,
  disabled: 1,
  unconfigured: 2,
  loading: 3,
  error: 3,
};

function methodState(
  merchant: MerchantVO | null,
  method: PaymentMethod,
  configured: MerchantChannelVO[] | undefined,
): MethodState {
  if (!merchant || !configured) return "loading";
  const matches = configured.filter(
    (channel) => channelMethod(channel)?.value === method.value,
  );
  if (!matches.length) return "unconfigured";
  const enabled =
    matches.some((channel) => channel.status === 1) &&
    (method.value !== "WALLET" || merchant.paymentWalletEnabled === true);
  return enabled ? "active" : "disabled";
}

function merchantMethodItems(merchant: MerchantVO): ReTagsIconItem[] {
  return PAYMENT_METHODS.map((method) => {
    const state = merchantChannelErrors[merchant.id]
      ? "error"
      : methodState(merchant, method, merchantChannels[merchant.id]);
    return {
      name: method.value,
      label: method.label,
      title: `${method.label}：${METHOD_STATE_LABEL[state]}`,
      active: state === "active",
      disabled: state === "disabled" || state === "unconfigured",
      rank: METHOD_STATE_RANK[state],
    };
  }).sort((a, b) => a.rank - b.rank);
}

function methodLogoType(name: string): string {
  return (
    PAYMENT_METHODS.find((method) => method.value === name)?.channelType ?? ""
  );
}

/** 渠道卡片头部的状态标签：与下方分段控件的取值同源（status === 1 为已启用）。 */
const CHANNEL_STATUS_TAG: Record<MethodState, { label: string; type: TagType }> = {
  active: { label: "已开通", type: "success" },
  disabled: { label: "已关闭", type: "info" },
  unconfigured: { label: "未配置", type: "info" },
  loading: { label: "读取中", type: "info" },
  error: { label: "读取失败", type: "danger" },
};

function channelStatusTag(state: MethodState): { label: string; type: TagType } {
  return CHANNEL_STATUS_TAG[state];
}

const methodCards = computed(() =>
  PAYMENT_METHODS.map((method) => ({
    ...method,
    state: methodState(
      channelMerchant.value,
      method,
      cLoaded.value ? channels.value : undefined,
    ),
    channels: channels.value
      .filter((channel) => channelMethod(channel)?.value === method.value)
      .sort((a, b) => b.status - a.status),
    guides: catalog.value.filter(
      (guide) =>
        guide.channelType === method.channelType &&
        method.subTypes.includes(guide.channelSubType ?? ""),
    ),
  })).map((item) => ({
    ...item,
    support: methodSupport(item.guides),
  })).sort((a, b) => METHOD_STATE_RANK[a.state] - METHOD_STATE_RANK[b.state]),
);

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
    merchantChannels[merchant.id] = result;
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
    catalogError.value = "";
  } catch (error) {
    catalog.value = [];
    catalogError.value =
      error instanceof Error && error.message
        ? error.message
        : "支付方式目录请求失败";
  } finally {
    catalogLoaded.value = true;
  }
}

// ---------- 支付能力矩阵 ----------
const capabilityVisible = ref(false);
const capabilityOnlyUnimplemented = ref(false);
const CAPABILITY_FILTERS = [
  { label: "全部", value: false },
  { label: "仅未实现", value: true },
];
/** 能力矩阵行：直接摊平目录里的实现/验收标签，不二次推导。 */
const capabilityRows = computed(() =>
  catalog.value
    .filter(
      (guide) => !capabilityOnlyUnimplemented.value || guide.implemented !== true,
    )
    .map((guide) => ({
      key: `${guide.channelType}/${guide.channelSubType ?? "-"}`,
      channelType: guide.channelType,
      channelSubType: guide.channelSubType ?? "-",
      title: guide.title ?? "",
      implemented: guide.implemented === true,
      supportLabel:
        guide.supportLabel || (guide.implemented ? "已实现" : "暂未实现"),
      acceptanceLabel: guide.acceptanceLabel || "资金未实测",
    })),
);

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
  sandboxAppId: "",
  sandboxMerchantNo: "",
  sandboxPrivateKey: "",
  sandboxPublicKey: "",
  h5Type: "",
  appName: "",
  appUrl: "",
  charset: "",
  format: "",
  signType: "",
});
const editingMethod = ref<PaymentMethod>(PAYMENT_METHODS[0]!);
// 沙箱密钥覆盖标记：点「清除」后置位，保存时下发显式空串（后端按空串=清除）
const sandboxClearRequested = ref(false);
const sandboxSecretConfigured = ref(false);
// 仅保存本页各入口的展开状态，不影响渠道启停，也不清空收起的配置。
const advancedOpen = reactive<Record<string, boolean>>({});
const channelAdvancedOpen = computed({
  get: () => (advancedOpen[editingMethod.value.value] ? "advanced" : ""),
  set: (value: string | number) => {
    advancedOpen[editingMethod.value.value] = value === "advanced";
  },
});
const channelEnabled = computed(() => channelForm.status === 1);

/**
 * 编辑弹窗内的状态切换：只有「开通」需要二次确认（关闭由用户主动改回，保存即生效）。
 * 取消时保持原值，分段控件会由 `:model-value` 回弹到当前值。
 */
async function onChannelFormStatusChange(
  value: string | number | boolean,
): Promise<void> {
  const next = value === 1 ? 1 : 0;
  if (next === channelForm.status) return;
  if (next === 1) {
    try {
      await ElMessageBox.confirm(
        `确认开通「${channelForm.channelName || editingMethod.value.label}」？保存后该商户即可通过此渠道收款。`,
        "开通渠道",
        { type: "warning", confirmButtonText: "开通", cancelButtonText: "取消" },
      );
    } catch {
      return;
    }
  }
  channelForm.status = next;
}
type RequiredChannelField =
  | "appId"
  | "merchantNo"
  | "apiKey"
  | "privateKey"
  | "publicKey"
  | "certPath"
  | "merchantSerialNumber";

/** 各渠道必填凭据字段：与后端 MerchantChannelServiceImpl#validateRequiredConfig 同源，改一处必须同步另一处。 */
const REQUIRED_CHANNEL_FIELDS: Record<string, RequiredChannelField[]> = {
  WECHAT: ["appId", "merchantNo", "apiKey", "privateKey", "merchantSerialNumber"],
  // 小程序与 H5 复用微信渠道实现，必填项一致
  MINI_PROGRAM: ["appId", "merchantNo", "apiKey", "privateKey", "merchantSerialNumber"],
  WECHAT_WEB: ["appId", "merchantNo", "apiKey", "privateKey", "merchantSerialNumber"],
  ALIPAY: ["appId", "privateKey", "publicKey"],
  ALIPAY_WEB: ["appId", "privateKey", "publicKey"],
  EPAY: ["merchantNo", "apiKey"],
  QQ: ["appId", "merchantNo", "apiKey"],
  UNIONPAY: ["merchantNo", "apiKey"],
  JDPAY: ["appId", "merchantNo", "privateKey", "publicKey", "apiKey"],
  PAYPAL: ["appId", "apiKey"],
  WALLET: [],
};
const requiredChannelFields = computed<RequiredChannelField[]>(() =>
  channelForm.channelType === "WECHAT" &&
  ["MINI_PROGRAM", "WECHAT_WEB"].includes(editingMethod.value.value)
    ? REQUIRED_CHANNEL_FIELDS[editingMethod.value.value] ?? []
    : REQUIRED_CHANNEL_FIELDS[channelForm.channelType] ?? [],
);
function isSecretConfigured(
  field: "apiKey" | "privateKey" | "publicKey",
): boolean {
  if (!channelEditing.value) return false;
  if (field === "apiKey") return channelEditing.value.apiKeyConfigured === true;
  if (field === "privateKey")
    return channelEditing.value.privateKeyConfigured === true;
  return channelEditing.value.publicKeyConfigured === true;
}
function channelFieldRequired(field: RequiredChannelField): boolean {
  if (!requiredChannelFields.value.includes(field)) return false;
  return field === "apiKey" || field === "privateKey" || field === "publicKey"
    ? !isSecretConfigured(field)
    : true;
}
function credentialTip(field: RequiredChannelField): string {
  if (field === "merchantSerialNumber") {
    return "微信商户 API 证书序列号，可在商户平台证书管理页查看。";
  }
  if (field === "certPath") {
    return "退款或回调用证书的文件路径；不需要留空。";
  }
  if (isSecretConfigured(field as "apiKey" | "privateKey" | "publicKey")) {
    return "已配置的凭据不会回显；留空保持原凭据不变。";
  }
  if (channelEnabled.value) return "渠道启用时必填，请填写平台提供的凭据。";
  return "凭据不会回显；启用渠道前请填写平台提供的凭据。";
}

/** 单个渠道的凭据字段渲染规格：label/placeholder 按渠道定制，secret 走密码框，multiline 走私钥/公钥文本域。 */
type CredentialFieldSpec = {
  key: RequiredChannelField;
  label: string;
  placeholder: string;
  multiline?: boolean;
  secret?: boolean;
};

const CHANNEL_CREDENTIAL_SPECS: Record<string, CredentialFieldSpec[]> = {
  WECHAT: [
    { key: "appId", label: "应用 AppID", placeholder: "微信开放平台或公众号 AppID" },
    { key: "merchantNo", label: "渠道商户号", placeholder: "微信支付商户号" },
    { key: "apiKey", label: "APIv3 密钥", placeholder: "填写商户 APIv3 密钥", secret: true },
    { key: "privateKey", label: "商户私钥", placeholder: "填写商户 API 私钥（PEM）", multiline: true },
    { key: "certPath", label: "商户证书路径", placeholder: "可空；退款回调需要证书时填写" },
  ],
  ALIPAY: [
    { key: "appId", label: "支付宝应用 ID", placeholder: "开放平台应用 APPID" },
    { key: "privateKey", label: "应用私钥", placeholder: "填写应用私钥（PEM）", multiline: true },
    { key: "publicKey", label: "支付宝公钥", placeholder: "填写支付宝公钥", multiline: true },
  ],
  EPAY: [
    { key: "merchantNo", label: "易支付商户号", placeholder: "服务商分配的商户号" },
    { key: "apiKey", label: "易支付 API 密钥", placeholder: "填写易支付密钥", secret: true },
  ],
  QQ: [
    { key: "appId", label: "QQ 钱包 AppId", placeholder: "QQ 钱包应用 AppID" },
    { key: "merchantNo", label: "QQ 钱包商户号", placeholder: "QQ 钱包商户号" },
    { key: "apiKey", label: "QQ 钱包支付密钥", placeholder: "填写支付密钥", secret: true },
    { key: "certPath", label: "退款证书路径", placeholder: "可空；退款需要证书时填写" },
  ],
  UNIONPAY: [
    { key: "merchantNo", label: "银联商户号", placeholder: "银联分配的商户号" },
    { key: "apiKey", label: "银联商户 API 密钥", placeholder: "填写签名密钥", secret: true },
  ],
  JDPAY: [
    { key: "appId", label: "京东支付应用 ID", placeholder: "京东支付应用 AppID" },
    { key: "merchantNo", label: "京东支付商户号", placeholder: "京东支付商户号" },
    { key: "privateKey", label: "RSA 私钥", placeholder: "填写商户 RSA 私钥", multiline: true },
    { key: "publicKey", label: "RSA 公钥", placeholder: "填写平台 RSA 公钥", multiline: true },
    { key: "apiKey", label: "DES 密钥", placeholder: "填写报文加密 DES 密钥", secret: true },
  ],
  PAYPAL: [
    { key: "appId", label: "PayPal Client ID", placeholder: "PayPal 应用 Client ID" },
    { key: "apiKey", label: "PayPal Secret", placeholder: "PayPal 应用 Secret", secret: true },
  ],
};

/** 当前支付方式要渲染的凭据字段（微信的三种子类型共用一套）。 */
const credentialFieldSpecs = computed<CredentialFieldSpec[]>(() => {
  if (channelForm.channelType === "WECHAT") {
    return CHANNEL_CREDENTIAL_SPECS[editingMethod.value.value] ?? CHANNEL_CREDENTIAL_SPECS.WECHAT!;
  }
  return CHANNEL_CREDENTIAL_SPECS[channelForm.channelType] ?? [];
});

/** 提交前的必填校验：与后端 validateRequiredConfig 同源，命中即提示并中止，避免白跑一次接口。 */
function firstMissingChannelField(): string | null {
  for (const key of requiredChannelFields.value) {
    if (key === "merchantSerialNumber") {
      if (!channelForm.merchantSerialNumber.trim()) return "商户证书序列号";
      continue;
    }
    if (key === "apiKey" || key === "privateKey" || key === "publicKey") {
      if (isSecretConfigured(key)) continue;
    }
    if (key === "certPath") continue;
    if (!channelForm[key].trim()) {
      return credentialFieldSpecs.value.find((spec) => spec.key === key)?.label ?? key;
    }
  }
  return null;
}
const expandedFieldBaseline = ref<Record<string, string>>({});
function rememberExpandedFields(): void {
  expandedFieldBaseline.value = Object.fromEntries([
    ["merchantSerialNumber", channelForm.merchantSerialNumber],
    ...channelAdvancedFields.value.map((field) => [
      field.key,
      channelForm[field.key],
    ]),
  ]);
}

// JSON 修改后同步可见字段；未知键及嵌套对象仍保留在原始 JSON 内。
watch(
  () => channelForm.extConfig,
  (value) => {
    try {
      const parsed: unknown = JSON.parse(value || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return;
      const ext = parsed as Record<string, unknown>;
      const keys = [
        "merchantSerialNumber",
        ...channelAdvancedFields.value.map((field) => field.key),
      ] as const;
      for (const key of keys) {
        if (channelForm[key] !== (expandedFieldBaseline.value[key] ?? ""))
          continue;
        const current = String(ext[key] ?? "");
        channelForm[key] = current;
        expandedFieldBaseline.value[key] = current;
      }
    } catch {
      /* 输入中的不完整 JSON 由保存校验提示。 */
    }
  },
  { flush: "sync" },
);
type AdvancedFieldKey =
  | "refundNotifyUrl"
  | "sandboxAppId"
  | "sandboxMerchantNo"
  | "sandboxPrivateKey"
  | "sandboxPublicKey"
  | "h5Type"
  | "appName"
  | "appUrl"
  | "serverUrl"
  | "charset"
  | "format"
  | "signType";
interface AdvancedField {
  key: AdvancedFieldKey;
  label: string;
  placeholder: string;
  tip: string;
}
const WECHAT_ADVANCED_FIELDS: AdvancedField[] = [
  {
    key: "refundNotifyUrl",
    label: "退款通知地址",
    placeholder: "留空使用退款链路默认地址",
    tip: "优先使用此地址；留空时使用退款请求解析后的通知地址，再回退到渠道通知地址。",
  },
];
const H5_ADVANCED_FIELDS: AdvancedField[] = [  {
    key: "h5Type",
    label: "H5 场景类型",
    placeholder: "留空使用 Wap",
    tip: "填写微信 H5 支付的网站场景类型；留空时使用 Wap。",
  },
  {
    key: "appName",
    label: "网站名称",
    placeholder: "留空使用 payment-console",
    tip: "用于微信 H5 支付的网站名称；留空时使用 payment-console。",
  },
  {
    key: "appUrl",
    label: "网站地址",
    placeholder: "微信 H5 支付的网站地址",
    tip: "用于微信 H5 支付；支付请求中的有效回跳地址优先于此配置，留空时不补充网站地址。",
  },
];
const ALIPAY_ADVANCED_FIELDS: AdvancedField[] = [  {
    key: "refundNotifyUrl",
    label: "退款通知地址",
    placeholder: "留空使用退款链路默认地址",
    tip: "优先使用此地址；留空时使用退款请求解析后的通知地址，再回退到渠道通知地址。",
  },
  {
    key: "serverUrl",
    label: "支付宝网关",
    placeholder: "留空使用默认网关",
    tip: "留空使用生产或沙箱环境的默认网关，由沙箱模式决定。",
  },
  {
    key: "charset",
    label: "字符编码",
    placeholder: "留空使用 UTF-8",
    tip: "填写支付宝请求的字符编码；留空时使用 UTF-8。",
  },
  {
    key: "format",
    label: "数据格式",
    placeholder: "留空使用 json",
    tip: "填写支付宝请求的数据格式；留空时使用 json。",
  },
  {
    key: "signType",
    label: "签名类型",
    placeholder: "留空使用 RSA2",
    tip: "填写与支付宝应用密钥匹配的签名类型；留空时使用 RSA2。",
  },
];
/** 退款通知地址：微信/支付宝之外的渠道同样支持单独配置，留空走渠道默认。 */
const REFUND_NOTIFY_FIELDS: AdvancedField[] = [
  {
    key: "refundNotifyUrl",
    label: "退款通知地址",
    placeholder: "留空使用退款链路默认地址",
    tip: "优先使用此地址；留空时使用退款请求解析后的通知地址，再回退到渠道通知地址。",
  },
];
/** 银联网关地址：默认走银联公共网关，私有部署或沙箱可覆盖。 */
const UNIONPAY_ADVANCED_FIELDS: AdvancedField[] = [
  {
    key: "serverUrl",
    label: "银联网关地址",
    placeholder: "留空使用银联默认网关",
    tip: "留空使用银联默认网关；私有部署或沙箱环境时填写对应地址。",
  },
];

/** 支付宝沙箱卖家账号：只在沙箱位生效，与生产凭据分开存（私钥保存后不回显）。 */
const ALIPAY_SANDBOX_FIELDS: AdvancedField[] = [
  {
    key: "sandboxAppId",
    label: "沙箱 AppID",
    placeholder: "沙箱应用的 APPID（与生产应用不同）",
    tip: "沙箱卖家账号只在沙箱位开启时生效，不影响上面的生产凭据。",
  },
  {
    key: "sandboxMerchantNo",
    label: "沙箱卖家商户号",
    placeholder: "留空则沿用上面的商户号",
    tip: "沙箱 PID；留空时回落到渠道商户号。",
  },
  {
    key: "sandboxPrivateKey",
    label: "沙箱应用私钥",
    placeholder: "已配置可留空；填写则覆盖",
    tip: "沙箱应用 RSA2 私钥（PKCS8）。保存后不回显，留空保持不变。",
  },
  {
    key: "sandboxPublicKey",
    label: "沙箱支付宝公钥",
    placeholder: "沙箱控制台里的「支付宝公钥」",
    tip: "填支付宝公钥（不是应用公钥）；留空则沿用上面的公钥。",
  },
];

const channelAdvancedFields = computed(() => {  switch (editingMethod.value.value) {
    case "WECHAT":
    case "MINI_PROGRAM":
      return WECHAT_ADVANCED_FIELDS;
    case "WECHAT_WEB":
      return [...WECHAT_ADVANCED_FIELDS, ...H5_ADVANCED_FIELDS];
    case "ALIPAY":
    case "ALIPAY_WEB":
      // 沙箱位开启时追加「沙箱卖家账号」一组，与生产凭据分开保存
      return channelForm.sandboxMode
        ? [...ALIPAY_ADVANCED_FIELDS, ...ALIPAY_SANDBOX_FIELDS]
        : ALIPAY_ADVANCED_FIELDS;
    case "UNIONPAY":
      return [...REFUND_NOTIFY_FIELDS, ...UNIONPAY_ADVANCED_FIELDS];
    case "QQ":
    case "JDPAY":
    case "PAYPAL":
      // 四个新渠道都支持独立退款通知地址，其余参数由渠道默认值兜底
      return REFUND_NOTIFY_FIELDS;
    default:
      return [];
  }
});
// 支付宝网关（serverUrl）保持可见：沙箱/生产切换排查时无需猜当前生效值。
const visibleAdvancedFields = computed(() => channelAdvancedFields.value);
const channelGuides = computed(() =>
  catalog.value.filter(
    (guide) =>
      guide.channelType === editingMethod.value.channelType &&
      editingMethod.value.subTypes.includes(guide.channelSubType ?? ""),
  ),
);
const selectedGuide = computed(() =>
  channelGuides.value.find(
    (guide) => guide.channelSubType === channelForm.channelSubType,
  ),
);

/** 支付方式能力聚合：任一子类型已实现即视为该方式「已实现」；资金验收状态单独标注。 */
function methodSupport(guides: PaymentMethodGuideVO[]): {
  implemented: boolean;
  label: string;
} {
  const list = guides ?? [];
  if (!catalogLoaded.value) {
    // 目录没加载完/加载失败时不能下"暂未实现"结论，否则会把真实能力说成缺失
    return { implemented: false, label: "支持情况未知" };
  }
  const implemented = list.some((guide) => guide.implemented === true);
  return {
    implemented,
    label: implemented ? "已实现" : "暂未实现",
  };
}

/** 单个开通指南的能力标签：优先用后端返回的 supportLabel。 */
function guideSupport(guide: PaymentMethodGuideVO): {
  implemented: boolean;
  label: string;
} {
  const implemented = guide.implemented === true;
  return {
    implemented,
    label: guide.supportLabel || (implemented ? "已实现" : "暂未实现"),
  };
}

function methodGuideTip(method: { guides: PaymentMethodGuideVO[] }): string {
  return method.guides
    .map((guide: PaymentMethodGuideVO) => guide.summary)
    .filter(Boolean)
    .join("；");
}

function selectedGuideTip(guide: PaymentMethodGuideVO): string {
  return [
    guide.summary,
    ...(guide.tips ?? []),
    ...(guide.requiredMaterials ?? []),
  ]
    .filter(Boolean)
    .join("；");
}

function hasChannelGuide(channelSubType: string): boolean {
  return channelGuides.value.some(
    (guide: PaymentMethodGuideVO) => guide.channelSubType === channelSubType,
  );
}

function openChannelCreate(method: PaymentMethod): void {
  if (!channelMerchant.value || !cLoaded.value) return;
  channelEditing.value = null;
  editingMethod.value = method;
  sandboxClearRequested.value = false;
  sandboxSecretConfigured.value = false;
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
  sandboxAppId: "",
  sandboxMerchantNo: "",
  sandboxPrivateKey: "",
  sandboxPublicKey: "",
    h5Type: "",
    appName: "",
    appUrl: "",
    charset: "",
    format: "",
    signType: "",
  });
  rememberExpandedFields();
  channelVisible.value = true;
}

function openChannelEdit(row: MerchantChannelVO): void {
  const method = channelMethod(row);
  if (!method) return;
  editingMethod.value = method;
  channelEditing.value = row;
  sandboxClearRequested.value = false;
  sandboxSecretConfigured.value = false;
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
  sandboxAppId: "",
  sandboxMerchantNo: "",
  sandboxPrivateKey: "",
  sandboxPublicKey: "",
    h5Type: "",
    appName: "",
    appUrl: "",
    charset: "",
    format: "",
    signType: "",
  });
  try {
    const ext: unknown = JSON.parse(row.extConfig || "{}");
    if (!ext || typeof ext !== "object" || Array.isArray(ext))
      throw new Error();
    const values = ext as Record<string, unknown>;
    channelForm.merchantSerialNumber = String(
      values.merchantSerialNumber ?? "",
    );
    for (const field of channelAdvancedFields.value) {
      const raw = values[field.key];
      // 沙箱密钥保存后只回显「已配置」：输入框留空，留空提交表示保持不变。
      if (raw === "******") sandboxSecretConfigured.value = true;
      channelForm[field.key] = raw === "******" ? "" : String(raw ?? "");
    }
  } catch {
    /* 原始 JSON 保留在高级配置中，由提交校验给出提示。 */
  }
  rememberExpandedFields();
  channelVisible.value = true;
}

/** 标记清除沙箱卖家账号：保存时下发显式空串，非密钥字段直接删键。 */
function clearSandboxAccount(): void {
  sandboxClearRequested.value = true;
  channelForm.sandboxAppId = "";
  channelForm.sandboxMerchantNo = "";
  channelForm.sandboxPrivateKey = "";
  channelForm.sandboxPublicKey = "";
}

/** 撤销清除标记（不改动已保存数据）。 */
function undoClearSandbox(): void {
  sandboxClearRequested.value = false;
}

async function submitChannel(): Promise<void> {
  if (channelSubmitting.value) return;
  const merchant = channelMerchant.value;
  if (!merchant) return;
  let ext: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(channelForm.extConfig || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    ext = parsed as Record<string, unknown>;
  } catch {
    ElMessage.warning("扩展配置须为 JSON 对象");
    return;
  }
  const missingChannelField = firstMissingChannelField();
  if (missingChannelField) {
    ElMessage.warning(`请填写${missingChannelField}`);
    return;
  }
  if (
    channelForm.channelType === "WECHAT" &&
    channelForm.merchantSerialNumber !==
      (expandedFieldBaseline.value.merchantSerialNumber ?? "")
  ) {
    ext.merchantSerialNumber = channelForm.merchantSerialNumber.trim();
  }
  for (const field of channelAdvancedFields.value) {
    if (
      channelForm[field.key] === (expandedFieldBaseline.value[field.key] ?? "")
    )
      continue;
    const value = channelForm[field.key].trim();
    ext[field.key] = value;
  }
  if (sandboxClearRequested.value) {
    // 显式清除：非密钥字段直接删键，密钥字段下发空串（后端按「显式留空=清除」处理）
    delete ext.sandboxAppId;
    delete ext.sandboxMerchantNo;
    delete ext.sandboxPublicKey;
    ext.sandboxPrivateKey = "";
    ext.sandboxApiKey = "";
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
    const wasEditing = Boolean(channelEditing.value);
    if (channelEditing.value) {
      await updateChannel(channelEditing.value.id, body);
    } else {
      await createChannel(body);
    }
    channelVisible.value = false;
    await loadChannels();
    await loadMerchants();
    ElMessage.success(wasEditing ? "渠道已更新" : "渠道已创建");
    sandboxClearRequested.value = false;
    sandboxSecretConfigured.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存渠道失败");
  } finally {
    channelSubmitting.value = false;
  }
}

/** 凭据自检进行中的渠道 id（独立于启停锁，同一时刻只允许一个在途）。 */
const credentialCheckingId = ref<number | null>(null);
/** 最近一次自检结论（按渠道 id；切换商户后随列表刷新由再次检测覆盖）。 */
const credentialCheckResult = ref<Record<number, ChannelCredentialCheckVO>>({});

/** 渠道凭据自检：只读探测，结论回显在渠道卡下方。 */
async function onChannelCredentialCheck(row: MerchantChannelVO): Promise<void> {
  if (credentialCheckingId.value !== null) return;
  credentialCheckingId.value = row.id;
  try {
    const result = await checkChannelCredential(row.id);
    credentialCheckResult.value = {
      ...credentialCheckResult.value,
      [row.id]: result,
    };
    const ok =
      result.category === "OK" || result.category === "ORDER_NOT_FOUND";
    if (ok) {
      ElMessage.success(`凭据自检通过：${result.message}`);
    } else if (
      result.category === "UNSUPPORTED" ||
      result.category === "UNAVAILABLE"
    ) {
      // 上游系统异常 / 暂不支持都不是「凭据错了」，用警告色避免误导用户改密钥
      ElMessage.warning(result.message);
    } else {
      ElMessage.error(result.message);
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "凭据自检失败",
    );
  } finally {
    credentialCheckingId.value = null;
  }
}

/** 自检结论的标签类型：通过=success，未支持/上游异常=warning，其余=danger。 */
function credentialCheckTagType(
  category: string,
): "success" | "danger" | "info" | "warning" {
  if (category === "OK" || category === "ORDER_NOT_FOUND") return "success";
  if (category === "UNSUPPORTED") return "info";
  if (category === "UNAVAILABLE") return "warning";
  return "danger";
}

/** 余额查询进行中的渠道 id（同一时刻只允许一个在途）。 */
const balanceQueryingId = ref<number | null>(null);
/** 最近一次余额查询结果（按渠道 id）。 */
const balanceResult = ref<Record<number, ChannelBalanceVO>>({});

/** 渠道商户账户余额查询：只读，结论回显在渠道卡下方。 */
async function onChannelBalanceQuery(row: MerchantChannelVO): Promise<void> {
  if (balanceQueryingId.value !== null) return;
  balanceQueryingId.value = row.id;
  try {
    const result = await fetchChannelBalance(row.id);
    balanceResult.value = { ...balanceResult.value, [row.id]: result };
    if (!result.supported) {
      ElMessage.warning(result.message || "该渠道暂不支持查询余额");
    } else if (result.success) {
      ElMessage.success(`余额查询完成：${result.message}`);
    } else {
      ElMessage.error(result.message || "余额查询失败");
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "余额查询失败",
    );
  } finally {
    balanceQueryingId.value = null;
  }
}

/** 余额文本：null 显示「—」，不把缺失值渲染成 0。 */
function balanceText(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return "—";
  return num.toFixed(2);
}

/** 余额查询结论的标签类型。 */
function balanceTagType(
  result: ChannelBalanceVO,
): "success" | "danger" | "info" | "warning" {
  if (!result.supported) return "info";
  if (result.success) return "success";
  return "danger";
}

/** 具备商户账户余额查询能力的渠道类型（与后端 PaymentChannelBridge 口径一致）。 */
const BALANCE_CHANNEL_TYPES = new Set(["WECHAT", "ALIPAY"]);

/** 该渠道类型是否展示「查余额」入口（台账里的类型可能大小写不一）。 */
function canQueryBalance(channelType: string | null | undefined): boolean {
  return BALANCE_CHANNEL_TYPES.has((channelType ?? "").toUpperCase());
}

/**
 * 渠道开通/关闭：写操作先二次确认，关闭会立即中断该渠道收款，确认框写明影响。
 * 状态切换成功后才由后端回读更新，失败保留原态。
 */
async function onChannelOperate(
  row: MerchantChannelVO,
  action: "enable" | "disable",
): Promise<void> {
  if (channelOperating.value !== null) return;
  const label = action === "enable" ? "开通" : "关闭";
  const name = row.channelName ?? row.channelType;
  try {
    await ElMessageBox.confirm(
      action === "enable"
        ? `确认开通渠道「${name}」？开通后该商户可通过此渠道收款。`
        : `确认关闭渠道「${name}」？关闭后该商户立即停止通过此渠道收款，进行中的下单会失败。`,
      `${label}渠道`,
      {
        type: "warning",
        confirmButtonText: label,
        cancelButtonText: "取消",
      },
    );
  } catch {
    return; // 用户取消
  }
  channelOperating.value = row.id;
  try {
    await operateChannel(row.id, action);
    await loadChannels();
    ElMessage.success(`渠道已${label}`);
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : `${label}渠道失败`,
    );
  } finally {
    channelOperating.value = null;
  }
}

/** 删除渠道（后端级联校验） */
async function onChannelDelete(row: MerchantChannelVO): Promise<void> {
  if (channelOperating.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `确认删除渠道「${row.channelName ?? row.channelType}」？删除后该商户将无法使用此支付方式。`,
      "删除渠道",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (channelOperating.value !== null) return;
  channelOperating.value = row.id;
  try {
    await deleteChannel(row.id);
    await loadChannels();
    await loadMerchants();
    ElMessage.success("渠道已删除");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除渠道失败");
  } finally {
    channelOperating.value = null;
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
      <PayTableState :bootstrapped="merchantsReady" @retry="loadMerchants(1)">
      <ReTable
        ref="merchantTable"
        table-id="payment-merchants"
        :loader="loadMerchantPage"
        :loading="mLoading"
        v-model:page="mPage"
        v-model:page-size="mSize"
        :page-sizes="[10, 20, 50]"
        :columns="merchantColumns"
        row-key="id"
        class="pay-table"
        :toolbar="false"
        v-model:search-model="merchantSearch"
        :search="SEARCH_MERCHANT"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
        @search="loadMerchants(1)"
        @search-reset="onMerchantSearchReset"
      >
        <!-- 状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
        <template #search-nav>
          <ReSegmented
            :model-value="merchantStatusFilter"
            :options="MERCHANT_STATUS_OPTIONS"
            aria-label="商户状态快捷筛选"
            @change="onMerchantStatusChange"
          />
        </template>
        <template #toolbar>
          <div class="pay-toolbar-actions">
            <ReButton type="primary" icon="Plus" tip="新建商户" aria-label="新建商户" @click="openMerchantCreate"
              >新建商户</ReButton
            >
          </div>
        </template>
        <template #col-id="{ row }">{{ (row as unknown as MerchantVO).id }}</template>
        <template #col-merchantNo="{ row }"><span class="pay-no">{{ (row as unknown as MerchantVO).merchantNo ?? "-" }}</span></template>
        <template #col-merchantName="{ row }">
          <div class="pay-merchant-name">
            <span>{{ (row as unknown as MerchantVO).merchantName }}</span>
            <ReTags
              class="pay-merchant-methods"
              layout="stack"
              shape="rounded"
              aria-label="商户支付方式"
              expand-direction="auto"
              :items="merchantMethodItems(row as unknown as MerchantVO)"
            >
              <template #icon="{ item }">
                <PaymentMethodLogo
                  :type="methodLogoType(item.name)"
                  :label="item.label"
                />
              </template>
            </ReTags>
          </div>
        </template>
        <template #col-contactName="{ row }">{{ (row as unknown as MerchantVO).contactName ?? "-" }}</template>
        <template #col-contactPhone="{ row }">{{ (row as unknown as MerchantVO).contactPhone ?? "-" }}</template>
        <template #col-channelCount="{ row }">{{ (row as unknown as MerchantVO).channelCount ?? 0 }}</template>
        <template #col-wallet="{ row }">
          <ReTag :type="(row as unknown as MerchantVO).paymentWalletEnabled ? 'success' : 'info'" size="small">
            {{ (row as unknown as MerchantVO).paymentWalletEnabled ? "开启" : "关闭" }}
          </ReTag>
        </template>
        <template #col-status="{ row }">
          <ReTag :type="merchantStatusTag((row as unknown as MerchantVO).status)" size="small">
            {{ statusText((row as unknown as MerchantVO).statusDesc, (row as unknown as MerchantVO).status, MERCHANT_STATUSES) }}
          </ReTag>
        </template>
        <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as MerchantVO).createdAt) }}</template>
        <template #col-actions="{ row }">
          <ReButton layout="square" icon="Edit" aria-label="编辑商户" tip="编辑商户" @click="openMerchantEdit(row as unknown as MerchantVO)" />
          <ReButton layout="square" icon="Setting" aria-label="商户设置" tip="商户设置" @click="openMerchantConfig(row as unknown as MerchantVO)" />
          <ReButton layout="square" icon="CreditCard" aria-label="支付方式" tip="支付方式" @click="openChannels(row as unknown as MerchantVO)" />
          <ReButton
            v-if="(row as unknown as MerchantVO).status !== 1"
            layout="square"
            icon="CircleCheck"
            type="success"
            aria-label="激活商户"
            tip="激活商户"
            :loading="merchantBusyId === (row as unknown as MerchantVO).id"
            :disabled="merchantBusyId !== null"
            @click="onMerchantOperate(row as unknown as MerchantVO, 'activate')"
          />
          <ReButton
            v-if="(row as unknown as MerchantVO).status === 1"
            layout="square"
            icon="SwitchButton"
            type="warning"
            aria-label="停用商户"
            tip="停用商户"
            :loading="merchantBusyId === (row as unknown as MerchantVO).id"
            :disabled="merchantBusyId !== null"
            @click="onMerchantOperate(row as unknown as MerchantVO, 'deactivate')"
          />
          <ReButton
            layout="square"
            icon="Delete"
            type="danger"
            aria-label="删除商户"
            tip="删除商户"
            :loading="merchantBusyId === (row as unknown as MerchantVO).id"
            :disabled="merchantBusyId !== null"
            @click="onMerchantDelete(row as unknown as MerchantVO)"
          />
        </template>
        <template #empty>
          <div class="pay-empty">暂无商户</div>
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 支付方式始终归属于当前商户，不提供可修改的商户 ID。 -->
    <ReDrawer
      v-model="channelsVisible"
      :title="`支付方式：${channelMerchant?.merchantName ?? ''}`"
      size="900px"
      destroy-on-close
      close-only
      footer-hidden
    >
      <div class="pay-methods" :aria-busy="cLoading">
        <div class="pay-methods-context">
          <div>
            <strong>{{ channelMerchant?.merchantName }}</strong>
            <p v-if="catalogError" role="alert" class="pay-form-tip">
              支付方式能力目录未加载：{{ catalogError }}，下方能力标签暂不可信。
            </p>
          </div>
          <div class="pay-methods-actions">
            <ReButton
              layout="square"
              icon="Grid"
              aria-label="支付能力矩阵"
              tip="查看各渠道子类型的实现与资金验收状态"
              @click="capabilityVisible = true"
            />
            <ReButton
              layout="square"
              icon="Refresh"
              aria-label="刷新支付方式"
              tip="刷新支付方式（选择支付方式配置收款参数，再启用渠道）"
              :loading="cLoading"
              @click="loadChannels"
            />
          </div>
        </div>
        <p v-if="!cLoading && !cLoaded" role="alert" class="pay-form-tip">
          支付方式读取失败，请刷新后重试。
        </p>
        <div class="pay-method-grid">
          <ReRibbon
            v-for="method in methodCards"
            :key="method.value"
            class="pay-method-card-shell"
            text="已激活"
            type="primary"
            size="small"
            position="top-right"
            :hidden="method.state !== 'active'"
          >
            <section
              class="pay-method-card"
              :class="{ 'is-disabled': method.state === 'disabled' }"
              :data-method="method.value"
              :data-state="method.state"
            >
              <div class="pay-method-card__head">
                <PaymentMethodLogo
                  :type="method.channelType"
                  :label="method.label"
                />
                <div class="pay-method-card__heading">
                  <strong>{{ method.label }}</strong
                  ><span class="pay-form-tip">{{ method.description }}</span>
                  <span class="pay-method-card__caps">
                    <ReTag
                      size="small"
                      :type="channelStatusTag(method.state).type"
                      >{{ channelStatusTag(method.state).label }}</ReTag
                    >
                    <ReTag
                      size="small"
                      :type="method.support.implemented ? 'success' : 'info'"
                      >{{ method.support.label }}</ReTag
                    >
                    <ReTag size="small" type="warning">资金未实测</ReTag>
                  </span>
                </div>
                <el-tooltip
                  v-if="method.guides.length"
                  :content="methodGuideTip(method)"
                  :trigger="['hover', 'focus', 'click']"
                  ><el-icon
                    class="pay-input-tip"
                    tabindex="0"
                    :aria-label="`${method.label}配置提示`"
                    ><InfoFilled /></el-icon
                ></el-tooltip>
              </div>
              <template v-if="method.value === 'WALLET'">
                <template v-if="cLoaded">
                  <div class="pay-method-channel__actions">
                    <ReSegmented
                      :model-value="walletEnabled"
                      :options="BOOLEAN_OPTIONS"
                      :disabled="
                        walletSubmitting || cLoading || !method.channels.length
                      "
                      aria-label="钱包支付状态"
                      @change="changeWalletEnabled"
                    />
                    <ReButton
                      layout="square"
                      icon="Wallet"
                      aria-label="钱包限额"
                      :tip="
                        walletEnabled ? '钱包限额' : '钱包关闭时不可设置限额'
                      "
                      :disabled="!walletLimitAvailable(channelMerchant)"
                      @click="
                        channelMerchant && openWalletLimit(channelMerchant)
                      "
                    />
                    <template
                      v-if="method.channels.length === 1 && method.channels[0]"
                    >
                      <ReButton
                        layout="square"
                        icon="Edit"
                        aria-label="编辑钱包配置"
                        tip="编辑钱包配置"
                        :disabled="walletSubmitting || cLoading"
                        @click="openChannelEdit(method.channels[0])"
                      />
                      <ReButton
                        layout="square"
                        icon="Delete"
                        type="danger"
                        aria-label="删除钱包配置"
                        tip="删除钱包配置"
                        :loading="channelOperating === method.channels[0].id"
                        :disabled="walletSubmitting || cLoading || channelOperating !== null"
                        @click="onChannelDelete(method.channels[0])"
                      />
                    </template>
                  </div>
                  <template v-if="method.channels.length > 1">
                    <div
                      v-for="channel in method.channels"
                      :key="channel.id"
                      class="pay-method-channel__actions"
                      :data-channel-id="channel.id"
                    >
                      <span class="pay-form-tip"
                        >{{ channel.channelName || "钱包配置" }} ·
                        {{ channel.status === 1 ? "已启用" : "已禁用" }}</span
                      >
                      <ReButton
                        layout="square"
                        icon="Edit"
                        :aria-label="`编辑钱包配置：${channel.channelName || channel.id}`"
                        tip="编辑钱包配置"
                        :disabled="walletSubmitting || cLoading"
                        @click="openChannelEdit(channel)"
                      />
                      <ReButton
                        layout="square"
                        icon="Delete"
                        type="danger"
                        :aria-label="`删除钱包配置：${channel.channelName || channel.id}`"
                        tip="删除钱包配置"
                        :loading="channelOperating === channel.id"
                        :disabled="walletSubmitting || cLoading || channelOperating !== null"
                        @click="onChannelDelete(channel)"
                      />
                    </div>
                  </template>
                  <ReButton
                    v-if="!method.channels.length"
                    icon="Plus"
                    :disabled="walletSubmitting || cLoading"
                    @click="openChannelCreate(method)"
                    >配置钱包</ReButton
                  >
                </template>
                <p v-else class="pay-form-tip">
                  {{ cLoading ? "读取配置中…" : "配置未读取" }}
                </p>
              </template>
              <template v-else-if="cLoaded">
                <div
                  v-for="(channel, index) in method.channels"
                  :key="channel.id"
                  class="pay-method-channel"
                  :data-channel-id="channel.id"
                >
                  <div class="pay-method-channel__name">
                    <strong>{{ channel.channelName || method.label }}</strong
                    ><ReTag
                      v-if="channel.sandboxMode === 1"
                      type="warning"
                      size="small"
                      >沙箱</ReTag
                    >
                  </div>
                  <span class="pay-form-tip"
                    >{{ channel.channelSubType || "默认场景" }} ·
                    {{ channel.status === 1 ? "已启用" : "已禁用" }}</span
                  >
                  <p
                    v-if="credentialCheckResult[channel.id]"
                    class="pay-form-tip pay-credential-check"
                  >
                    <ReTag
                      :type="
                        credentialCheckTagType(
                          credentialCheckResult[channel.id]!.category,
                        )
                      "
                      size="small"
                      >{{
                        credentialCheckResult[channel.id]!.category ===
                        "ORDER_NOT_FOUND"
                          ? "凭据通过"
                          : credentialCheckResult[channel.id]!.category
                      }}</ReTag
                    >
                    {{ credentialCheckResult[channel.id]!.message }}
                  </p>
                  <p
                    v-if="balanceResult[channel.id]"
                    class="pay-form-tip pay-credential-check"
                  >
                    <ReTag
                      :type="balanceTagType(balanceResult[channel.id]!)"
                      size="small"
                      >{{
                        !balanceResult[channel.id]!.supported
                          ? "不支持余额"
                          : balanceResult[channel.id]!.success
                            ? "余额"
                            : "查询失败"
                      }}</ReTag
                    >
                    <template v-if="balanceResult[channel.id]!.success">
                      <span
                        >可用
                        {{ balanceText(balanceResult[channel.id]!.available) }}</span
                      >
                      <span
                        >冻结
                        {{ balanceText(balanceResult[channel.id]!.frozen) }}</span
                      >
                      <span
                        >合计
                        {{ balanceText(balanceResult[channel.id]!.total) }}</span
                      >
                      <span v-if="balanceResult[channel.id]!.currency">{{
                        balanceResult[channel.id]!.currency
                      }}</span>
                    </template>
                    <span v-else>{{ balanceResult[channel.id]!.message }}</span>
                  </p>
                  <div class="pay-method-channel__actions">
                    <ReSegmented
                      :model-value="channel.status"
                      :options="STATUS_OPTIONS"
                      :aria-label="`${channel.channelName || method.label}状态`"
                      :disabled="channelOperating !== null || cLoading"
                      @change="
                        (value: string | number | boolean) =>
                          onChannelOperate(
                            channel,
                            value === 1 ? 'enable' : 'disable',
                          )
                      "
                    />
                    <ReButton
                      v-if="method.channelType === 'WECHAT'"
                      layout="square"
                      type="primary"
                      icon="CircleCheck"
                      :aria-label="`检测${channel.channelName || method.label}凭据`"
                      tip="检测凭据"
                      :loading="credentialCheckingId === channel.id"
                      :disabled="
                        credentialCheckingId !== null || channelOperating !== null
                      "
                      @click="onChannelCredentialCheck(channel)"
                    />
                    <ReButton
                      v-if="canQueryBalance(channel.channelType)"
                      layout="square"
                      icon="Money"
                      :aria-label="`查询${channel.channelName || method.label}商户余额`"
                      tip="查余额"
                      :loading="balanceQueryingId === channel.id"
                      :disabled="
                        balanceQueryingId !== null || channelOperating !== null
                      "
                      @click="onChannelBalanceQuery(channel)"
                    />
                    <ReButton
                      layout="square"
                      icon="Edit"
                      :aria-label="`编辑${channel.channelName || method.label}`"
                      :tip="`编辑${channel.channelName || method.label}`"
                      @click="openChannelEdit(channel)"
                    />
                    <ReButton
                      layout="square"
                      icon="Delete"
                      type="danger"
                      :aria-label="`删除${channel.channelName || method.label}`"
                      :tip="`删除${channel.channelName || method.label}`"
                      :loading="channelOperating === channel.id"
                      :disabled="channelOperating !== null || cLoading"
                      @click="onChannelDelete(channel)"
                    />
                    <ReButton
                      v-if="
                        method.value !== 'WALLET' &&
                        index === method.channels.length - 1
                      "
                      layout="square"
                      type="primary"
                      icon="Plus"
                      :aria-label="`添加配置${method.label}`"
                      :tip="`添加配置${method.label}`"
                      :disabled="!cLoaded || cLoading"
                      @click="openChannelCreate(method)"
                    />
                  </div>
                </div>
                <div
                  v-if="!method.channels.length"
                  class="pay-method-unconfigured"
                >
                  <span class="pay-form-tip">未配置</span>
                  <div class="pay-method-channel__actions">
                    <ReSegmented
                      :model-value="0"
                      :options="STATUS_OPTIONS"
                      disabled
                      :aria-label="`${method.label}状态，请先配置`"
                    />
                    <ReButton
                      v-if="method.value !== 'WALLET'"
                      layout="square"
                      type="primary"
                      icon="Plus"
                      :aria-label="`配置${method.label}`"
                      :tip="`配置${method.label}`"
                      :disabled="!cLoaded || cLoading"
                      @click="openChannelCreate(method)"
                    />
                  </div>
                </div>
              </template>
              <p v-else class="pay-form-tip">
                {{ cLoading ? "读取配置中…" : "配置未读取" }}
              </p>
            </section>
          </ReRibbon>
        </div>
      </div>
    </ReDrawer>

    <!-- 商户新建/编辑 -->
    <ReDialog
      v-model="merchantVisible"
      :title="
        merchantEditing
          ? `编辑商户：${merchantEditing.merchantName}`
          : '新建商户'
      "
      width="640px"
      destroy-on-close
    >
      <el-form label-width="110px" class="pay-merchant-form" @submit.prevent>
        <ReFormItem label="商户名称" required>
          <el-input
            v-model="merchantForm.merchantName"
            placeholder="商户名称"
          />
        </ReFormItem>
        <ReFormItem label="联系人">
          <el-input v-model="merchantForm.contactName" placeholder="联系人" />
        </ReFormItem>
        <ReFormItem label="联系电话">
          <el-input
            v-model="merchantForm.contactPhone"
            placeholder="联系电话"
          />
        </ReFormItem>
        <ReFormItem label="联系邮箱">
          <el-input
            v-model="merchantForm.contactEmail"
            placeholder="联系邮箱"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="merchantForm.remark" placeholder="备注" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton
          layout="square"
          icon="Close"
          aria-label="取消商户编辑"
          tip="取消"
          @click="merchantVisible = false"
        />
        <ReButton
          layout="square"
          type="primary"
          icon="DocumentChecked"
          aria-label="保存商户"
          tip="保存"
          :loading="merchantSubmitting"
          @click="submitMerchant"
        />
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
              <el-input
                v-model="merchantConfigForm.defaultNotifyUrl"
                placeholder="通知地址"
              >
                <template #suffix
                  ><el-tooltip
                    content="支持完整 HTTPS 地址或 /hooks/pay 等相对路径；相对路径拼接全局回调基址。优先级：订单请求 → 渠道 → 商户默认 → 后端固定通知路径，未使用全局路径模板。"
                    :trigger="['hover', 'focus', 'click']"
                    ><el-icon
                      class="pay-input-tip"
                      tabindex="0"
                      aria-label="默认通知地址说明"
                      ><InfoFilled /></el-icon></el-tooltip
                ></template>
              </el-input>
            </ReFormItem>
            <ReFormItem label="默认回跳地址">
              <el-input
                v-model="merchantConfigForm.defaultReturnUrl"
                placeholder="回跳地址"
              >
                <template #suffix
                  ><el-tooltip
                    content="填写完整 HTTPS 地址，例如 https://shop.example.com/result。订单依次使用请求、渠道、商户默认地址；此处按原值传递，不自动拼接全局基址。"
                    :trigger="['hover', 'focus', 'click']"
                    ><el-icon
                      class="pay-input-tip"
                      tabindex="0"
                      aria-label="默认回跳地址说明"
                      ><InfoFilled /></el-icon></el-tooltip
                ></template>
              </el-input>
            </ReFormItem>
          </el-form>
          <div class="pay-config-actions">
            <ReButton
              layout="square"
              type="primary"
              icon="DocumentChecked"
              aria-label="保存商户配置"
              tip="保存商户配置"
              :loading="merchantConfigSubmitting"
              @click="submitMerchantConfig"
            />
          </div>
        </section>

        <section class="pay-config-section">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">订单支付策略</span>
          </div>
          <el-form label-width="150px">
            <ReFormItem label="订单可重复支付">
              <ReSegmented
                v-model="payCfgForm.orderReusable"
                :options="BOOLEAN_OPTIONS"
                :disabled="!payCfgLoaded"
                aria-label="订单可重复支付"
              />
            </ReFormItem>
            <ReFormItem label="订单超时时间（分钟）">
              <el-input-number
                v-model="payCfgForm.orderTimeoutMinutes"
                placeholder="分钟"
                :min="1"
                :max="1440"
                :disabled="!payCfgLoaded"
              />
            </ReFormItem>
            <ReFormItem label="待支付订单上限">
              <el-input-number
                v-model="payCfgForm.pendingOrderLimit"
                placeholder="笔"
                :min="0"
                :max="9999"
                :disabled="!payCfgLoaded"
              />
            </ReFormItem>
            <ReFormItem label="超时订单自动取消">
              <ReSegmented
                v-model="payCfgForm.autoCancelTimeoutOrder"
                :options="BOOLEAN_OPTIONS"
                :disabled="!payCfgLoaded"
                aria-label="超时订单自动取消"
              />
            </ReFormItem>
          </el-form>
          <p
            v-if="!payCfgLoading && !payCfgLoaded"
            class="pay-config-hint"
            role="alert"
          >
            订单策略读取失败，请关闭抽屉后重新打开；读取成功前不能保存。
          </p>
          <div class="pay-config-actions">
            <ReButton
              layout="square"
              type="primary"
              icon="DocumentChecked"
              aria-label="保存订单支付策略"
              tip="保存订单策略"
              :loading="payCfgSubmitting || payCfgLoading"
              :disabled="!payCfgLoaded"
              @click="submitPayConfig"
            />
          </div>
        </section>

        <section class="pay-config-section pay-config-section--channels">
          <div class="pay-toolbar">
            <span class="pay-toolbar-title">支付方式</span>
            <el-tooltip
              placement="top"
              content="为该商户配置支付渠道；钱包开关与限额在钱包支付内维护。通知地址依次使用订单请求、渠道、商户默认值，最后由全局基址与后端固定路径生成。"
            >
              <ReButton
                layout="square"
                type="primary"
                icon="CreditCard"
                aria-label="管理支付方式"
                tip="管理支付方式（钱包开关与限额在钱包支付内维护）"
                @click="openMerchantChannels"
              />
            </el-tooltip>
          </div>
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
      <el-form
        label-width="130px"
        class="pay-merchant-form"
        :disabled="
          limitLoading ||
          !limitLoaded ||
          limitSubmitting ||
          !walletLimitAvailable(limitMerchant)
        "
        :aria-busy="limitLoading"
        @submit.prevent="submitWalletLimit"
      >
        <ReFormItem v-for="f in LIMIT_FIELDS" :key="f.key" :label="f.label">
          <el-input
            v-model="limitForm[f.key]"
            inputmode="decimal"
            placeholder="留空或 0 表示不限额"
          >
            <template #suffix
              ><el-tooltip
                content="金额单位为元。留空或 0 会清除已有额度，按不限额保存；有效限额须大于 0。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  :aria-label="`${f.label}说明`"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton
          layout="square"
          icon="Close"
          aria-label="取消钱包限额编辑"
          tip="取消"
          @click="limitVisible = false"
        />
        <ReButton
          v-if="!limitLoading && !limitLoaded"
          icon="Refresh"
          :disabled="!walletLimitAvailable(limitMerchant)"
          @click="limitMerchant && openWalletLimit(limitMerchant)"
          >重新读取</ReButton
        >
        <ReButton
          layout="square"
          type="primary"
          icon="DocumentChecked"
          aria-label="保存钱包限额"
          tip="保存"
          :loading="limitSubmitting"
          :disabled="
            limitLoading || !limitLoaded || !walletLimitAvailable(limitMerchant)
          "
          @click="submitWalletLimit"
        />
      </template>
    </ReDialog>

    <!-- 渠道新建/编辑 -->
    <ReDialog
      v-model="channelVisible"
      :title="`${channelEditing ? '编辑' : '配置'}${editingMethod.label}`"
      width="680px"
      destroy-on-close
    >
      <div class="pay-channel-context">
        <PaymentMethodLogo
          :type="channelForm.channelType"
          :label="editingMethod.label"
        /><span>{{ channelMerchant?.merchantName }}</span>
      </div>
      <el-form label-width="140px" class="pay-channel-form" @submit.prevent>
        <ReFormItem v-if="channelGuides.length" label="支付场景">
          <div class="pay-select-tip">
            <el-select
              v-model="channelForm.channelSubType"
              placeholder="选择支付场景"
              :disabled="!!channelEditing"
            >
              <ReOption
                v-if="
                  channelForm.channelSubType &&
                  !hasChannelGuide(channelForm.channelSubType)
                "
                :label="channelForm.channelSubType"
                :value="channelForm.channelSubType"
              />
              <ReOption
                v-for="guide in channelGuides"
                :key="guide.channelSubType ?? ''"
                :label="guide.title ?? guide.channelSubType ?? '默认场景'"
                :value="guide.channelSubType ?? ''"
              >
                <span class="pay-guide-option">
                  <span class="pay-guide-option__text">{{
                    guide.title ?? guide.channelSubType ?? "默认场景"
                  }}</span>
                  <ReTag
                    size="small"
                    :type="guideSupport(guide).implemented ? 'success' : 'info'"
                    >{{ guideSupport(guide).label }}</ReTag
                  >
                </span>
              </ReOption>
            </el-select>
            <el-tooltip
              v-if="selectedGuide"
              :content="selectedGuideTip(selectedGuide)"
              :trigger="['hover', 'focus', 'click']"
              ><el-icon
                class="pay-input-tip"
                tabindex="0"
                aria-label="支付场景配置提示"
                @click.stop
                ><InfoFilled /></el-icon
            ></el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem label="渠道名称">
          <el-input v-model="channelForm.channelName" placeholder="渠道名称">
            <template #suffix
              ><el-tooltip
                content="用于区分当前商户下同一支付方式的不同配置。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="渠道名称说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem
          v-for="spec in credentialFieldSpecs"
          :key="spec.key"
          :label="spec.label"
          :required="channelFieldRequired(spec.key)"
        >
          <div :class="spec.multiline ? 'pay-textarea-tip' : undefined">
            <el-input
              v-model="channelForm[spec.key]"
              :type="spec.multiline ? 'textarea' : 'text'"
              :rows="spec.multiline ? 3 : undefined"
              :placeholder="spec.placeholder"
              :show-password="spec.secret && !spec.multiline"
              autocomplete="new-password"
            >
              <template v-if="!spec.multiline" #suffix>
                <el-tooltip
                  :content="credentialTip(spec.key)"
                  :trigger="['hover', 'focus', 'click']"
                  ><el-icon
                    class="pay-input-tip"
                    tabindex="0"
                    :aria-label="`${spec.label}说明`"
                    ><InfoFilled /></el-icon
                ></el-tooltip>
              </template>
            </el-input>
            <el-tooltip
              v-if="spec.multiline"
              :content="credentialTip(spec.key)"
              :trigger="['hover', 'focus', 'click']"
              ><el-icon
                class="pay-input-tip"
                tabindex="0"
                :aria-label="`${spec.label}说明`"
                ><InfoFilled /></el-icon
            ></el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem
          v-if="channelForm.channelType === 'WECHAT'"
          label="商户证书序列号"
          :required="channelFieldRequired('merchantSerialNumber')"
        >
          <el-input
            v-model="channelForm.merchantSerialNumber"
            placeholder="微信商户 API 证书序列号"
          />
        </ReFormItem>
        <ReFormItem
          v-if="channelForm.channelType === 'ALIPAY'"
          label="支付宝网关"
        >
          <el-input
            v-model="channelForm.serverUrl"
            placeholder="支付宝网关地址"
          >
            <template #suffix
              ><el-tooltip
                content="留空使用生产或沙箱环境的默认网关，由沙箱模式决定。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="支付宝网关说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem
          v-if="channelForm.channelType === 'ALIPAY'"
          label="沙箱模式"
        >
          <ReSegmented
            v-model="channelForm.sandboxMode"
            :options="BOOLEAN_OPTIONS"
            aria-label="沙箱模式"
          />
        </ReFormItem>
        <ReFormItem
          v-if="channelForm.channelType !== 'WALLET'"
          label="回调地址"
        >
          <el-input v-model="channelForm.notifyUrl" placeholder="回调地址">
            <template #suffix
              ><el-tooltip
                content="填写完整 HTTPS 地址，例如 https://pay.example.com/hooks/pay；渠道地址按原值使用，不自动拼接相对路径。优先级：订单请求 → 渠道 → 商户默认 → 全局基址与后端固定通知路径。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="渠道回调地址说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem
          v-if="channelForm.channelType !== 'WALLET'"
          label="回跳地址"
        >
          <el-input v-model="channelForm.returnUrl" placeholder="回跳地址">
            <template #suffix
              ><el-tooltip
                content="填写完整浏览器地址，例如 https://shop.example.com/result；按原值使用。优先级：订单请求 → 渠道 → 商户默认，未读取全局回跳值。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="渠道回跳地址说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="状态">
          <ReSegmented
            :model-value="channelForm.status"
            :options="STATUS_OPTIONS"
            aria-label="渠道状态"
            @change="onChannelFormStatusChange"
          />
          <p
            v-if="!channelEditing || channelForm.status !== 0"
            class="pay-form-tip"
          >
            {{
              channelForm.status === 1
                ? "开通后保存即对用户生效，可随时在此关闭。"
                : "关闭状态下可保存凭据，之后再到渠道卡片开通。"
            }}
          </p>
        </ReFormItem>
        <el-collapse v-model="channelAdvancedOpen" accordion>
          <el-collapse-item title="高级配置" name="advanced">
            <p
              v-if="
                channelForm.sandboxMode &&
                ['ALIPAY', 'ALIPAY_WEB'].includes(channelForm.channelSubType)
              "
              class="pay-form-tip pay-sandbox-tip"
            >
              沙箱卖家账号只填沙箱应用的 AppID / 私钥 / 支付宝公钥，保存后与生产凭据分开存放、私钥不回显；
              沙箱「买家账号」由支付宝沙箱控制台提供（登录与付款用），不在本页配置。
            </p>
            <div
              v-if="
                channelForm.sandboxMode &&
                ['ALIPAY', 'ALIPAY_WEB'].includes(channelForm.channelSubType)
              "
              class="pay-sandbox-actions"
            >
              <span class="pay-form-tip pay-sandbox-actions__hint">
                清除会删掉已保存的沙箱 AppID / 商户号 / 公钥 / 私钥，保存后渠道回到使用生产凭据。
              </span>
              <ReButton
                v-if="!sandboxClearRequested"
                layout="square"
                icon="Delete"
                type="danger"
                aria-label="清除沙箱卖家账号"
                tip="清除已保存的沙箱卖家账号（保存后生效）"
                :disabled="!sandboxSecretConfigured"
                @click="clearSandboxAccount"
              />
              <ReButton
                v-else
                layout="square"
                icon="RefreshLeft"
                aria-label="撤销清除沙箱账号"
                tip="撤销清除，保留已保存的沙箱账号"
                @click="undoClearSandbox"
              />
            </div>
            <ReFormItem
              v-for="field in visibleAdvancedFields"
              :key="field.key"
              :label="field.label"
            >
              <el-input
                v-model="channelForm[field.key]"
                :placeholder="field.placeholder"
                :disabled="
                  sandboxClearRequested && field.key.startsWith('sandbox')
                "
              >
                <template #suffix
                  ><el-tooltip
                    :content="field.tip"
                    :trigger="['hover', 'focus', 'click']"
                    ><el-icon
                      class="pay-input-tip"
                      tabindex="0"
                      :aria-label="`${field.label}说明`"
                      ><InfoFilled /></el-icon></el-tooltip
                ></template>
              </el-input>
            </ReFormItem>
            <ReFormItem label="扩展配置 JSON">
              <div class="pay-textarea-tip">
                <el-input
                  v-model="channelForm.extConfig"
                  type="textarea"
                  :rows="3"
                  placeholder="JSON 对象"
                />
                <el-tooltip
                  content="补充配置须为 JSON 对象；修改 JSON 会同步未手动修改的专用字段，其他字段与嵌套对象原样保留。"
                  :trigger="['hover', 'focus', 'click']"
                  ><el-icon
                    class="pay-input-tip"
                    tabindex="0"
                    aria-label="扩展配置说明"
                    ><InfoFilled /></el-icon
                ></el-tooltip>
              </div>
            </ReFormItem>
          </el-collapse-item>
        </el-collapse>
      </el-form>
      <template #footer>
        <ReButton
          layout="square"
          icon="Close"
          aria-label="取消支付渠道配置"
          tip="取消"
          @click="channelVisible = false"
        />
        <ReButton
          layout="square"
          type="primary"
          icon="DocumentChecked"
          aria-label="保存支付渠道配置"
          tip="保存"
          :loading="channelSubmitting"
          @click="submitChannel"
        />
      </template>
    </ReDialog>
    <ReDialog
      v-model="capabilityVisible"
      title="支付能力矩阵"
      size="760px"
      destroy-on-close
    >
      <div class="pay-capability">
        <div class="pay-capability__bar">
          <ReSegmented
            v-model="capabilityOnlyUnimplemented"
            :options="CAPABILITY_FILTERS"
            aria-label="能力矩阵筛选"
          />
          <span class="pay-form-tip"
            >“已实现”= 当前版本能发起该子类型的渠道调用；“资金未实测”= 尚未完成真实资金闭环。</span
          >
        </div>
        <p v-if="catalogError" role="alert" class="pay-form-tip">
          目录未加载：{{ catalogError }}
          <ReButton size="small" @click="loadCatalog">重试</ReButton>
        </p>
        <el-table
          v-else
          :data="capabilityRows"
          size="small"
          max-height="460"
          empty-text="没有匹配的支付方式"
        >
          <el-table-column prop="channelType" label="渠道" width="110" />
          <el-table-column prop="channelSubType" label="子类型" width="130" />
          <el-table-column prop="title" label="场景" min-width="180" />
          <el-table-column label="能力" width="110">
            <template #default="{ row }">
              <ReTag size="small" :type="row.implemented ? 'success' : 'info'">{{
                row.supportLabel
              }}</ReTag>
            </template>
          </el-table-column>
          <el-table-column label="资金验收" width="120">
            <template #default="{ row }">
              <ReTag size="small" type="warning">{{
                row.acceptanceLabel
              }}</ReTag>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </ReDialog>
  </div>
</template>
