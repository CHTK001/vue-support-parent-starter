<!--
  支付全局配置页。

  <p>真实对接 GET/PUT /api/payment-global-config：回调地址基址、回跳地址、
  回调路径模板、支付页自动刷新秒数、优惠券抵扣可提现开关、备注。
  读取与保存均为后端契约端点，成功后回显服务端返回的最新配置。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";
import {
  type PaymentGlobalConfigDTO,
  type PaymentGlobalConfigVO,
  fetchGlobalConfig,
  saveGlobalConfig,
} from "../api/paymentApi";
import { fmtTime } from "./payCommon";
import { ReDivider, ReFormItem } from "@repo/ui/re-kit";

const loading = ref(false);
const saving = ref(false);
const updatedAt = ref<string | null>(null);
const configKey = ref<string | null>(null);
const samplePayNotifyUrl = ref<string | null>(null);
const sampleRefundNotifyUrl = ref<string | null>(null);
const loaded = ref(false);
const BOOLEAN_OPTIONS = [
  { label: "关闭", value: false },
  { label: "开启", value: true },
];

const EMPTY_FORM = {
  paymentNotifyBaseUrl: "",
  paymentReturnUrl: "",
  paymentCallbackPathTemplate: "",
  paymentAutoRefreshSeconds: 5,
  couponDeductWithdrawable: false,
  paymentAmountAlwaysVisible: false,
  remark: "",
};

const form = reactive({ ...EMPTY_FORM });

/** 后端当前值（脏检查与「撤销改动」都以它为基准） */
const baseline = ref({ ...EMPTY_FORM });

function snapshotToForm(source: {
  paymentNotifyBaseUrl: string;
  paymentReturnUrl: string;
  paymentCallbackPathTemplate: string;
  paymentAutoRefreshSeconds: number;
  couponDeductWithdrawable: boolean;
  paymentAmountAlwaysVisible: boolean;
  remark: string;
}): void {
  form.paymentNotifyBaseUrl = source.paymentNotifyBaseUrl;
  form.paymentReturnUrl = source.paymentReturnUrl;
  form.paymentCallbackPathTemplate = source.paymentCallbackPathTemplate;
  form.paymentAutoRefreshSeconds = source.paymentAutoRefreshSeconds;
  form.couponDeductWithdrawable = source.couponDeductWithdrawable;
  form.paymentAmountAlwaysVisible = source.paymentAmountAlwaysVisible;
  form.remark = source.remark;
}

const dirty = computed(
  () =>
    form.paymentNotifyBaseUrl !== baseline.value.paymentNotifyBaseUrl ||
    form.paymentReturnUrl !== baseline.value.paymentReturnUrl ||
    form.paymentCallbackPathTemplate !==
      baseline.value.paymentCallbackPathTemplate ||
    form.paymentAutoRefreshSeconds !==
      baseline.value.paymentAutoRefreshSeconds ||
    form.couponDeductWithdrawable !== baseline.value.couponDeductWithdrawable ||
    form.paymentAmountAlwaysVisible !== baseline.value.paymentAmountAlwaysVisible ||
    form.remark !== baseline.value.remark,
);

async function load(): Promise<void> {
  loading.value = true;
  loaded.value = false;
  try {
    const cfg: PaymentGlobalConfigVO = await fetchGlobalConfig();
    configKey.value = cfg.configKey;
    const next = {
      paymentNotifyBaseUrl: cfg.paymentNotifyBaseUrl ?? "",
      paymentReturnUrl: cfg.paymentReturnUrl ?? "",
      paymentCallbackPathTemplate: cfg.paymentCallbackPathTemplate ?? "",
      paymentAutoRefreshSeconds: cfg.paymentAutoRefreshSeconds ?? 5,
      couponDeductWithdrawable: cfg.couponDeductWithdrawable ?? false,
      paymentAmountAlwaysVisible: cfg.paymentAmountAlwaysVisible ?? false,
      remark: cfg.remark ?? "",
    };
    baseline.value = { ...next };
    snapshotToForm(next);
    samplePayNotifyUrl.value = cfg.paymentSamplePayNotifyUrl;
    sampleRefundNotifyUrl.value = cfg.paymentSampleRefundNotifyUrl;
    updatedAt.value = cfg.updatedAt;
    loaded.value = true;
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "读取支付配置失败",
    );
  } finally {
    loading.value = false;
  }
}

/** 撤销未保存改动：回到后端当前值 */
function revertToBackend(): void {
  if (!dirty.value) {
    ElMessage.info("当前表单与后端一致，无需撤销");
    return;
  }
  snapshotToForm(baseline.value);
  ElMessage.success("已撤销未保存的改动，表单回到后端当前值");
}

/** 重新读取（有未保存改动时二次确认，避免误丢输入） */
async function reloadWithConfirm(): Promise<void> {
  if (dirty.value) {
    try {
      await ElMessageBox.confirm(
        "当前表单有未保存的改动，重新读取会丢弃这些改动，确认继续？",
        "重新读取支付配置",
        { type: "warning" },
      );
    } catch {
      return; // 用户取消
    }
  }
  await load();
}

async function copyText(text: string | null, label: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success(`${label}已复制`);
  } catch {
    ElMessage.warning("浏览器不允许访问剪贴板，请手动选择复制");
  }
}

async function submit(): Promise<void> {
  if (!loaded.value || loading.value || saving.value) return;
  if (!form.paymentNotifyBaseUrl.trim()) {
    ElMessage.warning("请填写支付回调地址基址");
    return;
  }
  saving.value = true;
  try {
    const body: PaymentGlobalConfigDTO = {
      paymentNotifyBaseUrl: form.paymentNotifyBaseUrl.trim(),
      paymentReturnUrl: form.paymentReturnUrl.trim() || undefined,
      paymentCallbackPathTemplate:
        form.paymentCallbackPathTemplate.trim() || undefined,
      paymentAutoRefreshSeconds: form.paymentAutoRefreshSeconds,
      couponDeductWithdrawable: form.couponDeductWithdrawable,
      paymentAmountAlwaysVisible: form.paymentAmountAlwaysVisible,
      remark: form.remark.trim() || undefined,
    };
    await saveGlobalConfig(body);
    ElMessage.success("支付配置已保存");
    await load();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "保存支付配置失败",
    );
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="pay-page pay-page--config">
    <div class="pay-card pay-card--config" :aria-busy="loading">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付配置</span>
        <span v-if="updatedAt" class="pay-toolbar-tip"
          >最近更新：{{ fmtTime(updatedAt) }}</span
        >
      </div>

      <el-form
        label-width="220px"
        class="pay-form pay-global-form"
        :disabled="loading || saving || !loaded"
        @submit.prevent="submit"
      >
        <ReDivider content-position="left">回调地址</ReDivider>
        <ReFormItem label="配置键">
          <span class="pay-no">{{ configKey ?? "-" }}</span>
        </ReFormItem>
        <ReFormItem label="支付回调地址基址" required>
          <el-input
            v-model="form.paymentNotifyBaseUrl"
            placeholder="例如 https://pay.example.com"
          >
            <template #suffix
              ><el-tooltip
                content="填写支付平台可访问的完整 HTTPS 地址，例如 https://pay.example.com。商户默认通知地址填写 /hooks/pay 时，会拼接成 https://pay.example.com/hooks/pay。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="回调基址说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="支付回跳地址">
          <el-input
            v-model="form.paymentReturnUrl"
            placeholder="支付完成后浏览器回跳地址"
          >
            <template #suffix
              ><el-tooltip
                content="填写完整浏览器地址。本字段保存为支付配置；当前订单创建链路依次读取订单请求、渠道和商户回跳地址，未读取此全局值。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="全局回跳地址说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="回调路径模板">
          <el-input
            v-model="form.paymentCallbackPathTemplate"
            placeholder="回调路径模板配置"
          >
            <template #suffix
              ><el-tooltip
                content="当前支付通知解析器使用固定路径 /api/notify/{平台}/pay/{订单号}/{商户ID}，未读取本模板。请勿依赖占位符替换；示例地址以服务端回读为准。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="回调路径模板说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReDivider content-position="left">支付体验与提现规则</ReDivider>
        <ReFormItem label="支付页自动刷新间隔（秒）">
          <el-input-number
            v-model="form.paymentAutoRefreshSeconds"
            placeholder="请输入秒数"
            :min="1"
            :max="600"
            style="width: 160px"
          />
        </ReFormItem>
        <ReFormItem label="优惠券抵扣金额可提现">
          <ReSegmented
            v-model="form.couponDeductWithdrawable"
            :options="BOOLEAN_OPTIONS"
            aria-label="优惠券抵扣金额可提现"
          />
          <el-tooltip
            content="开启后，订单中由优惠券抵扣的部分也计入可提现余额。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="优惠券抵扣提现规则说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReFormItem label="金额是否始终显示">
          <ReSegmented
            v-model="form.paymentAmountAlwaysVisible"
            :options="BOOLEAN_OPTIONS"
            aria-label="金额是否始终显示"
          />
          <el-tooltip
            content="开启后所有页面始终显示金额，隐藏图标不再生效；关闭时可使用眼睛图标切换显隐。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="金额显示规则说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReDivider content-position="left">维护信息</ReDivider>
        <ReFormItem label="备注">
          <el-input
            v-model="form.remark"
            type="textarea"
            :rows="2"
            placeholder="备注"
          />
        </ReFormItem>

        <ReFormItem v-if="samplePayNotifyUrl" label="支付回调示例地址">
          <span class="pay-no">{{ samplePayNotifyUrl }}</span>
          <ReButton
            layout="square"
            icon="CopyDocument"
            aria-label="复制支付回调地址"
            tip="复制支付回调地址"
            @click="copyText(samplePayNotifyUrl, '支付回调地址')"
          />
        </ReFormItem>
        <ReFormItem v-if="sampleRefundNotifyUrl" label="退款回调示例地址">
          <span class="pay-no">{{ sampleRefundNotifyUrl }}</span>
          <ReButton
            layout="square"
            icon="CopyDocument"
            aria-label="复制退款回调地址"
            tip="复制退款回调地址"
            @click="copyText(sampleRefundNotifyUrl, '退款回调地址')"
          />
        </ReFormItem>
      </el-form>

      <div class="pay-toolbar pay-form-actions">
        <ReButton
          type="primary"
          :loading="saving"
          :disabled="loading || !loaded"
          @click="submit"
          >保存配置</ReButton
        >
        <ReButton :disabled="loading || !dirty" @click="revertToBackend"
          >撤销改动</ReButton
        >
        <ReButton :disabled="loading" @click="reloadWithConfirm"
          >重新读取</ReButton
        >
        <span v-if="dirty" class="pay-form-tip">有未保存的改动</span>
      </div>
    </div>
  </div>
</template>
