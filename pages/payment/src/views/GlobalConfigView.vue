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
import ReInputNumber from "@repo/ui/re-input-number";

const loading = ref(false);
const saving = ref(false);
const updatedAt = ref<string | null>(null);
const configKey = ref<string | null>(null);
const samplePayNotifyUrl = ref<string | null>(null);
const sampleRefundNotifyUrl = ref<string | null>(null);
const loaded = ref(false);
/** 后端是否已配置支付宝应用私钥（私钥本身不回传，留空即不修改） */
const alipayPrivateKeyConfigured = ref(false);
/** 支付宝公钥默认掩码显示；切换只影响展示，保存仍提交表单真实值 */
const publicKeyVisible = ref(false);
const BOOLEAN_OPTIONS = [
  { label: "关闭", value: false },
  { label: "开启", value: true },
];
const ALIPAY_ENV_OPTIONS = [
  { label: "生产网关", value: false },
  { label: "沙箱网关", value: true },
];
/** 提现模式：CUSTOM 仅自定义额度 / FULL 仅全额提现 / BOTH 两者都可 */
const WITHDRAW_MODE_OPTIONS = [
  { label: "自定义额度", value: "CUSTOM" },
  { label: "全额提现", value: "FULL" },
  { label: "两者都可", value: "BOTH" },
];

const EMPTY_ALIPAY = {
  appId: "",
  privateKey: "",
  publicKey: "",
  sandbox: false,
  serverUrl: "",
  signType: "RSA2",
  charset: "UTF-8",
  format: "json",
  connectTimeout: 10000,
  readTimeout: 30000,
  keepAliveDuration: 30000,
};

const EMPTY_FORM = {
  paymentNotifyBaseUrl: "",
  paymentReturnUrl: "",
  paymentCallbackPathTemplate: "",
  paymentAutoRefreshSeconds: 5,
  couponDeductWithdrawable: false,
  withdrawMode: "BOTH",
  withdrawSingleLimit: 50,
  withdrawDailyLimit: 200,
  memberRepeatPurchase: false,
  paymentAmountAlwaysVisible: false,
  remark: "",
  alipay: { ...EMPTY_ALIPAY },
};

const form = reactive({ ...EMPTY_FORM, alipay: { ...EMPTY_ALIPAY } });

/** 后端当前值（脏检查与「撤销改动」都以它为基准） */
const baseline = ref({ ...EMPTY_FORM, alipay: { ...EMPTY_ALIPAY } });

function snapshotToForm(source: {
  paymentNotifyBaseUrl: string;
  paymentReturnUrl: string;
  paymentCallbackPathTemplate: string;
  paymentAutoRefreshSeconds: number;
  couponDeductWithdrawable: boolean;
  withdrawMode: string;
  withdrawSingleLimit: number;
  withdrawDailyLimit: number;
  memberRepeatPurchase: boolean;
  paymentAmountAlwaysVisible: boolean;
  remark: string;
  alipay: typeof EMPTY_ALIPAY;
}): void {
  form.paymentNotifyBaseUrl = source.paymentNotifyBaseUrl;
  form.paymentReturnUrl = source.paymentReturnUrl;
  form.paymentCallbackPathTemplate = source.paymentCallbackPathTemplate;
  form.paymentAutoRefreshSeconds = source.paymentAutoRefreshSeconds;
  form.couponDeductWithdrawable = source.couponDeductWithdrawable;
  form.withdrawMode = source.withdrawMode;
  form.withdrawSingleLimit = source.withdrawSingleLimit;
  form.withdrawDailyLimit = source.withdrawDailyLimit;
  form.memberRepeatPurchase = source.memberRepeatPurchase;
  form.paymentAmountAlwaysVisible = source.paymentAmountAlwaysVisible;
  form.remark = source.remark;
  Object.assign(form.alipay, source.alipay);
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
    form.withdrawMode !== baseline.value.withdrawMode ||
    form.withdrawSingleLimit !== baseline.value.withdrawSingleLimit ||
    form.withdrawDailyLimit !== baseline.value.withdrawDailyLimit ||
    form.memberRepeatPurchase !== baseline.value.memberRepeatPurchase ||
    form.paymentAmountAlwaysVisible !== baseline.value.paymentAmountAlwaysVisible ||
    form.remark !== baseline.value.remark ||
    form.alipay.privateKey.trim() !== "" ||
    form.alipay.appId !== baseline.value.alipay.appId ||
    form.alipay.publicKey !== baseline.value.alipay.publicKey ||
    form.alipay.sandbox !== baseline.value.alipay.sandbox ||
    form.alipay.serverUrl !== baseline.value.alipay.serverUrl ||
    form.alipay.signType !== baseline.value.alipay.signType ||
    form.alipay.charset !== baseline.value.alipay.charset ||
    form.alipay.format !== baseline.value.alipay.format ||
    form.alipay.connectTimeout !== baseline.value.alipay.connectTimeout ||
    form.alipay.readTimeout !== baseline.value.alipay.readTimeout ||
    form.alipay.keepAliveDuration !== baseline.value.alipay.keepAliveDuration,
);

/** 已改字段分组清单：保存确认按此列示实际影响面，与 dirty 同源判定 */
const dirtyGroups = computed<Array<{ title: string; fields: string[] }>>(() => {
  const b = baseline.value;
  const groups: Array<{ title: string; fields: string[] }> = [
    {
      title: "回调地址",
      fields: [
        form.paymentNotifyBaseUrl !== b.paymentNotifyBaseUrl ? "支付回调地址基址" : "",
        form.paymentReturnUrl !== b.paymentReturnUrl ? "支付回跳地址" : "",
        form.paymentCallbackPathTemplate !== b.paymentCallbackPathTemplate ? "回调路径模板" : "",
      ].filter(Boolean),
    },
    {
      title: "支付体验与提现规则",
      fields: [
        form.paymentAutoRefreshSeconds !== b.paymentAutoRefreshSeconds ? "支付页自动刷新间隔" : "",
        form.couponDeductWithdrawable !== b.couponDeductWithdrawable ? "优惠券抵扣金额可提现" : "",
        form.withdrawMode !== b.withdrawMode ? "提现模式" : "",
        form.withdrawSingleLimit !== b.withdrawSingleLimit ? "单笔提现上限" : "",
        form.withdrawDailyLimit !== b.withdrawDailyLimit ? "日累计提现上限" : "",
        form.memberRepeatPurchase !== b.memberRepeatPurchase ? "会员重复购买" : "",
        form.paymentAmountAlwaysVisible !== b.paymentAmountAlwaysVisible ? "金额始终显示" : "",
        form.remark !== b.remark ? "备注" : "",
      ].filter(Boolean),
    },
    {
      title: "支付宝接入参数",
      fields: [
        form.alipay.privateKey.trim() !== "" ? "应用私钥（留空不改）" : "",
        form.alipay.appId !== b.alipay.appId ? "支付宝 APPID" : "",
        form.alipay.publicKey !== b.alipay.publicKey ? "支付宝公钥" : "",
        form.alipay.sandbox !== b.alipay.sandbox ? "网关环境" : "",
        form.alipay.serverUrl !== b.alipay.serverUrl ? "网关地址" : "",
        form.alipay.signType !== b.alipay.signType ? "签名类型" : "",
        form.alipay.charset !== b.alipay.charset ? "字符集" : "",
        form.alipay.format !== b.alipay.format ? "报文格式" : "",
        form.alipay.connectTimeout !== b.alipay.connectTimeout ? "连接超时" : "",
        form.alipay.readTimeout !== b.alipay.readTimeout ? "读取超时" : "",
        form.alipay.keepAliveDuration !== b.alipay.keepAliveDuration ? "连接保活" : "",
      ].filter(Boolean),
    },
  ];
  return groups.filter((g) => g.fields.length > 0);
});

async function load(): Promise<void> {
  loading.value = true;
  loaded.value = false;
  try {
    const cfg: PaymentGlobalConfigVO = await fetchGlobalConfig();
    configKey.value = cfg.configKey;
    const alipay = cfg.alipay;
    const next = {
      paymentNotifyBaseUrl: cfg.paymentNotifyBaseUrl ?? "",
      paymentReturnUrl: cfg.paymentReturnUrl ?? "",
      paymentCallbackPathTemplate: cfg.paymentCallbackPathTemplate ?? "",
      paymentAutoRefreshSeconds: cfg.paymentAutoRefreshSeconds ?? 5,
      couponDeductWithdrawable: cfg.couponDeductWithdrawable ?? false,
      withdrawMode: cfg.withdrawMode ?? "BOTH",
      withdrawSingleLimit: Number(cfg.withdrawSingleLimit ?? 50),
      withdrawDailyLimit: Number(cfg.withdrawDailyLimit ?? 200),
      memberRepeatPurchase: cfg.memberRepeatPurchase ?? false,
      paymentAmountAlwaysVisible: cfg.paymentAmountAlwaysVisible ?? false,
      remark: cfg.remark ?? "",
      alipay: {
        appId: alipay?.appId ?? "",
        privateKey: "",
        publicKey: alipay?.publicKey ?? "",
        sandbox: alipay?.sandbox ?? false,
        serverUrl: alipay?.serverUrl ?? "",
        signType: alipay?.signType ?? "RSA2",
        charset: alipay?.charset ?? "UTF-8",
        format: alipay?.format ?? "json",
        connectTimeout: alipay?.connectTimeout ?? 10000,
        readTimeout: alipay?.readTimeout ?? 30000,
        keepAliveDuration: alipay?.keepAliveDuration ?? 30000,
      },
    };
    baseline.value = { ...next, alipay: { ...next.alipay } };
    snapshotToForm(next);
    alipayPrivateKeyConfigured.value = alipay?.privateKeyConfigured ?? false;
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
  try {
    const detail = dirtyGroups.value.length
      ? dirtyGroups.value.map((g) => `${g.title}：${g.fields.join("、")}`).join("；")
      : "当前表单与后端一致，无字段变更";
    await ElMessageBox.confirm(
      dirtyGroups.value.length ? `本次将修改 ${detail}，并对全部渠道生效（渠道自有配置优先）。确认保存？` : `${detail}，仍按当前表单整体保存。确认保存？`,
      "确认保存支付配置",
      { type: "warning" },
    );
  } catch {
    return;
  }
  saving.value = true;
  try {
    if (form.alipay.keepAliveDuration > 60000) {
      ElMessage.warning("连接保活时长不能超过 60000 毫秒，已按上限保存");
      form.alipay.keepAliveDuration = 60000;
    }
    const body: PaymentGlobalConfigDTO = {
      paymentNotifyBaseUrl: form.paymentNotifyBaseUrl.trim(),
      paymentReturnUrl: form.paymentReturnUrl.trim() || undefined,
      paymentCallbackPathTemplate:
        form.paymentCallbackPathTemplate.trim() || undefined,
      paymentAutoRefreshSeconds: form.paymentAutoRefreshSeconds,
      couponDeductWithdrawable: form.couponDeductWithdrawable,
      withdrawMode: form.withdrawMode,
      withdrawSingleLimit: form.withdrawSingleLimit,
      withdrawDailyLimit: form.withdrawDailyLimit,
      memberRepeatPurchase: form.memberRepeatPurchase,
      paymentAmountAlwaysVisible: form.paymentAmountAlwaysVisible,
      remark: form.remark.trim() || undefined,
      alipay: {
        appId: form.alipay.appId.trim(),
        // 留空表示不修改已保存的应用私钥
        privateKey: form.alipay.privateKey.trim() || undefined,
        publicKey: form.alipay.publicKey.trim(),
        sandbox: form.alipay.sandbox,
        serverUrl: form.alipay.serverUrl.trim(),
        signType: form.alipay.signType.trim() || "RSA2",
        charset: form.alipay.charset.trim() || "UTF-8",
        format: form.alipay.format.trim() || "json",
        connectTimeout: form.alipay.connectTimeout,
        readTimeout: form.alipay.readTimeout,
        keepAliveDuration: form.alipay.keepAliveDuration,
      },
    };
    await saveGlobalConfig(body);
    await load();
    ElMessage.success("支付配置已保存");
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
        <ReFormItem label="提现模式">
          <ReSegmented
            v-model="form.withdrawMode"
            :options="WITHDRAW_MODE_OPTIONS"
            aria-label="提现模式"
          />
          <el-tooltip
            content="自定义额度：用户输入提现金额；全额提现：只能一次提完可提现余额；两者都可：默认自定义金额，界面提供「全部提现」快捷。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="提现模式说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReFormItem label="全局单笔提现上限（元）">
          <el-input-number
            v-model="form.withdrawSingleLimit"
            :min="0"
            :precision="2"
            :step="10"
            style="width: 160px"
          />
          <el-tooltip
            content="商户未配置单笔提现限额时使用该值兜底；填 0 表示不限制。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="全局单笔提现上限说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReFormItem label="全局日累计提现上限（元）">
          <el-input-number
            v-model="form.withdrawDailyLimit"
            :min="0"
            :precision="2"
            :step="50"
            style="width: 160px"
          />
          <el-tooltip
            content="商户未配置日累计提现限额时使用该值兜底；填 0 表示不限制。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="全局日累计提现上限说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReFormItem label="会员允许重复购买">
          <ReSegmented
            v-model="form.memberRepeatPurchase"
            :options="BOOLEAN_OPTIONS"
            aria-label="会员允许重复购买"
          />
          <el-tooltip
            content="关闭：用户会员未过期时不可再次购买同套餐（到期后可买）；开启：未过期再次购买按套餐时长从当前到期时刻叠加续期。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="会员重复购买说明"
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
        <ReDivider content-position="left">支付宝接入参数</ReDivider>
        <ReFormItem label="支付宝 APPID">
          <el-input
            v-model="form.alipay.appId"
            placeholder="例如 9021000162612793"
          >
            <template #suffix
              ><el-tooltip
                content="平台默认值：渠道未填写 APPID 时按此回落，渠道自己的配置始终优先。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="支付宝APPID说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="应用私钥">
          <el-input
            v-model="form.alipay.privateKey"
            type="password"
            show-password
            :placeholder="
              alipayPrivateKeyConfigured
                ? '已配置，留空表示不修改'
                : '粘贴应用私钥（RSA2 Base64）'
            "
          >
            <template #suffix
              ><el-tooltip
                content="RSA2 应用私钥（PKCS8 Base64）。服务端加密存储，读取时只回传“是否已配置”，留空即保持原值。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="支付宝应用私钥说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="支付宝公钥">
          <div class="pay-key-field">
            <el-input
              v-model="form.alipay.publicKey"
              :type="publicKeyVisible ? 'textarea' : 'password'"
              :rows="3"
              placeholder="粘贴支付宝公钥（RSA2 Base64），用于响应与异步通知验签"
            >
            <template #suffix
              ><el-tooltip
                content="开放平台「接口加签方式」里展示的支付宝公钥，与支付宝公钥模式配合使用，仅用于验签，不是应用公钥。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="支付宝公钥说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
            </el-input>
            <ReButton
              size="small"
              :tip="publicKeyVisible ? '隐藏公钥' : '显示公钥'"
              :aria-label="publicKeyVisible ? '隐藏支付宝公钥' : '显示支付宝公钥'"
              @click="publicKeyVisible = !publicKeyVisible"
              >{{ publicKeyVisible ? "隐藏" : "显示" }}</ReButton
            >
          </div>
        </ReFormItem>
        <ReFormItem label="网关环境">
          <ReSegmented
            v-model="form.alipay.sandbox"
            :options="ALIPAY_ENV_OPTIONS"
            aria-label="支付宝网关环境"
          />
          <el-tooltip
            content="渠道未声明沙箱模式时按此选择；渠道显式选择沙箱/生产时以渠道为准。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="支付宝网关环境说明"
              ><InfoFilled /></el-icon
          ></el-tooltip>
        </ReFormItem>
        <ReFormItem label="网关地址">
          <el-input
            v-model="form.alipay.serverUrl"
            placeholder="留空按网关环境自动解析"
          >
            <template #suffix
              ><el-tooltip
                content="留空时生产走 https://openapi.alipay.com/gateway.do，沙箱走 https://openapi-sandbox.dl.alipaydev.com/gateway.do。"
                :trigger="['hover', 'focus', 'click']"
                ><el-icon
                  class="pay-input-tip"
                  tabindex="0"
                  aria-label="支付宝网关地址说明"
                  ><InfoFilled /></el-icon></el-tooltip
            ></template>
          </el-input>
        </ReFormItem>
        <ReFormItem label="签名类型">
          <el-input v-model="form.alipay.signType" placeholder="RSA2" />
        </ReFormItem>
        <ReFormItem label="字符集">
          <el-input v-model="form.alipay.charset" placeholder="UTF-8" />
        </ReFormItem>
        <ReFormItem label="报文格式">
          <el-input v-model="form.alipay.format" placeholder="json" />
        </ReFormItem>
        <ReFormItem label="连接超时（毫秒）">
          <ReInputNumber
            v-model="form.alipay.connectTimeout"
            :min="1000"
            :max="60000"
            :step="1000"
            :precision="0"
            placeholder="连接超时"
          />
        </ReFormItem>
        <ReFormItem label="读取超时（毫秒）">
          <ReInputNumber
            v-model="form.alipay.readTimeout"
            :min="1000"
            :max="300000"
            :step="1000"
            :precision="0"
            placeholder="读取超时"
          />
        </ReFormItem>
        <ReFormItem label="连接保活（毫秒）">
          <ReInputNumber
            v-model="form.alipay.keepAliveDuration"
            :min="1000"
            :max="60000"
            :step="1000"
            :precision="0"
            placeholder="连接保活时长"
          />
          <el-tooltip
            content="支付宝 SDK 对连接保活时长有 60000 毫秒硬上限，超过会直接报错导致客户端创建失败。"
            :trigger="['hover', 'focus', 'click']"
            ><el-icon
              class="pay-input-tip"
              tabindex="0"
              aria-label="连接保活时长说明"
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
