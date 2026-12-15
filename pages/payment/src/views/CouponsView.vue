<!--
  优惠券管理页。

  <p>真实对接 /api/coupon-template/*（模板分页、详情、新建、编辑、删除）与
  /api/coupon/*（发放、用户优惠券分页）。配额、状态、判重等业务规则由后端
  校验，前端只做表单收集与提示；删除属危险操作，确认框取消即返回。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import {
  computed,
  defineAsyncComponent,
  onUnmounted,
  reactive,
  ref,
} from "vue";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReTable, {
  type RePageResult,
  type ReTableColumn,
  type ReTableLoadParams,
  type ReTableSearchConfig,
} from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import PaymentStatSummary from "../components/PaymentStatSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import CouponTemplateTicket from "../components/CouponTemplateTicket.vue";
import { usePaymentRealtimeRefresh } from "../composables/usePaymentRealtime";
import {
  loadMerchantSelectOptions,
  loadUserSelectOptions,
} from "../components/payOptions";
import {
  DATE_RANGE_SHORTCUTS,
  dateRangeParams,
} from "../components/payDateRange";
import {
  ReAlert,
  ReFormItem,
  ReOption,
  ReDescriptions,
  ReDescriptionsItem,
} from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReSegmented from "@repo/ui/re-segmented";
import ReErrorState from "@repo/ui/re-error-state";
import ReSelect from "@repo/ui/re-select";
import {
  COUPON_STATUSES,
  COUPON_TEMPLATE_STATUSES,
  COUPON_TYPES,
  createCouponTemplate,
  deleteCouponTemplate,
  fetchCouponPage,
  fetchCouponTemplatePage,
  fetchMerchantPage,
  fetchMerchantDetail,
  fetchProductPage,
  fetchUserOptions,
  issueCoupon,
  updateCouponTemplate,
  type CouponTemplateDTO,
  type CouponTemplateVO,
  type CouponVO,
  type MerchantVO,
  type UserOption,
} from "../api/paymentApi";
import { COUPON_STATUS_TAG, enumLabel, fmtAmount, fmtTime, statusText } from "./payCommon";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { useSearchUrlSync } from "./useSearchUrlSync";

// 适用范围-商户下拉直接复用商户 options 加载器（与同页商户台账查询区分命名）
const loadScopeMerchantOptions = loadMerchantSelectOptions;
const detailColumnCount = useDetailColumnCount();

const ReDialog = defineAsyncComponent(() => import("@repo/ui/re-dialog"));
const router = useRouter();

/** 适用范围-商品下拉：走商品分页接口，选中回显商品名（UI 不显示商品 ID） */
async function loadProductOptions(params: { page?: number; pageSize?: number; keyword?: string } = {}) {
  const result = await fetchProductPage({
    page: params.page ?? 1,
    size: params.pageSize ?? 50,
    keyword: params.keyword || undefined,
  });
  return (result.data ?? []).map((p) => ({
    label: p.name || "商品信息不可用",
    value: p.id,
  }));
}
const props = withDefaults(defineProps<{ view?: "templates" | "coupons" }>(), {
  view: "coupons",
});
const templateAccessMessage = ref("");
const couponAccessMessage = ref("");
let templateRequest = 0;
let couponRequest = 0;
onUnmounted(() => {
  templateRequest++;
  couponRequest++;
});

function integerValue(
  input: string,
  label: string,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const text = input.trim();
  const value = Number(text);
  if (
    !/^\d+$/.test(text) ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`${label}须为 ${min} 至 ${max} 之间的整数`);
  }
  return value;
}

/** 金额输入只保留数字与最多两位小数，避免把字母/符号提交到后端。 */
function sanitizeDecimalInput(value: string): string {
  const raw = value.replace(/[^\d.]/g, "");
  const [integer = "", ...rest] = raw.split(".");
  if (!raw.includes(".")) return integer;
  return `${integer}.${rest.join("").slice(0, 2)}`;
}

/** 整数输入只保留数字。 */
function sanitizeIntegerInput(value: string): string {
  return value.replace(/\D/g, "");
}

function permissionMessage(error: unknown): string | null {
  const value = error as {
    status?: unknown;
    code?: unknown;
    response?: { status?: unknown };
    message?: unknown;
  } | null;
  const status = Number(
    value?.status ?? value?.response?.status ?? value?.code,
  );
  if (status === 401) return "登录状态已失效，请重新登录后访问优惠券管理。";
  if (status === 403)
    return "当前账号无权访问此优惠券功能，请联系管理员确认权限。";
  return null;
}

/** 复制券号 / 关联订单号；剪贴板不可用时明确提示，不用静默失败冒充成功。 */
async function copyText(
  text: string | null | undefined,
  label: string,
): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success(`${label}已复制`);
  } catch {
    ElMessage.warning("浏览器不允许访问剪贴板，请手动选择复制");
  }
}

/** 关联订单跳到支付订单页，订单号经 query 预置到订单号筛选框。 */
function goOrder(orderNo: string | null): void {
  if (!orderNo) return;
  void router
    .push({ path: "/orders", query: { orderNo } })
    .catch(() => undefined);
}

// ---------- 模板列表 ----------
/** 模板筛选（ReTable 自带 ReSearch 的双向模型） */
const templateSearch = ref<Record<string, unknown>>({
  merchantId: "",
  name: "",
  status: "",
});
// 模板/用户券双表筛选与 URL 同步，前缀隔离同页键名（tpl_/cpn_）
useSearchUrlSync(templateSearch, { prefix: "tpl_" });
/** 模板状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const TEMPLATE_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...COUPON_TEMPLATE_STATUSES.map((s) => ({
    label: s.label,
    value: s.value,
  })),
];
const templateStatusFilter = ref<string | number>("");

function onTemplateStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  templateStatusFilter.value = next;
  templateSearch.value.status = next;
  void loadTemplates(1);
}

function onTemplateSearchReset(): void {
  templateStatusFilter.value = "";
  templateSearch.value.status = "";
  void loadTemplates(1);
}

const SEARCH_TEMPLATE: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    { key: "name", label: "名称", type: "input", placeholder: "模板名称" },
  ],
};
/** 用户优惠券筛选（ReTable 自带 ReSearch 的双向模型） */
const couponSearch = ref<Record<string, unknown>>({
  merchantId: "",
  userId: "",
  status: "",
  couponNo: "",
  dateRange: null,
});
useSearchUrlSync(couponSearch, { prefix: "cpn_" });
/** 用户券状态快捷筛选：首项「全部」为空值，点选即触发分页查询 */
const COUPON_STATUS_OPTIONS = [
  { label: "全部", value: "" },
  ...COUPON_STATUSES.map((s) => ({ label: s.label, value: s.value })),
];
const couponStatusFilter = ref<string | number>("");

function onCouponStatusChange(value: string | number | boolean): void {
  const next = String(value ?? "");
  couponStatusFilter.value = next;
  couponSearch.value.status = next;
  void loadCoupons(1);
}

function onCouponSearchReset(): void {
  couponStatusFilter.value = "";
  couponSearch.value.status = "";
  void loadCoupons(1);
}

const SEARCH_COUPON: ReTableSearchConfig = {
  title: "筛选",
  filters: [
    {
      key: "merchantId",
      label: "商户",
      type: "select",
      loader: loadMerchantSelectOptions,
      placeholder: "搜索商户名称或编号",
    },
    {
      key: "userId",
      label: "用户",
      type: "select",
      loader: loadUserSelectOptions,
      placeholder: "搜索账号或昵称",
    },
    { key: "couponNo", label: "券号", type: "input", placeholder: "优惠券号" },
    {
      key: "dateRange",
      label: "领取时间",
      type: "daterange",
      span: 2,
      attrs: { shortcuts: DATE_RANGE_SHORTCUTS },
    },
  ],
};
const templateRows = ref<CouponTemplateVO[]>([]);
const templateTotal = ref(0);
const templatePageNo = ref(1);
const templatePageSize = ref(10);
const templateLoading = ref(false);
const templateReady = ref(false);
const templateTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

async function loadTemplatePage({
  page,
  pageSize,
}: ReTableLoadParams): Promise<RePageResult<CouponTemplateVO>> {
  const request = ++templateRequest;
  templateLoading.value = true;
  templateAccessMessage.value = "";
  try {
    const result = await fetchCouponTemplatePage({
      pageNum: page,
      pageSize,
      merchantId: String(templateSearch.value.merchantId ?? "").trim()
        ? integerValue(String(templateSearch.value.merchantId), "商户ID")
        : undefined,
      name: String(templateSearch.value.name ?? "").trim() || undefined,
      status: String(templateSearch.value.status ?? "") || undefined,
    });
    if (request === templateRequest) {
      templateRows.value = result.data ?? [];
      templateTotal.value = result.total ?? 0;
      templateReady.value = true;
    }
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    if (request === templateRequest) {
      templateAccessMessage.value =
        permissionMessage(error) ??
        (error instanceof Error ? error.message : "加载优惠券模板失败");
    }
    throw error;
  } finally {
    if (request === templateRequest) templateLoading.value = false;
  }
}

async function loadTemplates(page = templatePageNo.value): Promise<void> {
  await templateTable.value?.goto(page, templatePageSize.value);
}

function retryTemplates(): void {
  void loadTemplates();
}

// ---------- 模板表单 ----------
const templateDialogVisible = ref(false);
const templateSubmitting = ref(false);
/** 正在删除的模板 id：同一时刻只允许一张模板删除在途。 */
const templateDeleteBusyId = ref<number | null>(null);
const editingTemplateId = ref<number | null>(null);
const editingIssuedCount = ref(0);
const templateRulesLocked = computed(
  () => editingTemplateId.value != null && editingIssuedCount.value > 0,
);
const validityMode = ref("days");
const validityOptions = [
  { label: "领取后天数", value: "days" },
  { label: "固定时间窗", value: "fixed" },
];
const templateErrors = ref<Record<string, string>>({});
const merchantOptions = ref<MerchantVO[]>([]);
const merchantOptionsLoading = ref(false);
const merchantOptionsError = ref("");
let merchantOptionsRequest = 0;
onUnmounted(() => {
  merchantOptionsRequest++;
});

async function loadMerchantOptions(keyword = ""): Promise<void> {
  const request = ++merchantOptionsRequest;
  merchantOptionsLoading.value = true;
  merchantOptionsError.value = "";
  try {
    const [page, selected] = await Promise.all([
      fetchMerchantPage({
        page: 1,
        size: 50,
        merchantName: keyword.trim() || undefined,
      }),
      templateForm.merchantId
        ? fetchMerchantDetail(Number(templateForm.merchantId))
        : Promise.resolve(null),
    ]);
    if (request !== merchantOptionsRequest) return;
    const options = page.data ?? [];
    merchantOptions.value =
      selected && !options.some((merchant) => merchant.id === selected.id)
        ? [selected, ...options]
        : options;
    if (!templateForm.merchantId && page.total === 1 && options[0])
      templateForm.merchantId = String(options[0].id);
  } catch (error) {
    if (request !== merchantOptionsRequest) return;
    merchantOptions.value = [];
    merchantOptionsError.value =
      error instanceof Error ? error.message : "读取商户失败";
  } finally {
    if (request === merchantOptionsRequest)
      merchantOptionsLoading.value = false;
  }
}
const issueError = ref("");
const templateForm = reactive({
  merchantId: "",
  name: "",
  type: "CASH",
  amount: "",
  minOrderAmount: "",
  totalCount: "",
  perUserLimit: "1",
  validDays: "30",
  validStartAt: "",
  validEndAt: "",
  status: "ENABLED",
  remark: "",
  stackable: false,
  stackCount: "1",
  scopeType: "ALL",
  scopeIds: [] as string[],
});

/** 叠加开关的布尔分段选项 */
const stackableOptions = [
  { label: "关闭", value: false },
  { label: "开启", value: true },
];

/** 适用范围选项（与后端 scopeType 对齐） */
const scopeTypeOptions = [
  { label: "全部", value: "ALL" },
  { label: "指定商品", value: "PRODUCT" },
  { label: "指定商户", value: "MERCHANT" },
];

type DecimalField = "amount" | "minOrderAmount";
type IntegerField = "totalCount" | "perUserLimit" | "validDays" | "stackCount";

function setDecimalField(field: DecimalField, value: string): void {
  templateForm[field] = sanitizeDecimalInput(value);
}

function setIntegerField(field: IntegerField, value: string): void {
  templateForm[field] = sanitizeIntegerInput(value);
}

function resetTemplateForm(): void {
  templateForm.merchantId = "";
  templateForm.name = "";
  templateForm.type = "CASH";
  templateForm.amount = "";
  templateForm.minOrderAmount = "";
  templateForm.totalCount = "";
  templateForm.perUserLimit = "1";
  templateForm.validDays = "30";
  templateForm.validStartAt = "";
  templateForm.validEndAt = "";
  templateForm.status = "ENABLED";
  templateForm.remark = "";
  templateForm.stackable = false;
  templateForm.stackCount = "1";
  templateForm.scopeType = "ALL";
  templateForm.scopeIds = [];
  templateErrors.value = {};
  editingIssuedCount.value = 0;
  validityMode.value = "days";
}

function openCreateTemplate(): void {
  editingTemplateId.value = null;
  resetTemplateForm();
  templateDialogVisible.value = true;
  if (String(templateSearch.value.merchantId ?? "").trim()) {
    templateForm.merchantId = String(templateSearch.value.merchantId).trim();
  }
  void loadMerchantOptions();
}

function openEditTemplate(row: CouponTemplateVO): void {
  resetTemplateForm();
  editingTemplateId.value = row.id;
  editingIssuedCount.value = row.issuedCount ?? 0;
  templateForm.merchantId =
    row.merchantId == null ? "" : String(row.merchantId);
  templateForm.name = row.name ?? "";
  templateForm.type = row.type ?? "CASH";
  templateForm.amount = row.amount == null ? "" : String(row.amount);
  templateForm.minOrderAmount =
    row.minOrderAmount == null ? "" : String(row.minOrderAmount);
  templateForm.totalCount =
    row.totalCount == null ? "" : String(row.totalCount);
  templateForm.perUserLimit = String(
    row.perUserLimit != null && row.perUserLimit > 0 ? row.perUserLimit : 1,
  );
  templateForm.validDays = row.validDays == null ? "" : String(row.validDays);
  templateForm.validStartAt = row.validStartAt
    ? row.validStartAt.slice(0, 19)
    : "";
  templateForm.validEndAt = row.validEndAt ? row.validEndAt.slice(0, 19) : "";
  validityMode.value = row.validDays ? "days" : "fixed";
  templateForm.status = row.status ?? "ENABLED";
  templateForm.remark = row.remark ?? "";
  templateForm.stackable = row.stackable === true;
  templateForm.stackCount = String(
    row.stackCount != null && row.stackCount > 0 ? row.stackCount : 1,
  );
  templateForm.scopeType = row.scopeType ?? "ALL";
  // 列表只回了 range 名称，ID 需要走接口回填；这里先清空，避免把名称当 ID 提交
  templateForm.scopeIds = [];
  templateDialogVisible.value = true;
  void loadMerchantOptions();
}

function changeValidityMode(value: string | number | boolean): void {
  if (templateRulesLocked.value) return;
  validityMode.value = String(value);
  templateForm.validDays = "";
  templateForm.validStartAt = "";
  templateForm.validEndAt = "";
  templateErrors.value = {};
}

function buildTemplateDTO(): CouponTemplateDTO {
  return {
    merchantId: integerValue(templateForm.merchantId, "商户ID"),
    name: templateForm.name.trim(),
    type: templateForm.type,
    amount: templateForm.amount.trim(),
    minOrderAmount: templateForm.minOrderAmount.trim() || undefined,
    totalCount: templateForm.totalCount.trim()
      ? integerValue(templateForm.totalCount, "发放总量", 0, 2147483647)
      : 0,
    perUserLimit: templateForm.perUserLimit.trim()
      ? integerValue(templateForm.perUserLimit, "每人限领", 1, 2147483647)
      : 1,
    validDays:
      validityMode.value === "days"
        ? integerValue(templateForm.validDays, "有效天数", 1, 36500)
        : undefined,
    validStartAt:
      validityMode.value === "fixed" ? templateForm.validStartAt : undefined,
    validEndAt:
      validityMode.value === "fixed" ? templateForm.validEndAt : undefined,
    status: templateForm.status,
    remark: templateForm.remark.trim() || undefined,
    stackable: templateForm.stackable,
    stackCount: templateForm.stackable
      ? integerValue(templateForm.stackCount || "1", "叠加张数", 1, 3)
      : 1,
    scopeType: templateForm.scopeType,
    scopeIds:
      templateForm.scopeType === "ALL"
        ? []
        : templateForm.scopeIds.map(Number).filter((id) => Number.isFinite(id)),
  };
}

async function submitTemplate(): Promise<void> {
  if (templateSubmitting.value) return;
  const errors: Record<string, string> = {};
  for (const [field, label, min, max] of [
    ["merchantId", "所属商户", 1, Number.MAX_SAFE_INTEGER],
    ["totalCount", "发放总量", 0, 2147483647],
    ["perUserLimit", "每人限领", 1, 2147483647],
    ...(validityMode.value === "days"
      ? [["validDays", "有效天数", 1, 36500]]
      : []),
  ] as [keyof typeof templateForm, string, number, number][]) {
    if (
      (field === "totalCount" || field === "perUserLimit") &&
      !templateForm[field].trim()
    )
      continue;
    try {
      integerValue(String(templateForm[field]), label, min, max);
    } catch (error) {
      errors[field] = (error as Error).message;
    }
  }
  if (!templateForm.name.trim()) errors.name = "请填写模板名称";
  if (
    !editingTemplateId.value &&
    !merchantOptions.value.some(
      (merchant) => String(merchant.id) === templateForm.merchantId,
    )
  )
    errors.merchantId = "请选择已读取的真实商户";
  if (!templateForm.type) errors.type = "请选择优惠券类型";
  for (const field of ["amount", "minOrderAmount"] as const) {
    const text = templateForm[field].trim();
    if (field === "minOrderAmount" && !text) continue;
    if (
      !/^\d{1,16}(\.\d{1,2})?$/.test(text) ||
      (field === "amount" && Number(text) <= 0)
    ) {
      errors[field] =
        field === "amount"
          ? "优惠金额须大于0，最多两位小数"
          : "最低订单金额须为非负金额，最多两位小数";
    }
  }
  if (validityMode.value === "fixed") {
    const start = new Date(templateForm.validStartAt).getTime();
    const end = new Date(templateForm.validEndAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
      errors.validity = "请填写完整时间窗，开始须早于结束";
    else if (!templateRulesLocked.value && end <= Date.now())
      errors.validity = "结束时间须晚于当前时间";
  }
  templateErrors.value = errors;
  if (Object.keys(errors).length) return;
  templateSubmitting.value = true;
  try {
    const body = buildTemplateDTO();
    const wasEditing = editingTemplateId.value != null;
    if (editingTemplateId.value == null) {
      await createCouponTemplate(body);
    } else {
      await updateCouponTemplate(editingTemplateId.value, body);
    }
    templateDialogVisible.value = false;
    await loadTemplates(
      editingTemplateId.value == null ? 1 : templatePageNo.value,
    );
    ElMessage.success(wasEditing ? "优惠券模板已保存" : "优惠券模板已创建");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存优惠券模板失败",
    );
  } finally {
    templateSubmitting.value = false;
  }
}

async function onDeleteTemplate(row: CouponTemplateVO): Promise<void> {
  if (templateDeleteBusyId.value !== null) return;
  if ((row.issuedCount ?? 0) > 0) {
    ElMessage.warning("模板已发放，不允许删除，可编辑为停用");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除尚未发放的优惠券模板「${row.name}」？删除后不可恢复。`,
      "删除优惠券模板",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (templateDeleteBusyId.value !== null) return;
  templateDeleteBusyId.value = row.id;
  try {
    await deleteCouponTemplate(row.id);
    await loadTemplates();
    ElMessage.success("优惠券模板已删除");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "删除优惠券模板失败",
    );
  } finally {
    templateDeleteBusyId.value = null;
  }
}

// ---------- 发券 ----------
const issueVisible = ref(false);
const issueSubmitting = ref(false);
const issueTemplate = ref<CouponTemplateVO | null>(null);
/** 发券弹窗的商户展示名，优先用已读取的商户选项，否则按 ID 查真实商户台账。 */
const issueMerchantName = ref("");
const issueForm = reactive<{
  userIds: Array<string | number>;
  operator: string;
  remark: string;
}>({
  userIds: [],
  operator: "",
  remark: "",
});

async function loadIssueUserOptions(
  params?: Record<string, unknown>,
): Promise<Array<{ label: string; value: number }>> {
  const keyword = typeof params?.keyword === "string" ? params.keyword : "";
  const users: UserOption[] = await fetchUserOptions({ keyword, limit: 50 });
  return users.map((user) => ({
    label: `${user.nickname || user.username} (${user.username} #${user.userId})`,
    value: user.userId,
  }));
}

function openIssue(row: CouponTemplateVO): void {
  issueTemplate.value = row;
  issueMerchantName.value =
    merchantOptions.value.find((merchant) => merchant.id === row.merchantId)
      ?.merchantName ?? "";
  if (!issueMerchantName.value && row.merchantId != null) {
    void fetchMerchantDetail(row.merchantId)
      .then((merchant) => {
        issueMerchantName.value = merchant.merchantName ?? "";
      })
      .catch(() => {
        issueMerchantName.value = "";
      });
  }
  issueForm.userIds = [];
  issueForm.operator = "";
  issueForm.remark = "";
  issueError.value = "";
  issueVisible.value = true;
}

async function submitIssue(): Promise<void> {
  const template = issueTemplate.value;
  if (!template || issueSubmitting.value) return;
  issueError.value = "";
  const userIds = [
    ...new Set(
      issueForm.userIds
        .map((value) => Number(value))
        .filter((value) => Number.isSafeInteger(value) && value > 0),
    ),
  ];
  if (!userIds.length) {
    issueError.value = "请选择至少一个用户";
    return;
  }
  if (userIds.length > 1000) {
    issueError.value = "每批最多选择1000个用户";
    return;
  }
  issueSubmitting.value = true;
  try {
    const issued = await issueCoupon({
      merchantId: template.merchantId as number,
      templateId: template.id,
      userIds,
      operator: issueForm.operator.trim() || undefined,
      remark: issueForm.remark.trim() || undefined,
    });
    ElMessage.success(`已发放 ${issued.length} 张优惠券`);
    issueVisible.value = false;
    await Promise.all([
      loadTemplates(),
      ...(couponReady.value ? [loadCoupons(1)] : []),
    ]);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "发放优惠券失败");
  } finally {
    issueSubmitting.value = false;
  }
}

// ---------- 用户优惠券 ----------
/** 用户优惠券列定义与原 element 子列逐列对齐（服务端分页 loader 供数） */
const couponColumns: ReTableColumn[] = [
  { prop: "couponNo", label: "券号", slot: "couponNo", minWidth: 240 },
  { prop: "name", label: "券名称", minWidth: 150, showOverflowTooltip: true },
  { prop: "type", label: "类型", slot: "type", width: 100 },
  { prop: "amount", label: "优惠金额", slot: "amount", width: 110, align: "right" },
  { prop: "minOrderAmount", label: "最低订单额", slot: "minOrderAmount", width: 120, align: "right" },
  { prop: "merchantName", label: "商户", slot: "merchantName", minWidth: 140, showOverflowTooltip: true },
  { prop: "userName", label: "用户", slot: "userName", minWidth: 160, showOverflowTooltip: true },
  { prop: "status", label: "状态", slot: "status", width: 110 },
  { prop: "orderNo", label: "关联订单", slot: "orderNo", minWidth: 240 },
  { prop: "expireAt", label: "过期时间", slot: "expireAt", width: 170 },
  { prop: "usedAt", label: "使用时间", slot: "usedAt", width: 170 },
];

const couponRows = ref<CouponVO[]>([]);
const couponTotal = ref(0);
const couponPageNo = ref(1);
const couponPageSize = ref(10);
const couponLoading = ref(false);
const couponReady = ref(false);
const couponTable = ref<{
  goto: (page?: number, size?: number) => Promise<void>;
} | null>(null);

async function loadCouponPage({
  page,
  pageSize,
}: ReTableLoadParams): Promise<RePageResult<CouponVO>> {
  const request = ++couponRequest;
  couponLoading.value = true;
  couponAccessMessage.value = "";
  try {
    const result = await fetchCouponPage({
      pageNum: page,
      pageSize,
      merchantId: String(couponSearch.value.merchantId ?? "").trim()
        ? integerValue(String(couponSearch.value.merchantId), "商户ID")
        : undefined,
      userId: String(couponSearch.value.userId ?? "").trim()
        ? integerValue(String(couponSearch.value.userId), "用户ID")
        : undefined,
      status: String(couponSearch.value.status ?? "") || undefined,
      couponNo: String(couponSearch.value.couponNo ?? "").trim() || undefined,
      ...dateRangeParams(
        Array.isArray(couponSearch.value.dateRange)
          ? (couponSearch.value.dateRange as string[])
          : null,
      ),
    });
    if (request === couponRequest) {
      couponRows.value = result.data ?? [];
      couponTotal.value = result.total ?? 0;
      couponReady.value = true;
    }
    return { data: result.data ?? [], total: result.total ?? 0 };
  } catch (error) {
    if (request === couponRequest) {
      couponAccessMessage.value =
        permissionMessage(error) ??
        (error instanceof Error ? error.message : "加载用户优惠券失败");
    }
    throw error;
  } finally {
    if (request === couponRequest) couponLoading.value = false;
  }
}

async function loadCoupons(page = couponPageNo.value): Promise<void> {
  await couponTable.value?.goto(page, couponPageSize.value);
}

// 实时：有用户优惠券发放或状态变化时静默刷新当前页
usePaymentRealtimeRefresh(["coupons"], () => {
  void loadCoupons();
});

function retryCoupons(): void {
  void loadCoupons();
}
</script>

<template>
  <div class="pay-page pay-page--coupons">
    <PaymentSummary
      v-if="props.view === 'templates'"
      scope="模板总数为当前查询结果 · 状态数量仅统计本页"
      :loading="templateLoading"
      :items="[
        {
          label: '匹配模板',
          value: templateReady ? templateTotal : null,
          unit: '个',
        },
        {
          label: '本页已启用',
          value: templateReady
            ? templateRows.filter(
                (row: CouponTemplateVO) => row.status === 'ENABLED',
              ).length
            : null,
          unit: '个',
          tone: 'brand',
        },
        {
          label: '本页已停用',
          value: templateReady
            ? templateRows.filter(
                (row: CouponTemplateVO) => row.status === 'DISABLED',
              ).length
            : null,
          unit: '个',
        },
      ]"
    />
    <PaymentStatSummary
      v-else
      menu="coupons"
      scope="优惠券总数为当前查询结果 · 状态计数仅统计本页"
      :loading="couponLoading"
      :fallback-items="[
        {
          label: '匹配优惠券',
          value: couponReady ? couponTotal : null,
          unit: '张',
        },
        {
          label: '本页未使用',
          value: couponReady
            ? couponRows.filter((row: CouponVO) => row.status === 'UNUSED')
                .length
            : null,
          unit: '张',
          tone: 'brand',
        },
        {
          label: '本页已使用',
          value: couponReady
            ? couponRows.filter((row: CouponVO) => row.status === 'USED').length
            : null,
          unit: '张',
          tone: 'success',
        },
        {
          label: '本页已过期',
          value: couponReady
            ? couponRows.filter((row: CouponVO) => row.status === 'EXPIRED')
                .length
            : null,
          unit: '张',
        },
      ]"
    />
    <div class="pay-card pay-card--coupons">
      <section v-if="props.view === 'templates'" aria-label="优惠券模板">
        <ReAlert
          v-if="templateAccessMessage"
          :title="templateAccessMessage"
          type="warning"
          show-icon
          :closable="false"
        >
          <template #default
            ><ReButton
              type="primary"
              :loading="templateLoading"
              @click="retryTemplates"
              >重试</ReButton
            ></template
          >
        </ReAlert>
        <div class="pay-toolbar">
          <span class="pay-toolbar-title">优惠券模板</span>
          <div class="pay-toolbar-actions">
            <ReButton type="primary" icon="Plus" tip="新建模板" aria-label="新建优惠券模板" @click="openCreateTemplate"
              >新建模板</ReButton
            >
          </div>
        </div>
        <PayTableState :bootstrapped="templateReady" @retry="retryTemplates">
        <ReTable
          ref="templateTable"
          table-id="payment-coupon-templates"
          :loader="loadTemplatePage"
          :loading="templateLoading"          v-model:page="templatePageNo"
          v-model:page-size="templatePageSize"
          :page-sizes="[10, 20, 50]"
          layout="view"
          row-key="id"
          :layout-view="{ showIndex: false, hoverable: false, gap: 8 }"
          :empty-text="
            templateAccessMessage
              ? '查询失败，请重新检查'
              : templateLoading
                ? '正在加载模板…'
                : '暂无优惠券模板'
          "
          :aria-busy="templateLoading"
          aria-label="优惠券模板列表"
          class="pay-table pay-coupon-list"
          :toolbar="false"
          :search-default-collapsed="false"
          v-model:search-model="templateSearch"
          :search="SEARCH_TEMPLATE"
          :layout-table="{ fill: true }"
          :config="{ selection: { enable: false } }"
          @search="loadTemplates(1)"
          @search-reset="onTemplateSearchReset"
        >
          <!-- 模板状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="templateStatusFilter"
              :options="TEMPLATE_STATUS_OPTIONS"
              aria-label="优惠券模板状态快捷筛选"
              @change="onTemplateStatusChange"
            />
          </template>
          <template #view="{ row }">
            <CouponTemplateTicket
              :template="row as unknown as CouponTemplateVO"
              :delete-busy-id="templateDeleteBusyId"
              @edit="openEditTemplate"
              @issue="openIssue"
              @delete="onDeleteTemplate"
            />
          </template>
        </ReTable>
        </PayTableState>
      </section>

      <!-- 用户优惠券 -->
      <section v-else aria-label="用户优惠券">
        <ReAlert
          v-if="couponAccessMessage"
          :title="couponAccessMessage"
          type="warning"
          show-icon
          :closable="false"
        >
          <template #default
            ><ReButton
              type="primary"
              :loading="couponLoading"
              @click="retryCoupons"
              >重试</ReButton
            ></template
          >
        </ReAlert>
        <PayTableState :bootstrapped="couponReady" @retry="retryCoupons">
        <ReTable
          ref="couponTable"
          table-id="payment-user-coupons"
          :loader="loadCouponPage"
          :loading="couponLoading"
          v-model:page="couponPageNo"
          v-model:page-size="couponPageSize"
          :page-sizes="[10, 20, 50]"
          :columns="couponColumns"
          row-key="couponNo"
          class="pay-table"
          :toolbar="false"
          :search-default-collapsed="false"
          v-model:search-model="couponSearch"
          :search="SEARCH_COUPON"
          :layout-table="{ fill: true }"
          :config="{ selection: { enable: false } }"
          @search="loadCoupons(1)"
          @search-reset="onCouponSearchReset"
        >
          <!-- 用户券状态快捷筛选并入过滤栏顶行：首项「全部」，点选即查询 -->
          <template #search-nav>
            <ReSegmented
              :model-value="couponStatusFilter"
              :options="COUPON_STATUS_OPTIONS"
              aria-label="用户优惠券状态快捷筛选"
              @change="onCouponStatusChange"
            />
          </template>
          <template #col-couponNo="{ row }">
            <span class="pay-coupon-cell">
              <span class="pay-no">{{ (row as unknown as CouponVO).couponNo }}</span>
              <ReButton
                layout="square"
                size="mini"
                icon="CopyDocument"
                tip="复制券号"
                aria-label="复制券号"
                @click="copyText((row as unknown as CouponVO).couponNo, '券号')"
              />
            </span>
          </template>
          <template #col-type="{ row }">
            {{ (row as unknown as CouponVO).typeDesc ?? enumLabel(COUPON_TYPES, (row as unknown as CouponVO).type) }}
          </template>
          <template #col-amount="{ row }">
            <span class="pay-amount">{{ fmtAmount((row as unknown as CouponVO).amount) }}</span>
          </template>
          <template #col-minOrderAmount="{ row }">
            <span class="pay-amount">{{ fmtAmount((row as unknown as CouponVO).minOrderAmount) }}</span>
          </template>
          <template #col-merchantName="{ row }">{{
            (row as unknown as CouponVO).merchantName || "商户信息不可用"
          }}</template>
          <template #col-userName="{ row }">{{
            (row as unknown as CouponVO).userName || "用户信息不可用"
          }}</template>
          <template #col-status="{ row }">
            <ReTag
              :type="COUPON_STATUS_TAG[(row as unknown as CouponVO).status] ?? 'info'"
              size="small"
            >
              {{ statusText((row as unknown as CouponVO).statusDesc, (row as unknown as CouponVO).status, COUPON_STATUSES) }}
            </ReTag>
          </template>
          <template #col-orderNo="{ row }">
            <span v-if="(row as unknown as CouponVO).orderNo" class="pay-coupon-cell">
              <ReButton
                link
                type="primary"
                :title="`查看订单 ${(row as unknown as CouponVO).orderNo}`"
                @click="goOrder((row as unknown as CouponVO).orderNo!)"
                >{{ (row as unknown as CouponVO).orderNo }}</ReButton
              >
              <ReButton
                layout="square"
                size="mini"
                icon="CopyDocument"
                tip="复制关联订单号"
                aria-label="复制关联订单号"
                @click="copyText((row as unknown as CouponVO).orderNo!, '关联订单号')"
              />
            </span>
            <span v-else>-</span>
          </template>
          <template #col-expireAt="{ row }">{{ fmtTime((row as unknown as CouponVO).expireAt) }}</template>
          <template #col-usedAt="{ row }">{{ fmtTime((row as unknown as CouponVO).usedAt) }}</template>
          <template #empty>
            <div class="pay-empty">
              {{
                couponAccessMessage
                  ? "查询失败，请重新检查"
                  : couponLoading
                    ? "正在加载优惠券…"
                    : "暂无用户优惠券"
              }}
            </div>
          </template>
        </ReTable>
        </PayTableState>
      </section>
    </div>

    <!-- 模板新建/编辑 -->
    <ReDialog
      v-if="templateDialogVisible"
      v-model="templateDialogVisible"
      :title="editingTemplateId == null ? '新建优惠券模板' : '编辑优惠券模板'"
      width="min(860px, calc(100vw - 24px))"
      class="pay-coupon-dialog"
      responsive
      destroy-on-close
      :close-on-click-modal="!templateSubmitting"
      :close-on-press-escape="!templateSubmitting"
      :show-close="!templateSubmitting"
    >
      <ReAlert
        v-if="templateRulesLocked"
        title="此模板已发放，仅可修改名称、备注和启停状态。"
        type="info"
        :closable="false"
        show-icon
      />
      <el-form
        class="pay-coupon-form"
        :model="templateForm"
        :disabled="templateSubmitting"
        label-width="140px"
        @submit.prevent="submitTemplate"
      >
        <ReFormItem
          label="所属商户"
          required
          :error="templateErrors.merchantId"
        >
          <el-select
            v-model="templateForm.merchantId"
            filterable
            remote
            :remote-method="loadMerchantOptions"
            :loading="merchantOptionsLoading"
            placeholder="选择商户，可按名称搜索"
            :disabled="!!editingTemplateId || merchantOptionsLoading"
            :aria-invalid="!!templateErrors.merchantId"
          >
            <ReOption
              v-for="merchant in merchantOptions"
              :key="merchant.id"
              :label="`${merchant.merchantName}${merchant.merchantNo ? ' · ' + merchant.merchantNo : ''}`"
              :value="String(merchant.id)"
            />
          </el-select>
          <ReErrorState
            v-if="merchantOptionsError"
            :description="merchantOptionsError"
            @retry="loadMerchantOptions()"
          />
        </ReFormItem>
        <ReFormItem label="模板名称" required :error="templateErrors.name">
          <el-input
            v-model="templateForm.name"
            placeholder="如：双十一满减券"
            :aria-invalid="!!templateErrors.name"
          />
        </ReFormItem>
        <ReFormItem label="优惠券类型" required :error="templateErrors.type">
          <el-select
            v-model="templateForm.type"
            :disabled="templateRulesLocked"
          >
            <ReOption
              v-for="item in COUPON_TYPES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReFormItem label="优惠金额" required :error="templateErrors.amount">
          <el-input
            v-model="templateForm.amount"
            inputmode="decimal"
            placeholder="如 10.00"
            :disabled="templateRulesLocked"
            :aria-invalid="!!templateErrors.amount"
            @input="(value: string) => setDecimalField('amount', value)"
          />
        </ReFormItem>
        <ReFormItem label="最低订单金额" :error="templateErrors.minOrderAmount">
          <el-input
            v-model="templateForm.minOrderAmount"
            inputmode="decimal"
            placeholder="使用门槛"
            :disabled="templateRulesLocked"
            :aria-invalid="!!templateErrors.minOrderAmount"
            @input="(value: string) => setDecimalField('minOrderAmount', value)"
          >
            <template #suffix
              ><el-tooltip
                content="留空表示无最低订单金额限制。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="最低订单金额说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="发放总量" :error="templateErrors.totalCount">
          <el-input
            v-model="templateForm.totalCount"
            inputmode="numeric"
            placeholder="总量"
            :disabled="templateRulesLocked"
            :aria-invalid="!!templateErrors.totalCount"
            @input="(value: string) => setIntegerField('totalCount', value)"
          >
            <template #suffix
              ><el-tooltip
                content="留空或0表示不限总量；已发放数量仍会累计。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="发放总量说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="每人最多领取" :error="templateErrors.perUserLimit">
          <el-input
            v-model="templateForm.perUserLimit"
            inputmode="numeric"
            placeholder="默认1张"
            :disabled="templateRulesLocked"
            :aria-invalid="!!templateErrors.perUserLimit"
            @input="(value: string) => setIntegerField('perUserLimit', value)"
          >
            <template #suffix
              ><el-tooltip
                content="正整数，留空或0按每人最多领取1张；已过期或已使用的历史发放同样计入名额。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="每人最多领取说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="可与其他券叠加">
          <ReSegmented
            :model-value="templateForm.stackable"
            :options="stackableOptions"
            :disabled="templateRulesLocked || templateSubmitting"
            aria-label="优惠券是否可叠加"
            @change="(value: string | number | boolean) => (templateForm.stackable = value === true || value === 'true')"
          />
          <el-tooltip
            content="开启后允许与其他券同单使用；多券同用时每张券都必须开启该开关。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon class="pay-input-tip" tabindex="0" aria-label="叠加使用说明"
              ><InfoFilled /></el-icon></el-tooltip>
        </ReFormItem>
        <ReFormItem v-if="templateForm.stackable" label="单笔最多叠加张数">
          <el-input
            v-model="templateForm.stackCount"
            inputmode="numeric"
            placeholder="最多 3 张"
            :disabled="templateRulesLocked"
            @input="(value: string) => setIntegerField('stackCount', value)"
          >
            <template #suffix
              ><el-tooltip
                content="1~3 张，后端硬上限 3；超出会被拒绝。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon class="pay-input-tip" tabindex="0" aria-label="叠加张数说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="适用范围">
          <ReSegmented
            :model-value="templateForm.scopeType"
            :options="scopeTypeOptions"
            :disabled="templateRulesLocked || templateSubmitting"
            aria-label="优惠券适用范围"
            @change="(value: string | number | boolean) => (templateForm.scopeType = String(value))"
          />
          <el-tooltip
            content="全部：该商户所有订单可用；指定商品：仅限所选商品；指定商户：仅限所选商户。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon class="pay-input-tip" tabindex="0" aria-label="适用范围说明"
              ><InfoFilled /></el-icon></el-tooltip>
        </ReFormItem>
        <ReFormItem
          v-if="templateForm.scopeType === 'PRODUCT'"
          label="适用商品"
        >
          <ReSelect
            v-model="templateForm.scopeIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            placeholder="选择商品（可多选）"
            :loader="loadProductOptions"
            style="width: 100%"
            aria-label="适用商品"
          />
        </ReFormItem>
        <ReFormItem
          v-if="templateForm.scopeType === 'MERCHANT'"
          label="适用商户"
        >
          <ReSelect
            v-model="templateForm.scopeIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            placeholder="选择商户（可多选）"
            :loader="loadScopeMerchantOptions"
            style="width: 100%"
            aria-label="适用商户"
          />
        </ReFormItem>
        <ReFormItem label="有效期方式" required>
          <ReSegmented
            :model-value="validityMode"
            :options="validityOptions"
            :disabled="templateRulesLocked || templateSubmitting"
            aria-label="优惠券有效期方式"
            @change="changeValidityMode"
          />
        </ReFormItem>
        <ReFormItem
          v-if="validityMode === 'days'"
          label="领取后有效天数"
          required
          :error="templateErrors.validDays"
        >
          <el-input
            v-model="templateForm.validDays"
            inputmode="numeric"
            placeholder="1至36500天"
            :disabled="templateRulesLocked"
            :aria-invalid="!!templateErrors.validDays"
            @input="(value: string) => setIntegerField('validDays', value)"
          />
        </ReFormItem>
        <ReFormItem
          v-else
          label="固定有效期"
          required
          :error="templateErrors.validity"
        >
          <div class="pay-coupon-validity">
            <ReDatePicker
              v-model="templateForm.validStartAt"
              type="datetime"
              value-format="YYYY-MM-DDTHH:mm:ss"
              placeholder="开始时间"
              :disabled="templateRulesLocked"
            />
            <span>至</span>
            <ReDatePicker
              v-model="templateForm.validEndAt"
              type="datetime"
              value-format="YYYY-MM-DDTHH:mm:ss"
              placeholder="结束时间"
              :disabled="templateRulesLocked"
            />
          </div>
        </ReFormItem>
        <ReFormItem label="状态">
          <ReSegmented
            v-model="templateForm.status"
            :options="[...COUPON_TEMPLATE_STATUSES]"
            :disabled="templateSubmitting"
            aria-label="优惠券模板状态"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="templateForm.remark" type="textarea" :rows="2" placeholder="请输入模板备注（选填）" maxlength="500" show-word-limit />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton
          :disabled="templateSubmitting"
          @click="templateDialogVisible = false"
          >取消</ReButton
        >
        <ReButton
          type="primary"
          :loading="templateSubmitting"
          @click="submitTemplate"
          >保存</ReButton
        >
      </template>
    </ReDialog>

    <!-- 发券 -->
    <ReDialog
      v-if="issueVisible"
      v-model="issueVisible"
      title="发放优惠券"
      width="min(560px, calc(100vw - 24px))"
      class="pay-coupon-dialog"
      responsive
      destroy-on-close
      :close-on-click-modal="!issueSubmitting"
      :close-on-press-escape="!issueSubmitting"
      :show-close="!issueSubmitting"
    >
      <ReDescriptions
        v-if="issueTemplate"
        :column="detailColumnCount"
        border
        size="small"
        class="pay-desc"
      >
        <ReDescriptionsItem label="模板">{{
          issueTemplate.name
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="优惠金额">{{
          fmtAmount(issueTemplate.amount)
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="商户">{{
          issueMerchantName || "商户信息不可用"
        }}</ReDescriptionsItem>
        <ReDescriptionsItem label="剩余数量">
          {{
            issueTemplate.totalCount
              ? Math.max(
                  issueTemplate.totalCount - (issueTemplate.issuedCount ?? 0),
                  0,
                )
              : "不限"
          }}
        </ReDescriptionsItem>
      </ReDescriptions>
      <el-form
        class="pay-coupon-form"
        :model="issueForm"
        :disabled="issueSubmitting"
        label-width="100px"
        @submit.prevent="submitIssue"
      >
        <ReFormItem label="用户" required :error="issueError">
          <ReSelect
            v-model="issueForm.userIds"
            multiple
            filterable
            clearable
            :loader="loadIssueUserOptions"
            placeholder="搜索账号或昵称，可多选"
            style="width: 100%"
            aria-label="选择发券用户"
          />
        </ReFormItem>
        <ReFormItem label="操作人">
          <el-input v-model="issueForm.operator" placeholder="操作人" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="issueForm.remark" placeholder="备注" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton :disabled="issueSubmitting" @click="issueVisible = false"
          >取消</ReButton
        >
        <ReButton type="primary" :loading="issueSubmitting" @click="submitIssue"
          >确认发放</ReButton
        >
      </template>
    </ReDialog>
  </div>
</template>
