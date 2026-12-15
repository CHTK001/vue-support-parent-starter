<!--
  我的钱包（用户自助页）。

  <p>面向普通登录用户，全部走当前登录身份的自助端点：
  GET /account/wallet（本人账户）、GET /account/wallet/withdraw-config（模式/生效限额/可提现余额）、
  POST /account/wallet/withdraw（申请提现）、GET /account/wallet/withdraw/page（我的申请）、
  POST /account/wallet/withdraw/{id}/cancel（取消本人待审批申请）。</p>

  <p>不展示商户/用户 ID，只显示业务编号（提现单号）；金额展示受全局「金额是否始终显示」控制。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { InfoFilled, Money } from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import PayTableState from "../components/PayTableState.vue";
import ReSegmented from "@repo/ui/re-segmented";
import ReTag from "@repo/ui/re-tag";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { ReDescriptions, ReDescriptionsItem, ReFormItem } from "@repo/ui/re-kit";
import { useDetailColumnCount } from "./useDetailColumnCount";
import { message as appMessage, confirmThen } from "@repo/core/msg";
import {
  type WalletAccountVO,
  type WalletWithdrawApproval,
  type WithdrawConfigVO,
  applyWalletWithdraw,
  cancelMyWithdraw,
  fetchGlobalConfig,
  fetchMyWallet,
  fetchMyWithdrawPage,
  fetchWithdrawConfig,
} from "../api/paymentApi";
import {
  WITHDRAW_APPROVAL_STATUSES,
  WITHDRAW_APPROVAL_TAG,
  enumLabel,
  fmtAmount,
  fmtTime,
  type TagType,
} from "./payCommon";

/** 当前操作的商户（自助页默认取商户 1，后端按当前登录用户解析账户） */
const MERCHANT_ID = 1;
const detailColumnCount = useDetailColumnCount();

const loading = ref(false);
const loaded = ref(false);
const loadError = ref("");
const account = ref<WalletAccountVO | null>(null);
const config = ref<WithdrawConfigVO | null>(null);
const amountAlwaysVisible = ref(false);

/** 提现申请列表 */
const applications = ref<WalletWithdrawApproval[]>([]);
const appLoading = ref(false);
const appStatus = ref<string>("");
const pageNo = ref(1);
const pageSize = ref(10);
const total = ref(0);

/** ReTable 统一宽类型入口（与原 el-table 同一份本人申请分页结果，不做二次分页） */
const applicationRows = computed<Array<Record<string, unknown>>>(
  () => applications.value as unknown as Array<Record<string, unknown>>
);

/** 我的提现申请列定义与原 el-table 逐列对齐 */
const applicationColumns: ReTableColumn[] = [
  { prop: "withdrawNo", label: "提现单号", minWidth: 190, showOverflowTooltip: true },
  { prop: "amount", label: "金额", slot: "amount", width: 120 },
  { prop: "bankName", label: "收款银行", minWidth: 120, showOverflowTooltip: true },
  { prop: "bankAccount", label: "银行账号", slot: "bankAccount", minWidth: 150, showOverflowTooltip: true },
  { prop: "status", label: "状态", slot: "status", width: 110 },
  { prop: "createdAt", label: "申请时间", slot: "createdAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 100, fixed: "right" },
];

const submitting = ref(false);
/** 正在取消的提现单 id：同一时刻只允许一张在途取消。 */
const cancelBusyId = ref<number | null>(null);
const form = reactive({
  amount: "",
  bankName: "",
  bankAccount: "",
  accountName: "",
  remark: "",
});

const mode = computed(() => config.value?.mode ?? "BOTH");
const withdrawable = computed(() => Number(config.value?.withdrawableBalance ?? 0));
const singleLimit = computed(() => Number(config.value?.singleLimit ?? 0));
const dailyLimit = computed(() => Number(config.value?.dailyLimit ?? 0));
const fullOnly = computed(() => mode.value === "FULL");
const showFullShortcut = computed(() => mode.value !== "CUSTOM");

const STATUS_OPTIONS = [{ label: "全部", value: "" }, ...WITHDRAW_APPROVAL_STATUSES.map(s => ({ label: s.label, value: s.value }))];

/** 金额展示：关闭「始终显示」时统一脱敏 */
function maskMoney(value: string | number | null | undefined): string {
  return amountAlwaysVisible.value ? fmtAmount(value) : "•••";
}

function statusLabel(status: string | null | undefined): string {
  return enumLabel(WITHDRAW_APPROVAL_STATUSES, status ?? "");
}

function statusTag(status: string | null | undefined): TagType {
  return WITHDRAW_APPROVAL_TAG[status ?? ""] ?? "info";
}

function fillFull(): void {
  form.amount = withdrawable.value.toFixed(2);
}

async function loadOverview(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [acc, cfg, globalCfg] = await Promise.all([
      fetchMyWallet(MERCHANT_ID),
      fetchWithdrawConfig(MERCHANT_ID),
      fetchGlobalConfig().catch(() => null),
    ]);
    account.value = acc;
    config.value = cfg;
    amountAlwaysVisible.value = globalCfg?.paymentAmountAlwaysVisible === true;
    if (fullOnly.value) {
      form.amount = withdrawable.value.toFixed(2);
    }
    loaded.value = true;
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "读取钱包信息失败";
  } finally {
    loading.value = false;
  }
}

async function loadApplications(): Promise<void> {
  appLoading.value = true;
  try {
    const page = await fetchMyWithdrawPage({
      pageNum: pageNo.value,
      pageSize: pageSize.value,
      ...(appStatus.value ? { status: appStatus.value } : {}),
    });
    applications.value = page.data ?? [];
    total.value = Number(page.total ?? 0);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载我的提现申请失败");
  } finally {
    appLoading.value = false;
  }
}

function validate(): string | null {
  const amount = Number(form.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "提现金额必须大于 0";
  if (!form.bankAccount.trim()) return "请填写银行账号";
  if (fullOnly.value && Math.abs(amount - withdrawable.value) > 0.0001) {
    return `全局配置为仅全额提现，请提取全部可提现余额 ${withdrawable.value.toFixed(2)} 元`;
  }
  if (amount > withdrawable.value) {
    return `提现金额超过可提现余额 ${withdrawable.value.toFixed(2)} 元`;
  }
  if (singleLimit.value > 0 && amount > singleLimit.value) {
    return `提现金额超过单笔限额 ${singleLimit.value.toFixed(2)} 元`;
  }
  return null;
}

async function submit(): Promise<void> {
  if (submitting.value) return;
  const error = validate();
  if (error) {
    ElMessage.warning(error);
    return;
  }
  const amount = Number(form.amount).toFixed(2);
  const tip = dailyLimit.value > 0 ? `（日累计上限 ${dailyLimit.value.toFixed(2)} 元）` : "";
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认申请提现 ${amount} 元到 ${form.bankName || "银行账户"} ${form.bankAccount}？提交后金额将从可用余额冻结，需管理员审批${tip}。`,
    "提现确认",
    "确认申请",
    "返回",
    "warning",
  );
  if (!confirmed) return;
  submitting.value = true;
  try {
    const approval = await applyWalletWithdraw({
      merchantId: MERCHANT_ID,
      amount: Number(amount),
      bankAccount: form.bankAccount.trim(),
      bankName: form.bankName.trim() || undefined,
      accountName: form.accountName.trim() || undefined,
      remark: form.remark.trim() || undefined,
    });
    form.amount = "";
    form.remark = "";
    pageNo.value = 1;
    await loadOverview();
    await loadApplications();
    ElMessage.success(`提现申请已提交：${approval?.withdrawNo ?? ""}`);
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : "提交提现申请失败");
  } finally {
    submitting.value = false;
  }
}

async function cancelApply(row: WalletWithdrawApproval): Promise<void> {
  if (cancelBusyId.value !== null) return;
  const confirmed = await confirmThen(
    appMessage.confirm,
    `确认取消提现单 ${row.withdrawNo ?? ""}（${maskMoney(row.amount)} 元）？取消后金额会解冻回可用余额。`,
    "取消提现申请",
    "确认取消",
    "返回",
    "warning",
  );
  if (!confirmed || cancelBusyId.value !== null) return;
  cancelBusyId.value = row.id;
  try {
    await cancelMyWithdraw(row.id, "用户主动取消");
    await loadOverview();
    await loadApplications();
    ElMessage.success("已取消，金额已解冻");
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : "取消提现申请失败");
  } finally {
    cancelBusyId.value = null;
  }
}

onMounted(async () => {
  await loadOverview();
  await loadApplications();
});
</script>

<template>
  <div class="pay-page pay-page--my-wallet">
    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">我的钱包</span>
        <div class="pay-toolbar-actions">
          <el-tooltip
            :content="`提现模式：${mode === 'CUSTOM' ? '自定义额度' : mode === 'FULL' ? '仅全额提现' : '自定义或全额'}`"
            :trigger="['hover', 'focus', 'click']"
          >
            <span class="pay-toolbar-tip" tabindex="0" aria-label="提现模式说明">
              提现模式：{{ mode === "CUSTOM" ? "自定义额度" : mode === "FULL" ? "仅全额提现" : "自定义或全额" }}
            </span>
          </el-tooltip>
        </div>
      </div>

      <PayTableState :bootstrapped="loaded" :error="loadError" @retry="loadOverview">
        <ReDescriptions :column="detailColumnCount" border size="small" class="pay-desc pay-desc--bordered">
          <ReDescriptionsItem label="可用余额">
            <span class="pay-amount pay-amount--in">{{ maskMoney(account?.availableBalance) }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="可提现余额">
            <span class="pay-amount">{{ maskMoney(config?.withdrawableBalance) }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="提现冻结">
            <span class="pay-amount">{{ maskMoney(account?.frozenBalance) }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="优惠券冻结（不可提现）">
            <span class="pay-amount">{{ maskMoney(config?.couponFrozenAmount) }}</span>
          </ReDescriptionsItem>
          <ReDescriptionsItem label="单笔限额">
            {{ singleLimit > 0 ? `${singleLimit.toFixed(2)} 元` : "不限" }}
          </ReDescriptionsItem>
          <ReDescriptionsItem label="日累计限额">
            {{ dailyLimit > 0 ? `${dailyLimit.toFixed(2)} 元` : "不限" }}
          </ReDescriptionsItem>
        </ReDescriptions>

        <el-form label-width="130px" class="pay-form" :disabled="submitting">
          <ReFormItem label="提现金额" required>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <ReInput
                v-model="form.amount"
                placeholder="金额（元）"
                style="width: 260px"
                :disabled="fullOnly"
                :prefix-icon-component="Money"
                prefix-icon-label="金额图标"
              />
              <ReButton
                v-if="showFullShortcut"
                size="small"
                tip="填入当前可提现余额"
                aria-label="全部提现"
                @click="fillFull"
                >全部提现</ReButton
              >
              <el-tooltip
                :content="fullOnly
                  ? '当前为仅全额提现，金额固定为可提现余额。'
                  : `可提现余额 ${withdrawable.toFixed(2)} 元；单笔上限 ${singleLimit > 0 ? singleLimit.toFixed(2) : '不限'} 元。`"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon class="pay-input-tip" tabindex="0" aria-label="提现金额说明"><InfoFilled /></el-icon
              ></el-tooltip>
            </div>
          </ReFormItem>
          <ReFormItem label="收款银行">
            <ReInput v-model="form.bankName" placeholder="银行名称（如招商银行）" style="width: 260px" />
          </ReFormItem>
          <ReFormItem label="银行账号" required>
            <ReInput v-model="form.bankAccount" placeholder="收款银行卡号" style="width: 260px" />
          </ReFormItem>
          <ReFormItem label="账户名">
            <ReInput v-model="form.accountName" placeholder="开户人姓名" style="width: 260px" />
          </ReFormItem>
          <ReFormItem label="备注">
            <ReInput v-model="form.remark" placeholder="备注（可选）" style="width: 260px" />
          </ReFormItem>
          <div class="pay-toolbar pay-form-actions">
            <ReButton type="primary" :loading="submitting" @click="submit">申请提现</ReButton>
          </div>
        </el-form>
      </PayTableState>
    </div>

    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">我的提现申请</span>
        <div class="pay-toolbar-actions">
          <ReSegmented v-model="appStatus" :options="STATUS_OPTIONS" aria-label="申请状态筛选" @change="pageNo = 1; loadApplications()" />
          <ReButton size="small" :loading="appLoading" @click="loadApplications">刷新</ReButton>
        </div>
      </div>
      <ReTable
        :data="applicationRows"
        :columns="applicationColumns"
        :loading="appLoading"
        :pagination="false"
        :toolbar="false"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 360 }"
        :settings="{ border: true, compact: true }"
        row-key="withdrawNo"
        table-id="payment-my-withdraw-applications"
        empty-text="暂无提现申请"
      >
        <template #col-amount="{ row }">{{ maskMoney((row as unknown as WalletWithdrawApproval).amount) }}</template>
        <template #col-bankAccount="{ row }">{{ (row as unknown as WalletWithdrawApproval).bankAccount ? `****${String((row as unknown as WalletWithdrawApproval).bankAccount).slice(-4)}` : "-" }}</template>
        <template #col-status="{ row }">
          <ReTag :type="statusTag((row as unknown as WalletWithdrawApproval).status)" size="small">{{ statusLabel((row as unknown as WalletWithdrawApproval).status) }}</ReTag>
        </template>
        <template #col-createdAt="{ row }">{{ fmtTime((row as unknown as WalletWithdrawApproval).createdAt) }}</template>
        <template #col-actions="{ row }">
          <ReButton
            v-if="(row as unknown as WalletWithdrawApproval).status === 'PENDING'"
            layout="square"
            type="danger"
            icon="Close"
            tip="取消申请"
            aria-label="取消申请"
            :loading="cancelBusyId === (row as unknown as WalletWithdrawApproval).id"
            :disabled="cancelBusyId !== null"
            @click="cancelApply(row as unknown as WalletWithdrawApproval)"
          />
        </template>
      </ReTable>
      <div v-if="total > pageSize" class="pay-toolbar pay-form-actions">
        <ReButton size="small" :disabled="pageNo <= 1" @click="pageNo -= 1; loadApplications()">上一页</ReButton>
        <span class="pay-toolbar-tip">{{ pageNo }} / {{ Math.max(1, Math.ceil(total / pageSize)) }}</span>
        <ReButton
          size="small"
          :disabled="pageNo >= Math.ceil(total / pageSize)"
          @click="pageNo += 1; loadApplications()"
          >下一页</ReButton
        >
      </div>
    </div>
  </div>
</template>
