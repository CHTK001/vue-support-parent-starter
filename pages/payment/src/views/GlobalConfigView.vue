<!--
  支付全局配置页。

  <p>真实对接 GET/PUT /api/payment-global-config：回调地址基址、回跳地址、
  回调路径模板、支付页自动刷新秒数、优惠券抵扣可提现开关、备注。
  读取与保存均为后端契约端点，成功后回显服务端返回的最新配置。</p>
-->
<script setup lang="ts">
import { ElMessage } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import {
  type PaymentGlobalConfigDTO,
  type PaymentGlobalConfigVO,
  fetchGlobalConfig,
  saveGlobalConfig,
} from "../api/paymentApi";
import { fmtTime } from "./payCommon";

const loading = ref(false);
const saving = ref(false);
const updatedAt = ref<string | null>(null);
const configKey = ref<string | null>(null);
const samplePayNotifyUrl = ref<string | null>(null);
const sampleRefundNotifyUrl = ref<string | null>(null);

const form = reactive({
  paymentNotifyBaseUrl: "",
  paymentReturnUrl: "",
  paymentCallbackPathTemplate: "",
  paymentAutoRefreshSeconds: 5,
  couponDeductWithdrawable: false,
  remark: "",
});

async function load(): Promise<void> {
  loading.value = true;
  try {
    const cfg: PaymentGlobalConfigVO = await fetchGlobalConfig();
    configKey.value = cfg.configKey;
    form.paymentNotifyBaseUrl = cfg.paymentNotifyBaseUrl ?? "";
    form.paymentReturnUrl = cfg.paymentReturnUrl ?? "";
    form.paymentCallbackPathTemplate = cfg.paymentCallbackPathTemplate ?? "";
    form.paymentAutoRefreshSeconds = cfg.paymentAutoRefreshSeconds ?? 5;
    form.couponDeductWithdrawable = cfg.couponDeductWithdrawable ?? false;
    form.remark = cfg.remark ?? "";
    samplePayNotifyUrl.value = cfg.paymentSamplePayNotifyUrl;
    sampleRefundNotifyUrl.value = cfg.paymentSampleRefundNotifyUrl;
    updatedAt.value = cfg.updatedAt;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "读取全局配置失败");
  } finally {
    loading.value = false;
  }
}

async function submit(): Promise<void> {
  if (!form.paymentNotifyBaseUrl.trim()) {
    ElMessage.warning("请填写支付回调地址基址");
    return;
  }
  saving.value = true;
  try {
    const body: PaymentGlobalConfigDTO = {
      paymentNotifyBaseUrl: form.paymentNotifyBaseUrl.trim(),
      paymentReturnUrl: form.paymentReturnUrl.trim() || undefined,
      paymentCallbackPathTemplate: form.paymentCallbackPathTemplate.trim() || undefined,
      paymentAutoRefreshSeconds: form.paymentAutoRefreshSeconds,
      couponDeductWithdrawable: form.couponDeductWithdrawable,
      remark: form.remark.trim() || undefined,
    };
    await saveGlobalConfig(body);
    ElMessage.success("全局配置已保存");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存全局配置失败");
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="pay-page">
    <div class="pay-card" v-loading="loading">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">支付全局配置</span>
        <span v-if="updatedAt" class="pay-toolbar-tip">最近更新：{{ fmtTime(updatedAt) }}</span>
      </div>

      <el-form label-width="220px" class="pay-form" @submit.prevent>
        <el-form-item label="配置键">
          <span class="pay-no">{{ configKey ?? "-" }}</span>
        </el-form-item>
        <el-form-item label="支付回调地址基址" required>
          <el-input
            v-model="form.paymentNotifyBaseUrl"
            placeholder="例如 https://pay.example.com"
            style="width: 420px"
          />
          <div class="pay-form-tip">异步回调通知的基址，后端按其拼接各渠道回调地址</div>
        </el-form-item>
        <el-form-item label="支付回跳地址">
          <el-input
            v-model="form.paymentReturnUrl"
            placeholder="支付完成后浏览器回跳地址"
            style="width: 420px"
          />
        </el-form-item>
        <el-form-item label="回调路径模板">
          <el-input
            v-model="form.paymentCallbackPathTemplate"
            placeholder="例如 /api/payment/notify/{channel}"
            style="width: 420px"
          />
          <div class="pay-form-tip">{channel} 等占位符由后端渲染</div>
        </el-form-item>
        <el-form-item label="支付页自动刷新间隔（秒）">
          <el-input-number v-model="form.paymentAutoRefreshSeconds" :min="1" :max="600" style="width: 160px" />
        </el-form-item>
        <el-form-item label="优惠券抵扣金额可提现">
          <el-switch v-model="form.couponDeductWithdrawable" />
          <span class="pay-form-tip" style="margin-left: 12px">
            开启后，订单中由优惠券抵扣的部分也计入可提现余额
          </span>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" placeholder="备注" style="width: 420px" />
        </el-form-item>

        <el-form-item v-if="samplePayNotifyUrl" label="支付回调示例地址">
          <span class="pay-no">{{ samplePayNotifyUrl }}</span>
        </el-form-item>
        <el-form-item v-if="sampleRefundNotifyUrl" label="退款回调示例地址">
          <span class="pay-no">{{ sampleRefundNotifyUrl }}</span>
        </el-form-item>
      </el-form>

      <div class="pay-toolbar" style="margin-top: 8px">
        <el-button type="primary" :loading="saving" @click="submit">保存配置</el-button>
        <el-button :disabled="loading" @click="load">重新读取</el-button>
      </div>
    </div>
  </div>
</template>
