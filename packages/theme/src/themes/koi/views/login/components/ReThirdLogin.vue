<template>
  <div v-if="providers.length || providersError" class="third-login">
    <div class="third-login__divider">
      <span class="third-login__line"></span>
      <span class="third-login__text">第三方登录</span>
      <span class="third-login__line"></span>
    </div>
    <div class="third-login__list">
      <template v-if="providersError">
        <span role="alert">第三方登录入口加载失败</span>
        <el-button text :loading="providersLoading" :disabled="disabled" @click="loadProviders">重试</el-button>
      </template>
      <template v-else>
        <el-button
          v-for="p in providers"
          :key="p"
          circle
          :title="providerLabel(p)"
          :aria-label="`${providerLabel(p)}登录`"
          :disabled="disabled || !!loadingProvider"
          class="third-login__btn"
          @click="handleLogin(p)"
        >
          <!-- 加载中只显示 spinner（不再与图标/文字同显）；平时显示平台官方品牌图标，无图形的平台回退两字缩写 -->
          <el-icon v-if="loadingProvider === p" class="is-loading" :size="16"><Loading /></el-icon>
          <svg
            v-else-if="BRAND_ICONS[p]"
            class="third-login__icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path :d="BRAND_ICONS[p] ?? ''" fill="currentColor" />
          </svg>
          <span v-else class="third-login__abbr">{{ providerAbbr(p) }}</span>
        </el-button>
      </template>
    </div>

    <!--
      微信小程序：不是整页授权跳转，而是「出小程序码 → 微信扫码 → 小程序内确认 → 换票」。
      与其它平台共用 /v2/setting/sso/providers 的开关，点开才请求出码接口。
    -->
    <el-dialog
      v-model="miniVisible"
      title="微信小程序扫码登录"
      width="360px"
      align-center
      append-to-body
      class="third-login__mini-dialog"
    >
      <div class="third-login__mini">
        <div v-if="miniLoading" class="third-login__mini-placeholder" role="status" aria-live="polite">
          <el-icon class="is-loading" :size="24"><Loading /></el-icon>
          <span>正在获取小程序码…</span>
        </div>
        <template v-else-if="miniQr?.image">
          <img class="third-login__mini-img" :src="miniQr.image" alt="微信小程序登录码" />
          <p class="third-login__mini-tip">请使用微信扫一扫，扫码后在小程序中确认登录</p>
          <el-button text size="small" :disabled="disabled || miniLoading" @click="loadMiniQr">刷新二维码</el-button>
        </template>
        <template v-else>
          <p class="third-login__mini-error" role="alert">{{ miniError }}</p>
          <el-button :disabled="disabled || miniLoading" @click="loadMiniQr">重新获取二维码</el-button>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
/**
 * 第三方登录入口（登录页底部）
 *
 * <p>来源是后端 {@code /v2/setting/sso/providers}：只有已开启的平台会出现。
 * 除微信小程序外，点击后都是「取授权 URL → 授权弹窗」；微信小程序是
 * 「出小程序码 → 轮询扫码状态 → 用 scene 一次性换票」，因为小程序没有可跳转的授权页。</p>
 */
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Loading } from "@element-plus/icons-vue";
import {
  msgError,
  getThirdPartyProviders,
  thirdLoginCode,
  wechatMiniQrCode,
  wechatMiniQrExchange,
  wechatMiniQrState,
  THIRD_PARTY_POPUP_CHANNEL_PREFIX,
  THIRD_PARTY_POPUP_CALLBACK_EVENT,
} from "@repo/core";
import type { LoginResult, WechatMiniQrCode } from "@repo/core";
import type { ThirdCallbackParams } from "@repo/core";

const props = defineProps<{ disabled?: boolean }>();

/** 平台展示名（与后端 sso 开关名语义对齐） */
const LABELS: Record<string, string> = {
  gitee: "Gitee",
  github: "GitHub",
  google: "Google",
  oidc: "OIDC",
  wechat: "微信",
  wechat_mp: "微信公众号",
  wechat_enterprise: "企业微信",
  wechat_mini: "微信小程序",
  qq: "QQ",
  alipay: "支付宝",
  dingtalk: "钉钉",
  weibo: "微博",
  baidu: "百度",
  microsoft: "微软",
  taobao: "淘宝",
  douyin: "抖音",
  feishu: "飞书",
};

/**
 * 平台官方品牌图标（单色 path 数据，viewBox 0 0 24 24，fill=currentColor）。
 * 来源：simple-icons（github/gitee/wechat/alipay/baidu/google/taobao）与
 * Remix Icon（microsoft/dingtalk/weibo/qq/douyin）；飞书/OIDC 暂无合适的
 * 单色官方图形，渲染时回退两字缩写。
 */
const ICON_WECHAT =
  "M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z";
const BRAND_ICONS: Record<string, string> = {
  github:
    "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  gitee:
    "M11.984 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.016 0zm6.09 5.333c.328 0 .593.266.592.593v1.482a.594.594 0 0 1-.593.592H9.777c-.982 0-1.778.796-1.778 1.778v5.63c0 .327.266.592.593.592h5.63c.982 0 1.778-.796 1.778-1.778v-.296a.593.593 0 0 0-.592-.593h-4.15a.592.592 0 0 1-.592-.592v-1.482a.593.593 0 0 1 .593-.592h6.815c.327 0 .593.265.593.592v3.408a4 4 0 0 1-4 4H5.926a.593.593 0 0 1-.593-.593V9.778a4.444 4.444 0 0 1 4.445-4.444h8.296Z",
  wechat: ICON_WECHAT,
  wechat_mp: ICON_WECHAT,
  wechat_enterprise: ICON_WECHAT,
  wechat_mini: ICON_WECHAT,
  qq: "M19.914 14.529a32 32 0 0 0-.676-1.886l-.91-2.246c.002-.026.013-.468.013-.696C18.34 5.86 16.508 2 12 2S5.66 5.86 5.66 9.7c0 .229.011.671.012.697l-.91 2.246a32 32 0 0 0-.675 1.886c-.86 2.737-.581 3.87-.369 3.895c.455.054 1.771-2.06 1.771-2.06c0 1.224.637 2.822 2.016 3.976c-.515.157-1.147.399-1.554.695c-.365.267-.319.54-.253.65c.289.481 4.955.307 6.303.157c1.347.15 6.014.324 6.302-.158c.066-.11.112-.382-.253-.649c-.407-.296-1.039-.538-1.555-.695c1.379-1.154 2.016-2.752 2.016-3.977c0 0 1.316 2.115 1.771 2.06c.212-.025.49-1.157-.37-3.894",
  alipay:
    "M19.695 15.07c3.426 1.158 4.203 1.22 4.203 1.22V3.846c0-2.124-1.705-3.845-3.81-3.845H3.914C1.808.001.102 1.722.102 3.846v16.31c0 2.123 1.706 3.845 3.813 3.845h16.173c2.105 0 3.81-1.722 3.81-3.845v-.157s-6.19-2.602-9.315-4.119c-2.096 2.602-4.8 4.181-7.607 4.181-4.75 0-6.361-4.19-4.112-6.949.49-.602 1.324-1.175 2.617-1.497 2.025-.502 5.247.313 8.266 1.317a16.796 16.796 0 0 0 1.341-3.302H5.781v-.952h4.799V6.975H4.77v-.953h5.81V3.591s0-.409.411-.409h2.347v2.84h5.744v.951h-5.744v1.704h4.69a19.453 19.453 0 0 1-1.986 5.06c1.424.52 2.702 1.011 3.654 1.333m-13.81-2.032c-.596.06-1.71.325-2.321.869-1.83 1.608-.735 4.55 2.968 4.55 2.151 0 4.301-1.388 5.99-3.61-2.403-1.182-4.438-2.028-6.637-1.809",
  dingtalk:
    "M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10s10-4.477 10-10S17.523 2 12 2m4.49 9.04l-.006.014c-.42.898-1.516 2.66-1.516 2.66l-.005-.012l-.32.558h1.543l-2.948 3.919l.67-2.666h-1.215l.422-1.763a17 17 0 0 0-1.223.349s-.646.378-1.862-.729c0 0-.82-.722-.344-.902c.202-.077.981-.175 1.595-.257a80 80 0 0 1 1.338-.172s-2.555.039-3.161-.057c-.606-.095-1.375-1.107-1.539-1.996c0 0-.253-.488.545-.257s4.101.9 4.101.9S8.27 9.312 7.983 8.99c-.286-.32-.841-1.754-.769-2.634c0 0 .031-.22.257-.16c0 0 3.176 1.45 5.347 2.245s4.06 1.199 3.816 2.228c-.02.087-.072.216-.144.37",
  weibo:
    "M4.278 8.592c2.773-2.77 6.004-4.033 7.219-2.816c.537.537.588 1.464.244 2.572c-.178.557.524.25.524.25c2.241-.938 4.197-.994 4.91.027c.38.542.343 1.306-.008 2.19c-.163.407.048.47.36.563c1.262.392 2.668 1.336 2.668 3.004c0 2.763-3.98 6.239-9.964 6.239c-4.565 0-9.23-2.213-9.23-5.852c0-1.902 1.204-4.102 3.277-6.177m12.133 5.742c-.237-2.391-3.382-4.039-7.023-3.677c-3.64.359-6.403 2.59-6.167 4.98c.237 2.394 3.382 4.039 7.023 3.68c3.641-.362 6.401-2.592 6.167-4.983m-10.249.104c.754-1.528 2.712-2.39 4.446-1.94c1.792.463 2.707 2.154 1.976 3.799c-.744 1.683-2.883 2.58-4.695 1.994c-1.752-.566-2.493-2.295-1.727-3.853m2.715.578c-.563-.237-1.291.008-1.64.553c-.354.547-.189 1.201.371 1.456c.568.257 1.325.013 1.676-.55c.346-.568.163-1.217-.408-1.459m1.387-.578c-.216-.084-.486.018-.613.232c-.123.214-.054.458.163.547c.219.092.501-.012.628-.231c.123-.22.044-.466-.178-.548m5.694-11.514A5.83 5.83 0 0 1 21.5 4.72a5.84 5.84 0 0 1 1.22 5.704a.84.84 0 0 1-1.06.54a.844.844 0 0 1-.542-1.062a4.142 4.142 0 0 0-4.808-5.327a.845.845 0 0 1-.353-1.65m.626 2.926a2.836 2.836 0 0 1 3.29 3.648a.725.725 0 1 1-1.378-.45a1.38 1.38 0 0 0-.287-1.357a1.4 1.4 0 0 0-1.322-.426a.723.723 0 1 1-.303-1.415",
  baidu:
    "M9.154 0C7.71 0 6.54 1.658 6.54 3.707c0 2.051 1.171 3.71 2.615 3.71 1.446 0 2.614-1.659 2.614-3.71C11.768 1.658 10.6 0 9.154 0zm7.025.594C14.86.58 13.347 2.589 13.2 3.927c-.187 1.745.25 3.487 2.179 3.735 1.933.25 3.175-1.806 3.422-3.364.252-1.555-.995-3.364-2.362-3.674a1.218 1.218 0 0 0-.261-.03zM3.582 5.535a2.811 2.811 0 0 0-.156.008c-2.118.19-2.428 3.24-2.428 3.24-.287 1.41.686 4.425 3.297 3.864 2.617-.561 2.262-3.68 2.183-4.362-.125-1.018-1.292-2.773-2.896-2.75zm16.534 1.753c-2.308 0-2.617 2.119-2.617 3.616 0 1.43.121 3.425 2.988 3.362 2.867-.063 2.553-3.238 2.553-3.988 0-.745-.62-2.99-2.924-2.99zm-8.264 2.478c-1.424.014-2.708.925-3.323 1.947-1.118 1.868-2.863 3.05-3.112 3.363-.25.309-3.61 2.116-2.864 5.42.746 3.301 3.365 3.237 3.365 3.237s1.93.19 4.171-.31c2.24-.495 4.17.123 4.17.123s5.233 1.748 6.665-1.616c1.43-3.364-.808-5.109-.808-5.109s-2.99-2.306-4.736-4.798c-1.072-1.665-2.348-2.268-3.528-2.257zm-2.234 3.84l1.542.024v8.197H7.758c-1.47-.291-2.055-1.292-2.13-1.462-.072-.173-.488-.976-.268-2.343.635-2.049 2.447-2.196 2.447-2.196h1.81zm3.964 2.39v3.881c.096.413.612.488.612.488h1.614v-4.343h1.689v5.782h-3.915c-1.517-.39-1.59-1.465-1.59-1.465v-4.317zm-5.458 1.147c-.66.197-.978.708-1.05.928-.076.22-.247.78-.1 1.269.294 1.095 1.248 1.144 1.248 1.144h1.37v-3.34z",
  microsoft:
    "M11.501 3v8.5h-8.5V3zm0 18h-8.5v-8.5h8.5zm1-18h8.5v8.5h-8.5zm8.5 9.5V21h-8.5v-8.5z",
  google:
    "M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z",
  taobao:
    "M21.3099 9.9008c.5285 0 .9584.4284.9584.9589 0 .5276-.4299.958-.9584.958-.5276 0-.9585-.4304-.9585-.958 0-.5305.4309-.959.9585-.959zm2.3899 3.0462h-10.408v-.9595h4.15V9.7591h-2.8869v-.768h2.8868v-.9234h-2.508v.2034h-1.6418V5.3733h1.6418v.3497c.4945-.0607 1.463-.1814 2.5175-.2956v-.8257h1.8522v.6408c.9249-.0807 1.753-.1312 2.211-.1112 1.489.0716 2.4449.2816 2.485 1.273.0356.989-1.4244 1.9043-1.4244 1.9043l-.4509-.4338v.1929h-2.8116v.9233h3.229v.768h-3.229v2.2285h4.3873v.9595zM21.5259 7.299l-.0115-.0115s1.3722-.7595.3427-1.272c-.8633-.43-5.5346.3056-6.9234.6257v.6578h6.5922zM1.8822 6.4166c.5515 0 .9985-.449.9985-1 0-.5531-.447-.9995-.9985-.9995a.9984.9984 0 00-1.001.9995c0 .551.4463 1 1.001 1zm3.4094-.8596c.252-.4364.3717-.7195.3717-.7195l-1.466-.4123S3.6068 6.3546 2.5527 7.253c0 0 1.0195.5897 1.0095.5732a9.6444 9.6444 0 00.782-.8793c.2345-.1017.4585-.198.6794-.2876-.2715.487-.7094 1.219-1.1478 1.6809l.6178.5385s.4198-.4033.8792-.8907h.5246v.8993H3.8557v.7204h2.0416v1.7235c-.025 0-.0521 0-.0782-.002-.224-.0106-.5751-.0476-.7124-.265-.1678-.2636-.044-.7496-.0346-1.0457H3.6608l-.0496.026s-.517 2.3142 1.489 2.2621c1.8793.0521 2.9544-.523 3.4725-.9178l.2064.7645 1.1583-.4825-.785-1.9183-.941.292.1764.6574c-.2415.1809-.518.3157-.8187.4134V9.6076h1.995v-.7204h-1.995v-.8993h2.003v-.72h-3.557c.2565-.3111.4589-.5982.5095-.78L5.9058 6.32c2.6603-.9519 4.1408-.7886 4.1278.773v4.1128s.1568 1.4124-1.461 1.3107l-.8757-.188-.207.8307s3.7822 1.0812 4.0913-1.8246c.3096-2.9058-.0767-4.7576-.0767-4.7576s-.3451-2.6824-6.213-1.02zM.0582 12.1534l1.5867.9905c1.0967-2.3813 1.0265-2.0657 1.302-2.92.2832-.8737.3453-1.54-.1362-2.023-.6172-.6197-.6844-.6773-1.6017-1.3582L.5487 7.8562l1.2164.7576s.8141.4153.4274 1.1903c-.3617.7375-2.1343 2.3493-2.1343 2.3493zm19.94 6.8484s-.0186.523-.6704.523c-.5892 0-.6363-.4113-.6363-.4113-.2485.2996-.6207.4549-1.0696.4549-.7606 0-1.2961-.5135-1.2961-1.2896 0-.786.5576-1.28 1.3983-1.28.3832 0 .725.1462.9258.4037.0066-.0706.0136-.1362.0136-.1968 0-.5622-.3092-.8127-1.01-.8127-.3382 0-.6659.0486-1.0136.1408.1107-.219.1924-.3793.2971-.4574.1202-.0972.4294-.1408.9419-.1408 1.269 0 1.742.4259 1.742 1.4279v1.2024c0 .3161.033.4359.3772.4359zm-1.3272-.745c0-.4815-.2555-.747-.6378-.747-.4043 0-.6668.2825-.6668.7595 0 .467.2775.7615.6533.7615.3882 0 .6513-.275.6513-.774zm5.2706-.501c0 1.1528-.6924 1.8271-1.7786 1.8271-1.0957 0-1.7766-.6743-1.7766-1.8271 0-1.1584.6809-1.8252 1.7766-1.8252 1.0862 0 1.7786.6719 1.7786 1.8252zm-1.0867 0c0-.8693-.237-1.2997-.692-1.2997-.4734 0-.6938.4304-.6938 1.2997 0 .8662.2204 1.299.6939 1.299.467 0 .6919-.4328.6919-1.299zm-7.1313-.0441c0 1.1703-.6534 1.8567-1.5767 1.8567-.4233 0-.8056-.1633-1.0466-.47 0 0-.1082.4264-.6618.4264-.6884 0-.6644-.523-.6644-.523.3868.0165.3758-.2145.3758-.436v-2.8862c0-.3552-.0742-.4795-.4269-.4865.0136-.1072.0777-.5376.6789-.5376.8156 0 .7615.9149.7615.9149v.786c.229-.268.5516-.3942.9905-.3942.9624 0 1.5697.6447 1.5697 1.7495zm-1.0937.0806c0-.8983-.2716-1.3557-.7616-1.3557-.4393 0-.74.3968-.74 1.1047v.3602c0 .7205.3152 1.1168.7631 1.1168.477 0 .7385-.4134.7385-1.226zm-3.2425-.0365c0 1.1528-.688 1.8271-1.7806 1.8271-1.0937 0-1.7726-.6743-1.7726-1.8271 0-1.1584.6789-1.8252 1.7726-1.8252 1.0927 0 1.7806.6719 1.7806 1.8252zm-1.0832 0c0-.8693-.236-1.2997-.6974-1.2997-.467 0-.6874.4304-.6874 1.2997 0 .8662.2205 1.299.6874 1.299.469 0 .6974-.4328.6974-1.299zm-5.9895-2.716c-.268.0782-.7901.0972-1.5516.0972-.925 0-1.5391-.039-1.8543-.039-.5195 0-.7254.1342-.9088.6592.3006-.1017.6729-.1087 1.1353-.1087.3512 0 .4108.0431.4108.2941V18.846c0 .2821.1178.6789.7255.6789.7104 0 .8346-.526.8346-.526-.3552-.007-.4248-.1313-.4248-.4865V15.952c0-.2675.1012-.2795.471-.2795.1252 0 .2094.007.2605.007.545 0 .6883-.1047.9018-.6398zm3.1303 3.962s-.018.523-.6664.523c-.556 0-.6403-.4113-.6403-.4113-.248.2996-.6207.4549-1.0656.4549-.7655 0-1.2996-.5135-1.2996-1.2896 0-.786.557-1.28 1.3993-1.28.3843 0 .7274.1462.9258.4037.0036-.0706.0106-.1362.0106-.1968 0-.5622-.3051-.8127-1.007-.8127-.3382 0-.6669.0486-1.015.1408.1131-.219.1923-.3793.2945-.4574.1293-.0972.4329-.1408.9469-.1408 1.265 0 1.746.4259 1.746 1.4279v1.2024c0 .3161.0276.4359.3708.4359zm-1.3262-.745c0-.4815-.2555-.747-.6378-.747-.4013 0-.6668.2825-.6668.7595 0 .467.279.7615.6513.7615.3893 0 .6533-.275.6533-.774z",
  douyin:
    "M16 8.245V15.5a6.5 6.5 0 1 1-5-6.326v3.163a3.5 3.5 0 1 0 2 3.163V2h3a5 5 0 0 0 5 5v3a7.97 7.97 0 0 1-5-1.755",
};

/** 走扫码面板而不是整页跳转的平台 */
const WECHAT_MINI = "wechat_mini";

/** 扫码状态轮询间隔（毫秒）：2s 足够及时，也不至于把服务端打满 */
const MINI_POLL_INTERVAL = 2000;

const providers = ref<string[]>([]);
const loadingProvider = ref("");
const providersLoading = ref(false);
const providersError = ref(false);

interface PopupSession {
  popup: Window;
  timer: number;
  channel: BroadcastChannel | null;
}

interface PopupCallbackMessage {
  type: typeof THIRD_PARTY_POPUP_CALLBACK_EVENT;
  popupId: string;
  callback: Pick<ThirdCallbackParams, "redirectParam" | "bindToken" | "thirdMsg" | "redirect">;
}

const popupSessions = new Map<string, PopupSession>();

const miniVisible = ref(false);
const miniLoading = ref(false);
/** 出码失败/过期时的提示文案（为空时面板不显示错误） */
const miniError = ref("");
const miniQr = ref<WechatMiniQrCode | null>(null);
let miniTimer: ReturnType<typeof setInterval> | undefined;
let miniExpiryTimer: ReturnType<typeof setTimeout> | undefined;
/** 轮询按二维码代次互斥，旧码的请求不能阻塞新码轮询。 */
let miniPollingGeneration: number | null = null;
let miniPollFailures = 0;

let miniGeneration = 0;
let disposed = false;

const emit = defineEmits<{
  (event: "callback", params: PopupCallbackMessage["callback"]): void;
  (event: "result", result: LoginResult): void;
}>();

function providerLabel(p: string): string {
  return LABELS[p] ?? p;
}

function providerAbbr(p: string): string {
  const label = LABELS[p] ?? p;
  return label.slice(0, 2);
}

async function loadProviders(): Promise<void> {
  if (disposed || providersLoading.value) return;
  providersLoading.value = true;
  try {
    const res = await getThirdPartyProviders();
    if (disposed) return;
    const data = (res as unknown as { data?: unknown })?.data ?? (res as unknown as string[]);
    if (!Array.isArray(data) || data.some((item) => typeof item !== "string")) throw new Error("登录入口响应无效");
    providers.value = data as string[];
    providersError.value = false;
  } catch {
    if (disposed) return;
    providers.value = [];
    providersError.value = true;
  } finally {
    if (!disposed) providersLoading.value = false;
  }
}

/** 停掉扫码轮询（关面板 / 换码 / 过期 / 组件卸载都要调） */
function stopMiniPolling(): void {
  if (miniTimer) {
    clearInterval(miniTimer);
    miniTimer = undefined;
  }
  if (miniExpiryTimer) {
    clearTimeout(miniExpiryTimer);
    miniExpiryTimer = undefined;
  }
}

/** 关闭面板时复位，避免下次打开看到上一张已失效的码 */
function closeMiniLogin(): void {
  miniGeneration++;
  miniPollingGeneration = null;
  miniPollFailures = 0;
  stopMiniPolling();
  miniQr.value = null;
  miniError.value = "";
  miniLoading.value = false;
}

watch(miniVisible, (visible) => { if (!visible) closeMiniLogin(); }, { flush: "sync" });
watch(() => props.disabled, (disabled) => {
  if (disabled) {
    miniVisible.value = false;
    clearPopupSessions();
  }
});

function miniCurrent(generation: number): boolean {
  return !disposed && miniVisible.value && generation === miniGeneration && !props.disabled;
}

/**
 * 用 scene 一次性换票。
 *
 * @param scene 小程序码场景值
 */
async function exchangeMini(scene: string, generation: number): Promise<void> {
  miniQr.value = null;
  try {
    miniLoading.value = true;
    const res = await wechatMiniQrExchange(scene);
    if (!miniCurrent(generation)) return;
    const result = res?.data;
    if (!result?.accessToken && !result?.secondFactor && !result?.bindToken) {
      miniError.value = res?.msg || "小程序登录失败，请刷新二维码重试";
      return;
    }
    miniVisible.value = false;
    emit("result", result);
  } catch (e) {
    if (miniCurrent(generation)) miniError.value = (e as Error)?.message || "小程序登录失败，请重试";
  } finally {
    if (miniCurrent(generation)) miniLoading.value = false;
  }
}

/**
 * 轮询扫码状态。
 *
 * @param scene         场景值
 * @param deadline      二维码本地过期时间（毫秒）
 */
function startMiniPolling(scene: string, deadline: number, generation: number): void {
  stopMiniPolling();
  miniPollFailures = 0;
  const expire = () => {
    if (!miniCurrent(generation)) return;
    stopMiniPolling();
    miniGeneration++;
    miniPollingGeneration = null;
    miniQr.value = null;
    miniError.value = "二维码已过期，请刷新后重新扫码";
  };
  miniExpiryTimer = setTimeout(expire, Math.max(0, deadline - Date.now()));
  miniTimer = setInterval(async () => {
    if (miniPollingGeneration === generation || !miniCurrent(generation)) return;
    miniPollingGeneration = generation;
    try {
      if (Date.now() >= deadline) {
        expire();
        return;
      }
      const res = await wechatMiniQrState(scene);
      if (!miniCurrent(generation)) return;
      if (Date.now() >= deadline) {
        expire();
        return;
      }
      const status = res?.data?.status;
      if (status === "CONFIRMED") {
        stopMiniPolling();
        await exchangeMini(scene, generation);
      } else if (status === "EXPIRED") {
        stopMiniPolling();
        miniQr.value = null;
        miniError.value = "二维码已过期，请刷新后重新扫码";
      } else if (status !== "WAITING" && status !== "SCANNED") {
        stopMiniPolling();
        miniQr.value = null;
        miniError.value = "扫码状态暂不可用，请重新获取二维码";
      } else {
        miniPollFailures = 0;
      }
    } catch {
      if (!miniCurrent(generation)) return;
      miniPollFailures++;
      if (miniPollFailures >= 3) {
        stopMiniPolling();
        miniQr.value = null;
        miniError.value = "扫码状态连续获取失败，请重新获取二维码";
      }
    } finally {
      if (miniPollingGeneration === generation) miniPollingGeneration = null;
    }
  }, MINI_POLL_INTERVAL);
}

/** 取小程序码并开始轮询 */
async function loadMiniQr(): Promise<void> {
  if (props.disabled || disposed || !miniVisible.value || miniLoading.value) return;
  const generation = ++miniGeneration;
  const requestedAt = Date.now();
  stopMiniPolling();
  miniQr.value = null;
  miniError.value = "";
  miniLoading.value = true;
  try {
    const res = await wechatMiniQrCode();
    if (!miniCurrent(generation)) return;
    const data = res?.data;
    if (!data?.image || !data?.scene || !Number.isFinite(data.expireSeconds) || data.expireSeconds <= 0) {
      // 未配置小程序 AppID/Secret 时后端在这里给可读文案
      miniError.value = res?.msg || "小程序登录暂不可用，请联系管理员";
      return;
    }
    const deadline = requestedAt + data.expireSeconds * 1000;
    if (!Number.isSafeInteger(deadline) || deadline <= Date.now() || deadline - Date.now() > 2_147_483_647) {
      miniError.value = "二维码有效期无效或已过期，请重新获取";
      return;
    }
    miniQr.value = data;
    startMiniPolling(data.scene, deadline, generation);
  } catch (e) {
    if (miniCurrent(generation)) miniError.value = (e as Error)?.message || "获取小程序码失败，请稍后重试";
  } finally {
    if (miniCurrent(generation)) miniLoading.value = false;
  }
}

/** 打开小程序扫码面板 */
async function openMiniLogin(): Promise<void> {
  if (props.disabled || disposed || miniVisible.value) return;
  miniVisible.value = true;
  await loadMiniQr();
}

/** 授权弹窗回传；BroadcastChannel 保证同源，流程 ID 隔离并发授权窗口。 */
function acceptPopupCallback(popupId: string, rawCallback: unknown): void {
  if (disposed || props.disabled) return;
  const session = popupSessions.get(popupId);
  if (!session || !rawCallback || typeof rawCallback !== "object") return;
  const callback = rawCallback as PopupCallbackMessage["callback"];
  if (
    typeof callback.redirectParam !== "string" ||
    typeof callback.bindToken !== "string" ||
    typeof callback.thirdMsg !== "string" ||
    typeof callback.redirect !== "string"
  ) return;

  window.clearInterval(session.timer);
  session.channel?.close();
  popupSessions.delete(popupId);
  try {
    session.popup.close();
  } catch {
    // 关闭失败不影响回调参数交还给原页面。
  }
  loadingProvider.value = "";
  emit("callback", {
    redirectParam: callback.redirectParam,
    bindToken: callback.bindToken,
    thirdMsg: callback.thirdMsg,
    redirect: callback.redirect,
  });
}

/** 兼容不支持 BroadcastChannel 的浏览器；仍校验同源、窗口引用和流程 ID。 */
function handlePopupMessage(event: MessageEvent<unknown>): void {
  if (event.origin !== window.location.origin || !event.data || typeof event.data !== "object") return;
  const data = event.data as Partial<PopupCallbackMessage>;
  if (data.type !== THIRD_PARTY_POPUP_CALLBACK_EVENT || typeof data.popupId !== "string") return;
  const session = popupSessions.get(data.popupId);
  if (!session || event.source !== session.popup) return;
  acceptPopupCallback(data.popupId, data.callback);
}

function clearPopupSessions(): void {
  for (const [popupId, session] of popupSessions) {
    window.clearInterval(session.timer);
    session.channel?.close();
    try {
      session.popup.close();
    } catch {
      // 忽略已被浏览器关闭的窗口。
    }
    popupSessions.delete(popupId);
  }
  loadingProvider.value = "";
}

function createPopupId(): string {
  try {
    if (typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  } catch {
    // HTTP 内网环境可能不开放 randomUUID；流程 ID 仅用于消息关联。
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** 取授权 URL 后在新窗口完成 OAuth，回调由同源 postMessage 交还登录页。 */
async function handleLogin(loginType: string): Promise<void> {
  if (props.disabled || disposed || loadingProvider.value) return;
  if (loginType === WECHAT_MINI) {
    await openMiniLogin();
    return;
  }
  loadingProvider.value = loginType;
  const popupId = createPopupId();
  const popup = window.open("about:blank", `third-party-oauth-${popupId}`, "popup,width=640,height=760,resizable=yes,scrollbars=yes");
  if (!popup) {
    loadingProvider.value = "";
    msgError("授权窗口被浏览器拦截，请允许此站点打开弹窗后重试");
    return;
  }
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(`${THIRD_PARTY_POPUP_CHANNEL_PREFIX}${popupId}`);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as Partial<PopupCallbackMessage> | null;
      if (data?.type === THIRD_PARTY_POPUP_CALLBACK_EVENT && data.popupId === popupId) {
        acceptPopupCallback(popupId, data.callback);
      }
    };
  } catch {
    // 旧浏览器由 window.opener 的同源 postMessage 接管回传。
  }
  const timer = window.setInterval(() => {
    if (popup.closed) {
      const session = popupSessions.get(popupId);
      if (session) {
        window.clearInterval(session.timer);
        session.channel?.close();
      }
      popupSessions.delete(popupId);
      loadingProvider.value = "";
    }
  }, 500);
  popupSessions.set(popupId, { popup, timer, channel });
  try {
    const callbackUrl = new URL(`${window.location.origin}${window.location.pathname}`);
    callbackUrl.searchParams.set("oauthPopupId", popupId);
    const callback = callbackUrl.toString();
    const res = await thirdLoginCode({ loginType, thirdType: "1", loginCode: "", callback });
    if (disposed || props.disabled || !popupSessions.has(popupId)) return;
    const url = (res as unknown as { data?: unknown })?.data ?? (res as unknown as string);
    if (typeof url === "string" && url) {
      if (!popup.closed) popup.location.assign(url);
    } else {
      window.clearInterval(timer);
      channel?.close();
      popupSessions.delete(popupId);
      popup.close();
      loadingProvider.value = "";
      msgError("第三方登录未配置或未启用，请联系管理员");
    }
  } catch (e) {
    const current = !disposed && !props.disabled && popupSessions.has(popupId);
    window.clearInterval(timer);
    channel?.close();
    popupSessions.delete(popupId);
    try {
      if (!popup.closed) popup.close();
    } catch {
      // 浏览器已关闭窗口。
    }
    if (current) {
      loadingProvider.value = "";
      msgError((e as Error)?.message || "第三方登录失败");
    }
  }
}

onBeforeUnmount(() => {
  disposed = true;
  closeMiniLogin();
  window.removeEventListener("message", handlePopupMessage);
  clearPopupSessions();
});

onMounted(() => {
  window.addEventListener("message", handlePopupMessage);
  void loadProviders();
});
</script>

<style scoped>
.third-login {
  margin-top: 16px;
}
.third-login__divider {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.third-login__line {
  flex: 1;
  height: 1px;
  background: var(--el-border-color-lighter);
}
.third-login__text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.third-login__list {
  display: flex;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}
.third-login__icon {
  display: block;
  width: 16px;
  height: 16px;
}
.third-login__abbr {
  font-size: 12px;
  font-weight: 600;
}

/* 小程序扫码面板 */
.third-login__mini {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

.third-login__mini-placeholder {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.third-login__mini-img {
  display: block;
  width: 220px;
  height: 220px;
  padding: 6px;
  background: #fff;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  object-fit: contain;
}

.third-login__mini-tip {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.third-login__mini-error {
  max-width: 280px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--el-color-danger);
  text-align: center;
}
</style>
