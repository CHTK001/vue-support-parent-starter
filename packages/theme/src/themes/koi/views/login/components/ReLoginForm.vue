<template>
  <div class="koi-login-form" :class="formClass">
    <!-- 系统不可用（default 配置加载失败时显示） -->
    <div v-if="systemUnavailable" class="login-system-error">
      <div class="system-error-icon">
        <el-icon :size="48"><WarningFilled /></el-icon>
      </div>
      <h3 class="system-error-title">{{ $t("menu.login.systemUnavailable") }}</h3>
      <p class="system-error-desc">{{ $t("menu.login.systemUnavailableDesc") }}</p>
      <el-button type="primary" size="large" :loading="retrying" @click="retryLoadSetting">
        {{ $t("menu.login.retry") }}
      </el-button>
    </div>

    <!-- 移动端 Logo -->
    <div v-else-if="showMobileBrand" class="login-mobile-brand md:hidden">
      <div class="login-logo-wrap login-logo-wrap--mobile">
        <LiquidLogo class="login-logo" :src="resolvedLogoUrl" :alt="loginConfig.brandName" />
      </div>
      <div class="font-600 text-xl">{{ translateConfigText(loginConfig.title) }}</div>
    </div>

    <!-- 标题：默认显示；页面自带标题时传 showHeader=false 避免重复 -->
    <div v-if="!systemUnavailable && showHeader && !bindMode && !secondFactor" class="form-header text-center m-b-32px">
      <h3 class="text-24px font-700 m-b-8px text-[--el-text-color-primary]">{{ $t("menu.login.account") }}</h3>
      <p class="text-14px text-[--el-text-color-regular]">
        {{ $t("menu.login.form.loginName") }} / {{ $t("menu.login.form.password") }}
      </p>
    </div>

    <!-- 三方账号绑定视图：回调带回 bindToken（三方账号未绑定本地用户）时展示，
         用户输入本地账密核验通过后，服务端一次性完成「落绑定 + 签发登录态」 -->
    <el-form v-if="!systemUnavailable && secondFactor" class="login-form" @submit.prevent="handleSecondFactorComplete">
      <div class="form-header text-center m-b-24px">
        <h3 class="text-24px font-700 m-b-8px text-[--el-text-color-primary]">二次认证</h3>
        <p class="text-14px text-[--el-text-color-regular]" aria-live="polite">
          {{ secondFactorExpired ? "认证已过期，请返回重新登录" : `请验证已绑定${secondFactorIsEmail ? "邮箱" : "手机号"} ${secondFactor.maskedTarget}` }}
        </p>
      </div>
      <p v-if="secondFactorError" role="alert">{{ secondFactorError }}</p>
      <el-form-item>
        <div class="login-sms-code">
          <el-input ref="secondFactorInput" v-model="secondFactorCode" :aria-label="`二次认证${secondFactorIsEmail ? '邮箱' : '短信'}验证码`" autocomplete="one-time-code"
            :inputmode="secondFactorIsEmail ? 'text' : 'numeric'" :maxlength="secondFactor.codeLength"
            :placeholder="`请输入${secondFactor.codeLength}位${secondFactorIsEmail ? '邮箱验证码' : '短信验证码'}`" size="large"
            class="login-input login-sms-code__input" :disabled="secondFactorExpired || verifyingSecondFactor"
            @keydown.enter.prevent="handleSecondFactorComplete">
            <template #prefix><el-icon :size="16"><Message /></el-icon></template>
          </el-input>
          <el-button size="large" class="login-sms-code__send" :loading="sendingSecondFactor"
            :disabled="secondFactorExpired || secondFactorCountdown > 0 || verifyingSecondFactor"
            @click="handleSecondFactorSend">
            {{ secondFactorCountdown > 0 ? `${secondFactorCountdown}s` : "获取验证码" }}
          </el-button>
        </div>
      </el-form-item>
      <el-form-item class="m-b-0">
        <el-button type="primary" size="large" class="login-btn w-100%" :loading="verifyingSecondFactor"
          :disabled="secondFactorExpired || sendingSecondFactor" @click="handleSecondFactorComplete">验证并登录</el-button>
      </el-form-item>
      <div class="flex flex-justify-center m-t-12px">
        <el-button text :disabled="verifyingSecondFactor" @click="cancelSecondFactor">返回登录</el-button>
      </div>
    </el-form>

    <el-form v-else-if="!systemUnavailable && bindMode" ref="bindFormRef" :model="bindForm" :rules="bindRules" class="login-form">
      <div class="form-header text-center m-b-24px">
        <h3 class="text-24px font-700 m-b-8px text-[--el-text-color-primary]">绑定本地账号</h3>
        <p class="text-14px text-[--el-text-color-regular]">
          {{ bindPlatformLabel }} 账号尚未绑定本系统，验证本地账号密码后完成绑定并登录
        </p>
      </div>

      <!-- 三方身份回显：信息来自回调暂存的服务端凭证，仅作展示 -->
      <div class="login-bind-identity">
        <el-avatar :size="44" :src="bindInfo.avatar || undefined">
          {{ (bindInfo.nickname || bindInfo.username || "?").slice(0, 1) }}
        </el-avatar>
        <div class="login-bind-identity__meta">
          <div class="login-bind-identity__name">{{ bindInfo.nickname || bindInfo.username || "第三方账号" }}</div>
          <div class="login-bind-identity__sub">
            {{ bindPlatformLabel }}<template v-if="bindInfo.username"> · {{ bindInfo.username }}</template><template v-if="bindInfo.email"> · {{ bindInfo.email }}</template>
          </div>
        </div>
      </div>

      <el-form-item prop="username">
        <el-input
          v-model="bindForm.username"
          type="text"
          name="username"
          autocomplete="username"
          placeholder="本地账号"
          size="large"
          class="login-input"
          @keydown.enter="handleBindComplete"
        >
          <template #prefix>
            <el-icon :size="16"><User /></el-icon>
          </template>
        </el-input>
      </el-form-item>

      <el-form-item prop="password">
        <el-input
          v-model="bindForm.password"
          type="password"
          name="password"
          autocomplete="current-password"
          placeholder="本地密码"
          show-password
          size="large"
          class="login-input"
          @keydown.enter="handleBindComplete"
        >
          <template #prefix>
            <el-icon :size="16"><Lock /></el-icon>
          </template>
        </el-input>
      </el-form-item>

      <el-form-item class="m-b-0">
        <el-button
          type="primary"
          class="login-btn w-100% tracking-4px"
          size="large"
          :loading="bindLoading"
          @click="handleBindComplete"
        >
          {{ bindLoading ? "绑定中..." : "绑定并登录" }}
        </el-button>
      </el-form-item>

      <div class="flex flex-justify-center m-t-12px">
        <el-button text :disabled="bindLoading" @click="cancelBind">
          <span class="text-13px text-[--el-text-color-secondary] hover:text-[--el-color-primary] select-none transition-colors">
            返回登录
          </span>
        </el-button>
      </div>
    </el-form>

    <el-form v-else-if="!systemUnavailable" ref="loginFormRef" :model="loginForm" :rules="loginRules" class="login-form">
      <!-- 登录类型选择卡片：只在 app.yaml loginConfig.types 配了多项时出现 -->
      <ReLoginTypePicker v-if="loginTypes.length > 1" v-model="activeLoginType" :disabled="loading || sendingSmsCode || sendingEmailCode" />

      <!--
        登录方式切换：账号密码 / 短信验证码，两个入口平级。
        只在 OpenSmsLogin（login.smsLogin）与短信发信账号可用（other.smsLogin.enable）
        同时成立时出现，缺一即整块隐藏——没有可用短信通道时给出入口只会让用户白等验证码。
      -->
      <div v-if="smsLoginAvailable || emailLoginAvailable" class="login-mode-switch" role="tablist" aria-label="登录方式">
        <button
          v-for="item in availableLoginModes"
          :key="item.value"
          type="button"
          role="tab"
          class="login-mode-switch__item"
          :class="{ 'is-active': loginMode === item.value }"
          :aria-selected="loginMode === item.value"
          :disabled="loading"
          @click="switchLoginMode(item.value)"
        >
          <el-icon :size="14"><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
        </button>
      </div>

      <!-- 账号密码登录 -->
      <template v-if="loginMode === 'password'">
        <!-- 租户编码：仅当所选入口需要按编码定位租户时才显示 -->
        <el-form-item v-if="activeLoginEntry?.tenantCode" prop="tenantCode">
          <el-input
            v-model="loginForm.tenantCode"
            type="text"
            :placeholder="$t('menu.login.form.tenantCode')"
            size="large"
            class="login-input"
            clearable
            @keydown.enter="handleKoiLogin"
          >
            <template #prefix>
              <el-icon :size="16"><OfficeBuilding /></el-icon>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item prop="loginName">
          <el-input
            v-model="loginForm.loginName"
            type="text"
            name="username"
            autocomplete="username"
            :placeholder="$t('menu.login.form.loginName')"
            size="large"
            class="login-input"
            @keydown.enter="handleKoiLogin"
          >
            <template #prefix>
              <el-icon :size="16"><User /></el-icon>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item prop="password">
          <el-input
            v-model="loginForm.password"
            type="password"
            name="password"
            autocomplete="current-password"
            :placeholder="$t('menu.login.form.password')"
            show-password
            size="large"
            class="login-input"
            @keydown.enter="handleKoiLogin"
          >
            <template #prefix>
              <el-icon :size="16"><Lock /></el-icon>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item prop="securityCode" v-if="loginConfig.captcha">
          <div class="login-verify-wrap flex flex-col sm:flex-row items-start sm:items-center gap-12px w-full">
            <el-input
              v-model="loginForm.securityCode"
              type="text"
              :placeholder="$t('menu.login.form.securityCode')"
              size="large"
              class="login-input w-full sm:flex-1"
              @keydown.enter="handleKoiLogin"
            >
              <template #prefix>
                <el-icon :size="16"><Postcard /></el-icon>
              </template>
            </el-input>
            <el-tooltip
              effect="light"
              placement="top"
              :show-after="300"
            >
              <template #content>
                <el-image
                  v-if="loginForm.captchaPicture"
                  class="login-verify-tip-img block"
                  :src="loginForm.captchaPicture"
                  fit="contain"
                />
                <span v-else>{{ $t("menu.login.picture") }}</span>
              </template>
              <div
                class="login-verify-img w-100px h-40px flex-shrink-0 rounded-8px overflow-hidden cursor-pointer border-1px border-solid border-[--el-border-color-lighter]"
                @click="handleCaptcha()"
              >
                <el-image
                  v-if="loginForm.captchaPicture"
                  class="w-100px h-40px block"
                  :src="loginForm.captchaPicture"
                  fit="cover"
                />
                <div
                  v-else
                  class="login-verify-placeholder w-100px h-40px flex flex-items-center flex-justify-center bg-[--el-fill-color-light] text-[--el-color-primary]"
                >
                  <el-icon class="animate-spin"><Loading /></el-icon>
                </div>
              </div>
            </el-tooltip>
          </div>
        </el-form-item>

        <!-- OTP 动态口令弹窗（TOTP） -->
        <ReOtpDialog ref="otpDialogRef" @confirm="handleOtpConfirm" />

        <!-- 第三方人机验证（app.yaml login.thirdPartyCaptcha 配了 provider 且公开参数齐全时，
             用它替代本地滑块；未配置或参数不全时回落到下方滑块/拼图） -->
        <el-form-item v-if="thirdCaptchaEnabled">
          <ReThirdPartyCaptcha
            ref="thirdCaptchaRef"
            :config="loginConfig.thirdPartyCaptcha"
            :disabled="loading"
            @success="handleThirdCaptchaSuccess"
          />
        </el-form-item>

        <!-- 滑块验证（按 loginConfig.sliderType 渲染对应形态：simple = 普通滑动 / puzzle = 图片拼图） -->
        <el-form-item v-else-if="loginConfig.slider">
          <ReSliderVerify
            ref="sliderRef"
            :slider-type="loginConfig.sliderType || 'puzzle'"
            :disabled="loading"
            :tolerance="8"
            :puzzle="loginConfig.sliderPuzzle"
            @success="sliderPassed = true"
          />
        </el-form-item>

        <!-- 记住账号密码：勾选且登录成功后才写入本机（凭据专用存储，强制 AES），取消勾选并登录成功即清除 -->
        <el-form-item class="login-remember-item">
          <el-checkbox v-model="rememberMe" :disabled="loading">
            {{ $t("menu.login.remember") }}
          </el-checkbox>
        </el-form-item>

        <el-form-item class="m-b-0">
          <el-button
            type="primary"
            class="login-btn w-100% tracking-4px"
            size="large"
            :loading="loading"
            @click="handleKoiLogin"
          >
            {{ loading ? $t("menu.login.loading") : $t("menu.login.in") }}
          </el-button>
        </el-form-item>

        <div class="flex flex-justify-center m-t-12px" v-if="loginConfig.captcha">
          <el-button text @click="handleCaptcha()">
            <span class="text-13px text-[--el-text-color-secondary] hover:text-[--el-color-primary] select-none transition-colors">
              {{ $t("menu.login.picture") }}
            </span>
          </el-button>
        </div>
      </template>

      <!-- 短信验证码登录：手机号 + 验证码，发送走 /v2/sms/send（bizType=login） -->
      <template v-else-if="loginMode === 'sms'">
        <el-form-item>
          <el-input
            v-model="smsForm.phone"
            type="tel"
            name="phone"
            autocomplete="tel"
            maxlength="11"
            placeholder="请输入手机号"
            size="large"
            class="login-input"
            @keydown.enter="handleSmsLogin"
          >
            <template #prefix>
              <el-icon :size="16"><Iphone /></el-icon>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item>
          <div class="login-sms-code">
            <el-input
              v-model="smsForm.code"
              type="text"
              name="smsCode"
              autocomplete="one-time-code"
              :maxlength="smsCodeLength ?? 6"
              inputmode="numeric"
              placeholder="请输入短信验证码"
              size="large"
              class="login-input login-sms-code__input"
              @keydown.enter="handleSmsLogin"
            >
              <template #prefix>
                <el-icon :size="16"><Message /></el-icon>
              </template>
            </el-input>
            <el-button
              class="login-sms-code__send"
              size="large"
              :disabled="loading || smsCountdown > 0"
              :loading="sendingSmsCode"
              @click="handleSendSmsCode"
            >
              {{ smsCountdown > 0 ? `${smsCountdown}s` : "获取验证码" }}
            </el-button>
          </div>
        </el-form-item>

        <!-- 未绑定手机号验证后，由后端配置决定注册或绑定已有账号。 -->
        <div class="login-sms-hint">手机号验证后登录，未绑定时按系统设置注册或绑定已有账号</div>

        <el-form-item class="m-b-0">
          <el-button
            type="primary"
            class="login-btn w-100% tracking-4px"
            size="large"
            :loading="loading"
            @click="handleSmsLogin"
          >
            {{ loading ? $t("menu.login.loading") : $t("menu.login.in") }}
          </el-button>
        </el-form-item>
      </template>

      <!-- 邮箱验证码登录：邮箱 + 验证码，发送走 /v2/email/send（bizType=login） -->
      <template v-else-if="loginMode === 'email'">
        <el-form-item>
          <el-input
            v-model="emailForm.email"
            type="email"
            name="email"
            autocomplete="email"
            maxlength="128"
            placeholder="请输入邮箱"
            size="large"
            class="login-input"
            @keydown.enter="handleEmailLogin"
          >
            <template #prefix>
              <el-icon :size="16"><Message /></el-icon>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item>
          <div class="login-sms-code">
            <el-input
              v-model="emailForm.code"
              type="text"
              name="emailCode"
              autocomplete="one-time-code"
              :maxlength="emailCodeLength ?? 6"
              inputmode="numeric"
              placeholder="请输入邮箱验证码"
              size="large"
              class="login-input login-sms-code__input"
              @keydown.enter="handleEmailLogin"
            >
              <template #prefix>
                <el-icon :size="16"><Message /></el-icon>
              </template>
            </el-input>
            <el-button
              class="login-sms-code__send"
              size="large"
              :disabled="loading || emailCountdown > 0"
              :loading="sendingEmailCode"
              @click="handleSendEmailCode"
            >
              {{ emailCountdown > 0 ? `${emailCountdown}s` : "获取验证码" }}
            </el-button>
          </div>
        </el-form-item>

        <div class="login-sms-hint">邮箱验证后登录，未绑定时按系统设置注册或绑定已有账号</div>

        <el-form-item class="m-b-0">
          <el-button
            type="primary"
            class="login-btn w-100% tracking-4px"
            size="large"
            :loading="loading"
            @click="handleEmailLogin"
          >
            {{ loading ? $t("menu.login.loading") : $t("menu.login.in") }}
          </el-button>
        </el-form-item>
      </template>

      <!--
        短信发送前的图片拼图验证：loginConfig.smsSlider 开启时，点击「获取验证码」先弹拼图，
        拼对（ReSliderVerify success）才真正调用 /v2/sms/send 发信；同一会话通过一次后不再重复弹出。
      -->
      <el-dialog
        v-model="smsSliderVisible"
        title="安全验证"
        width="360px"
        append-to-body
        align-center
        :close-on-click-modal="false"
      >
        <div class="m-b-12px text-13px text-[--el-text-color-secondary]">拖动拼图块补全图片，验证通过后发送短信</div>
        <ReSliderVerify
          ref="smsSliderRef"
          slider-type="puzzle"
          :disabled="sendingSmsCode"
          :tolerance="8"
          :puzzle="loginConfig.sliderPuzzle"
          @success="handleSmsSliderSuccess"
        />
      </el-dialog>

      <!-- 第三方登录（与个人中心绑定面板共用 /v2/setting/sso/providers 配置源） -->
      <ReThirdLogin :disabled="loading || sendingSmsCode || sendingEmailCode" :key="activeLoginType" @callback="handlePopupThirdCallback" @result="handleMiniLoginResult" />
    </el-form>
  </div>
</template>

<script lang="ts" setup>
import { User, Lock, Postcard, WarningFilled, OfficeBuilding, Iphone, Message, Loading } from "@element-plus/icons-vue";
import { ref, reactive, toRef, computed, onMounted, onBeforeUnmount, nextTick, watch } from "vue";
import type { FormInstance, FormRules } from "element-plus";
import type { LoginTypeConfig } from "@repo/config";
import { msgWarning, msgError, msgSuccess, login, getCaptcha, thirdLoginExchange, thirdBindPending, thirdBindComplete, takeThirdCallbackParams, clearThirdCallbackSearchParams, setUserRoles, setUserPerms, refreshDefaultSetting, setActiveBaseUrl, applyActiveBaseUrl, resetActiveBaseUrl, sendSmsCode, smsLogin, sendEmailCode, emailLogin, sendSecondFactorCode, completeSecondFactor } from "@repo/core";
import type { LoginResult, SecondFactorChallenge, ThirdBindPendingInfo, ThirdCallbackParams } from "@repo/core";
import {
  readRememberedLogin,
  saveRememberedLogin,
  clearRememberedLogin,
  saveBrowserCredential,
} from "@repo/utils";
import { useRouter } from "vue-router";
import useUserStore from "@repo/pinia/modules/user";
import useAuthStore from "@repo/pinia/modules/auth";
import useKeepAliveStore from "@repo/pinia/modules/keepAlive";
import { HOME_URL, getConfig } from "@repo/config";
import { initAuthRouter, resetRouter } from "@repo/pinia";
import useTabsStore from "@repo/pinia/modules/tabs";
import { resolveAssetUrl } from "@repo/assets";
import fallbackLogoUrl from "@repo/assets/images/logo/guada-logo.png";
import { translateConfigText } from "@repo/languages";
import { useI18n } from "vue-i18n";
import ReOtpDialog from "./ReOtpDialog.vue";
import LiquidLogo from "./LiquidLogo.vue";
import ReSliderVerify from "./ReSliderVerify.vue";
import ReThirdPartyCaptcha from "./ReThirdPartyCaptcha.vue";
import { resolveThirdPartyCaptcha } from "./thirdPartyCaptcha";
import ReThirdLogin from "./ReThirdLogin.vue";
import ReLoginTypePicker from "./ReLoginTypePicker.vue";

const props = withDefaults(
  defineProps<{
    /** 是否显示移动端品牌 Logo */
    showMobileBrand?: boolean;
    /** 是否显示「账号密码登录」标题（页面自带标题时传 false，避免重复） */
    showHeader?: boolean;
    /** 样式主题额外 class */
    formClass?: string;
    /**
     * 强制登录：弹窗/宿主接管登录后的页面落点（true 时不跳走，只回报登录成功）。
     * 默认 false（在登录页正常落地：已登录自动跳首页/redirect 地址、登录后跳首页）。
     */
    forced?: boolean;
  }>(),
  {
    showHeader: true,
  },
);

const { t } = useI18n();
/** 登录成功（弹窗 / 宿主接管控制权） */
const emit = defineEmits<{ (e: "success"): void }>();
// loginConfig 跟随 getConfig().login 响应式变化；loadDefaultSetting() 后自动同步
const loginConfig = toRef(getConfig(), "login");

/** 登录类型列表（app.yaml loginConfig.types）；未配时回落为单个普通登录 */
const DEFAULT_LOGIN_TYPE: LoginTypeConfig = { type: "web", title: "普通登录", baseUrl: "" };

const loginTypes = computed<LoginTypeConfig[]>(() => {
  const list = loginConfig.value.types;
  return Array.isArray(list) && list.length ? list : [DEFAULT_LOGIN_TYPE];
});

/** 当前选中的登录类型标识；默认取数组第一项（yaml 里第一项即普通登录） */
const activeLoginType = ref<string>(loginTypes.value[0]?.type ?? DEFAULT_LOGIN_TYPE.type);

// 配置热重载后列表可能变短甚至消失：选中项已不存在时退回第一项
watch(
  () => loginTypes.value.map((item) => item.type).join(","),
  () => {
    if (!loginTypes.value.some((item) => item.type === activeLoginType.value)) {
      activeLoginType.value = loginTypes.value[0]?.type ?? DEFAULT_LOGIN_TYPE.type;
    }
  },
);

/** 当前选中的入口配置（决定是否显示租户码、登录发往哪个地址） */
const activeLoginEntry = computed<LoginTypeConfig>(
  () => loginTypes.value.find((item) => item.type === activeLoginType.value) ?? loginTypes.value[0] ?? DEFAULT_LOGIN_TYPE,
);

/**
 * 短信验证码登录是否可用（双条件）。
 *
 * <p>{@code login.smsLogin} 来自后端 {@code OpenSmsLogin} 开关；{@code other.smsLogin.enable}
 * 是后端派生的「短信发信账号是否可用」结论（{@code SmsDeliveryCapability}）。
 * 缺一即整块隐藏：只有开关、没有可用短信账号时，用户点进去也永远收不到验证码。</p>
 */
const smsLoginAvailable = computed(
  () => loginConfig.value.smsLogin === true && getConfig().other?.smsLogin?.enable === true,
);

/**
 * 邮箱验证码登录是否可用。
 *
 * <p>后端没有像短信那样派生「邮件通道可用」的显式开关（{@code SmsDeliveryCapability} 的对应物），
 * 因此这里按「有派生值就用、没有就默认开放」处理：真的没配 SMTP 时由
 * {@code /v2/email/send} 返回可读错误，比整块隐藏入口更不容易误伤。
 * </p>
 */
const emailLoginAvailable = computed(() => {
  const derived = (getConfig().other as { emailLogin?: { enable?: boolean } } | undefined)?.emailLogin?.enable;
  return derived === undefined ? true : derived === true;
});

/** 登录方式：账号密码（默认） / 短信验证码 / 邮箱验证码，三者平级 */
const loginMode = ref<"password" | "sms" | "email">("password");

/** 方式切换按钮（图标取 Element Plus 组件，避免再引一套图标依赖） */
const loginModes = [
  { value: "password" as const, label: "账号密码", icon: User },
  { value: "sms" as const, label: "短信登录", icon: Iphone },
  { value: "email" as const, label: "邮箱登录", icon: Message },
];

/** 实际展示的登录方式：短信/邮箱各自按可用性过滤，账号密码恒在 */
const availableLoginModes = computed(() =>
  loginModes.filter((item) => {
    if (item.value === "sms") return smsLoginAvailable.value;
    if (item.value === "email") return emailLoginAvailable.value;
    return true;
  }),
);

/** 手机号 / 验证码规则与后端 {@code SmsLoginRequest} 的 @Pattern 保持一致，先在本地拦一道 */
const SMS_PHONE_PATTERN = /^1[3-9]\d{9}$/;
const SMS_CODE_PATTERN = /^\d{4,6}$/;
const validCodeLength = (length: unknown): length is number =>
  typeof length === "number" && Number.isInteger(length) && length >= 4 && length <= 6;
const matchesCodeLength = (code: string, length: number | null) =>
  SMS_CODE_PATTERN.test(code) && (length === null || code.length === length);

/** 短信登录表单（不入 el-form 校验：手机号/验证码不是账号密码字段） */
const smsForm = reactive({ phone: "", code: "" });
const smsCodeLength = ref<number | null>(null);
const sendingSmsCode = ref(false);
let smsGeneration = 0;
/** 重发倒计时（秒），大于 0 时禁止再点发送 */
const smsCountdown = ref(0);
let smsCountdownTimer: ReturnType<typeof setInterval> | undefined;

/** 发送前是否需要图片拼图验证（app.yaml loginConfig.smsSlider）；接入第三方人机验证时由它接管 */
const smsSliderEnabled = computed(() => loginConfig.value.smsSlider === true && !thirdCaptchaEnabled.value);
/** 拼图弹窗开关；本次会话拼对一次后不再重复弹出 */
const smsSliderVisible = ref(false);
const smsSliderPassed = ref(false);
const smsSliderRef = ref<InstanceType<typeof ReSliderVerify>>();
/** 弹拼图时记下待发送的手机号（弹窗为模态，期间手机号不可改） */
const pendingSmsPhone = ref("");

/** 清掉倒计时（卸载 / 切回账号密码时） */
const stopSmsCountdown = () => {
  if (smsCountdownTimer) {
    clearInterval(smsCountdownTimer);
    smsCountdownTimer = undefined;
  }
};

/** 按服务端重发间隔倒计时，后台标签页恢复时也按实际时间计算。 */
const startSmsCountdown = (seconds: number) => {
  stopSmsCountdown();
  const deadline = Date.now() + seconds * 1000;
  smsCountdown.value = Math.ceil(seconds);
  smsCountdownTimer = setInterval(() => {
    smsCountdown.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (smsCountdown.value <= 0) stopSmsCountdown();
  }, 1000);
};

/** 切换登录方式：清掉另一侧的输入，避免验证码在两种方式之间串用 */
const switchLoginMode = (mode: "password" | "sms" | "email") => {
  if (loading.value || sendingSmsCode.value || sendingEmailCode.value || mode === loginMode.value) return;
  loginMode.value = mode;
  loginForm.securityCode = "";
  smsForm.code = "";
  emailForm.code = "";
  sliderPassed.value = false;
  sliderRef.value?.reset();
  resetThirdCaptcha();
};

// 短信通道不可用（配置被关掉 / 账号被停用）时强制回到账号密码，避免停在空面板上
watch(smsLoginAvailable, (available) => {
  if (!available && loginMode.value === "sms") {
    loginMode.value = "password";
    stopSmsCountdown();
  }
});

onBeforeUnmount(stopSmsCountdown);

watch(() => smsForm.phone, () => {
  smsGeneration++;
  sendingSmsCode.value = false;
  smsCodeLength.value = null;
  smsForm.code = "";
  stopSmsCountdown();
  smsCountdown.value = 0;
  smsSliderPassed.value = false;
}, { flush: "sync" });

/**
 * 发送短信验证码入口（登录场景固定 bizType=login，与 SmsCodeServiceImpl 的校验键一致）。
 *
 * <p>loginConfig.smsSlider 开启时，点击「获取验证码」先弹图片拼图，拼对才真正发信；
 * 未开启（或本会话已拼对过）则直接发送。</p>
 */
const handleSendSmsCode = async () => {
  if (loading.value || disposed) return;
  const phone = smsForm.phone.trim();
  if (!SMS_PHONE_PATTERN.test(phone)) {
    msgWarning("请输入正确的手机号");
    return;
  }
  if (smsCountdown.value > 0 || sendingSmsCode.value) return;
  if (smsSliderEnabled.value && !smsSliderPassed.value) {
    pendingSmsPhone.value = phone;
    smsSliderRef.value?.reset();
    smsSliderVisible.value = true;
    return;
  }
  await doSendSmsCode(phone);
};

/** 拼图验证通过：关弹窗并真正发送验证码 */
const handleSmsSliderSuccess = async () => {
  smsSliderPassed.value = true;
  smsSliderVisible.value = false;
  await doSendSmsCode(pendingSmsPhone.value || smsForm.phone.trim());
};

/** 真正发送短信验证码，倒计时采用本次响应的重发间隔。 */
const doSendSmsCode = async (phone: string) => {
  if (loading.value || disposed || phone !== smsForm.phone.trim()) return;
  if (!SMS_PHONE_PATTERN.test(phone)) {
    msgWarning("请输入正确的手机号");
    return;
  }
  if (smsCountdown.value > 0 || sendingSmsCode.value) return;
  if (!requireThirdCaptcha()) return;
  const generation = ++smsGeneration;
  const current = () => !disposed && generation === smsGeneration;
  sendingSmsCode.value = true;
  try {
    // 验证码签在所选入口的后端上：登录请求必须发往同一地址，否则校验必然失败
    setActiveBaseUrl(activeLoginEntry.value.baseUrl);
    const res = await sendSmsCode(
      { phone, bizType: "login" },
      thirdCaptchaEnabled.value ? thirdCaptchaToken.value : undefined
    );
    if (!current()) return;
    const seconds = res?.data?.intervalSeconds;
    const length = res?.data?.codeLength;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0 || !validCodeLength(length)) {
      msgError(res?.msg || "验证码发送失败");
      return;
    }
    smsCodeLength.value = length;
    smsForm.code = "";
    msgSuccess("验证码已发送，请查收");
    startSmsCountdown(seconds);
    // 人机验证凭证已被服务端消费，下一次发信/登录要重新验证
    resetThirdCaptcha();
  } catch (error) {
    if (!current()) return;
    resetThirdCaptcha();
    msgError((error as Error)?.message || "验证码发送失败");
  } finally {
    if (current()) sendingSmsCode.value = false;
  }
};

/**
 * 短信验证码登录。
 *
 * <p>登录成功后的收尾与账号密码登录（{@link submitLogin}）完全一致：
 * setToken → roles/perms → refreshDefaultSetting → initAuthRouter → 目标页。</p>
 */
const handleSmsLogin = async () => {
  if (loading.value || sendingSmsCode.value || disposed || secondFactor.value) return;
  const generation = loginGeneration;
  const phone = smsForm.phone.trim();
  const code = smsForm.code.trim();
  if (!SMS_PHONE_PATTERN.test(phone)) {
    msgWarning("请输入正确的手机号");
    return;
  }
  if (!matchesCodeLength(code, smsCodeLength.value)) {
    msgWarning(smsCodeLength.value ? `请输入${smsCodeLength.value}位短信验证码` : "请输入短信验证码");
    return;
  }
  if (!requireThirdCaptcha()) return;
  try {
    loading.value = true;
    authStore.$reset();
    resetRouter();
    setActiveBaseUrl(activeLoginEntry.value.baseUrl);
    const res = await smsLogin(
      { phone, code },
      thirdCaptchaEnabled.value ? thirdCaptchaToken.value : undefined
    );
    if (!loginCurrent(generation)) return;
    const result = res?.data;
    if (result?.bindToken) {
      smsForm.code = "";
      await enterBindMode(result.bindToken, "");
      return;
    }
    if (!result?.accessToken && !result?.secondFactor) {
      // 登录失败：撤销入口地址，避免停在一个连不通的站点上反复重试
      resetActiveBaseUrl();
      resetThirdCaptcha();
      msgError(res?.msg || "短信登录失败，请检查验证码");
      return;
    }
    await acceptLoginResult(result, { username: phone });
  } catch (error) {
    if (!loginCurrent(generation)) return;
    resetActiveBaseUrl();
    resetThirdCaptcha();
    msgError((error as Error)?.message || "短信登录失败，请重试");
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
};

/**
 * 邮箱验证码登录（与短信同构，倒计时与发送态各自独立）。
 *
 * <p>后端 {@code /v2/email/send} 与 {@code /v2/email/login} 已就绪；验证码同样受
 * 服务端重发间隔与长度约束，码值与短信一样存在 Redis（{@code VerifyCodeService} 的 EMAIL 渠道）。</p>
 */
const emailForm = reactive({ email: "", code: "" });
const emailCodeLength = ref<number | null>(null);
const sendingEmailCode = ref(false);
let emailGeneration = 0;
/** 重发倒计时（秒） */
const emailCountdown = ref(0);
let emailCountdownTimer: ReturnType<typeof setInterval> | undefined;

/** 邮箱格式（与后端 EmailCodeRequest 的 @Email 一致，本地先拦一道） */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const stopEmailCountdown = () => {
  if (emailCountdownTimer) {
    clearInterval(emailCountdownTimer);
    emailCountdownTimer = undefined;
  }
};

const startEmailCountdown = (seconds: number) => {
  stopEmailCountdown();
  const deadline = Date.now() + seconds * 1000;
  emailCountdown.value = Math.ceil(seconds);
  emailCountdownTimer = setInterval(() => {
    emailCountdown.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (emailCountdown.value <= 0) stopEmailCountdown();
  }, 1000);
};

// 换邮箱时清空验证码与倒计时，避免旧码残留
watch(() => emailForm.email, () => {
  emailGeneration++;
  sendingEmailCode.value = false;
  emailCodeLength.value = null;
  emailForm.code = "";
  stopEmailCountdown();
  emailCountdown.value = 0;
}, { flush: "sync" });

onBeforeUnmount(stopEmailCountdown);

/** 发送邮箱验证码 */
const handleSendEmailCode = async () => {
  if (loading.value || disposed) return;
  const email = emailForm.email.trim();
  if (!EMAIL_PATTERN.test(email)) {
    msgWarning("请输入正确的邮箱");
    return;
  }
  if (emailCountdown.value > 0 || sendingEmailCode.value) return;
  if (!requireThirdCaptcha()) return;
  const generation = ++emailGeneration;
  const current = () => !disposed && generation === emailGeneration;
  sendingEmailCode.value = true;
  try {
    setActiveBaseUrl(activeLoginEntry.value.baseUrl);
    const res = await sendEmailCode(
      { email, bizType: "login" },
      thirdCaptchaEnabled.value ? thirdCaptchaToken.value : undefined
    );
    if (!current()) return;
    const payload = (res?.data ?? {}) as { intervalSeconds?: number; codeLength?: number };
    const seconds = payload.intervalSeconds;
    const length = payload.codeLength;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
      msgError(res?.msg || "验证码发送失败");
      return;
    }
    emailCodeLength.value = validCodeLength(length) ? length : null;
    emailForm.code = "";
    msgSuccess("验证码已发送，请查收邮箱");
    startEmailCountdown(seconds);
    // 人机验证凭证已被服务端消费，下一次发信/登录要重新验证
    resetThirdCaptcha();
  } catch (error) {
    if (!current()) return;
    resetThirdCaptcha();
    msgError((error as Error)?.message || "验证码发送失败");
  } finally {
    if (current()) sendingEmailCode.value = false;
  }
};

/** 邮箱验证码登录 */
const handleEmailLogin = async () => {
  if (loading.value || sendingEmailCode.value || disposed || secondFactor.value) return;
  const generation = loginGeneration;
  const email = emailForm.email.trim();
  const code = emailForm.code.trim();
  if (!EMAIL_PATTERN.test(email)) {
    msgWarning("请输入正确的邮箱");
    return;
  }
  if (!matchesCodeLength(code, emailCodeLength.value)) {
    msgWarning(emailCodeLength.value ? `请输入${emailCodeLength.value}位邮箱验证码` : "请输入邮箱验证码");
    return;
  }
  if (!requireThirdCaptcha()) return;
  try {
    loading.value = true;
    authStore.$reset();
    resetRouter();
    setActiveBaseUrl(activeLoginEntry.value.baseUrl);
    const res = await emailLogin(
      { email, code },
      thirdCaptchaEnabled.value ? thirdCaptchaToken.value : undefined
    );
    if (!loginCurrent(generation)) return;
    const result = res?.data;
    if (result?.bindToken) {
      emailForm.code = "";
      await enterBindMode(result.bindToken, "");
      return;
    }
    if (!result?.accessToken && !result?.secondFactor) {
      resetActiveBaseUrl();
      resetThirdCaptcha();
      msgError(res?.msg || "邮箱登录失败，请检查验证码");
      return;
    }
    await acceptLoginResult(result, { username: email });
  } catch (error) {
    if (!loginCurrent(generation)) return;
    resetActiveBaseUrl();
    resetThirdCaptcha();
    msgError((error as Error)?.message || "邮箱登录失败，请重试");
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
};

// 品牌 Logo：支持 app.yaml 配置（本地资源路径或外部 URL），为空时回退内置 logo
const resolvedLogoUrl = computed(() => {
  const custom = loginConfig.value.logoUrl;
  if (custom && typeof custom === "string" && custom.trim() && !custom.includes("null")) {
    return resolveAssetUrl(custom);
  }
  return fallbackLogoUrl;
});
const userStore = useUserStore();
const authStore = useAuthStore();
const tabsStore = useTabsStore();
const keepAliveStore = useKeepAliveStore();
const router = useRouter();
const loginFormRef = ref<FormInstance>();
const sliderRef = ref<InstanceType<typeof ReSliderVerify>>();
const otpDialogRef = ref<InstanceType<typeof ReOtpDialog>>();
// 服务端要求补录动态码时的提示语，用于把登录失败转成动态口令弹窗
const OTP_REQUIRED_MESSAGE = "请输入动态验证码";
const sliderPassed = ref(false);
// 第三方人机验证：provider 合法且公开参数齐全时替代本地滑块（见 resolveThirdPartyCaptcha）
const thirdCaptchaRef = ref<InstanceType<typeof ReThirdPartyCaptcha>>();
const thirdCaptchaResolved = computed(() => resolveThirdPartyCaptcha(loginConfig.value.thirdPartyCaptcha));
const thirdCaptchaEnabled = computed(() => thirdCaptchaResolved.value.ready);
// 一次性凭证：登录/发信时随请求头提交，服务端消费后必须重新验证
const thirdCaptchaToken = ref("");
const thirdCaptchaPassed = ref(false);

/** 第三方人机验证通过：暂存凭证，等登录/发信请求提交时带上 */
const handleThirdCaptchaSuccess = (token: string) => {
  if (!token) return;
  thirdCaptchaToken.value = token;
  thirdCaptchaPassed.value = true;
};

/**
 * 需要第三方验证时，检查本次动作是否已通过验证。
 *
 * <p>未接入（未配置/参数不全）恒为 true，保持原有登录链路；已接入但没通过时给出提示并返回 false。</p>
 */
const requireThirdCaptcha = () => {
  if (!thirdCaptchaEnabled.value) return true;
  if (thirdCaptchaPassed.value && thirdCaptchaToken.value) return true;
  msgWarning(t("menu.login.captchaRequired"));
  return false;
};

/** 凭证已被服务端消费或本次动作失败：清掉本地通过状态并让 widget 重新出题 */
const resetThirdCaptcha = () => {
  thirdCaptchaPassed.value = false;
  thirdCaptchaToken.value = "";
  thirdCaptchaRef.value?.reset();
};
const loading = ref(false);

interface LoginContinuation {
  username?: string;
  redirect?: string;
  credential?: { username: string; password: string };
}

// 挑战与首次口令只留在本组件内，刷新、返回或卸载即丢弃。
const secondFactor = ref<SecondFactorChallenge | null>(null);
const secondFactorCode = ref("");
const secondFactorError = ref("");
const secondFactorInput = ref<{ focus(): void }>();
const sendingSecondFactor = ref(false);
const verifyingSecondFactor = ref(false);
const secondFactorCountdown = ref(0);
const secondFactorClock = ref(Date.now());
const secondFactorExpired = computed(() => !!secondFactor.value && secondFactor.value.expiresAt <= secondFactorClock.value);
/** 二次认证渠道：EMAIL（邮箱 OTP，字母+数字）或 SMS（手机短信，纯数字）。 */
const secondFactorIsEmail = computed(() => secondFactor.value?.channel === "EMAIL");
/** 邮箱 OTP 由后端 LETTER_DIGITS 生成（去 0/O/1/I 的字母数字混排），统一转大写后校验。 */
const secondFactorCodeValid = (code: string, length: number | null) => {
  const pattern = secondFactorIsEmail.value ? /^[A-Z0-9]+$/ : /^\d+$/;
  return pattern.test(code) && (length === null || code.length === length);
};
let secondFactorTimer: ReturnType<typeof setInterval> | undefined;
let continuation: LoginContinuation = {};
let disposed = false;
let loginGeneration = 0;
let captchaGeneration = 0;
function loginCurrent(generation: number) {
  return !disposed && generation === loginGeneration;
}

function clearSecondFactor() {
  if (secondFactorTimer) clearInterval(secondFactorTimer);
  secondFactorTimer = undefined;
  secondFactor.value = null;
  secondFactorCode.value = "";
  secondFactorError.value = "";
  secondFactorCountdown.value = 0;
  sendingSecondFactor.value = false;
  verifyingSecondFactor.value = false;
  continuation = {};
}

async function cancelSecondFactor() {
  clearSecondFactor();
  loginForm.password = "";
  bindForm.password = "";
  resetActiveBaseUrl();
  await stripThirdCallbackQuery();
}

/** 所有入口仅由此处建立正式登录态。挑战响应不触发权限或路由请求。 */
async function acceptLoginResult(result: LoginResult | undefined, context: LoginContinuation = {}) {
  if (disposed) return;
  const generation = loginGeneration;
  if (result?.secondFactor) {
    const challenge = result.secondFactor;
    if (!challenge.challengeToken || (challenge.channel !== "SMS" && challenge.channel !== "EMAIL") || !Number.isFinite(challenge.expiresAt) || challenge.expiresAt <= Date.now() || !validCodeLength(challenge.codeLength)) {
      throw new Error("二次认证挑战无效，请重新登录");
    }
    clearSecondFactor();
    continuation = context;
    secondFactor.value = { ...challenge };
    secondFactorClock.value = Date.now();
    secondFactorTimer = setInterval(() => { secondFactorClock.value = Date.now(); }, 1000);
    bindMode.value = false;
    bindToken.value = "";
    bindForm.password = "";
    loginForm.password = "";
    smsForm.code = "";
    await stripThirdCallbackQuery();
    if (!loginCurrent(generation)) return;
    await nextTick();
    if (!loginCurrent(generation)) return;
    secondFactorInput.value?.focus();
    return;
  }
  if (result?.bindToken) {
    await enterBindMode(result.bindToken, context.redirect || "");
    return;
  }
  if (typeof result?.accessToken !== "string" || !result.accessToken.trim()) {
    throw new Error("登录未返回有效令牌，请重新登录");
  }
  clearSecondFactor();
  applyActiveBaseUrl();
  authStore.$reset();
  resetRouter();
  userStore.setToken(result);
  setUserRoles(result.roles || []);
  setUserPerms(result.perms || []);
  void refreshDefaultSetting();
  const username = result.username || (result.userInfo?.sysUserUsername as string) || context.username || "";
  if (userStore.loginName !== username) tabsStore.$reset();
  if (username) userStore.setLoginName(username);
  keepAliveStore.$reset();
  clearThirdCallbackSearchParams();
  await nextTick();
  if (!loginCurrent(generation)) return;
  await initAuthRouter(router);
  if (!loginCurrent(generation)) return;
  if (context.credential) persistLoginCredential(context.credential.username, context.credential.password);
  if (props.forced) emit("success");
  else await router.replace(context.redirect || HOME_URL);
}

async function handleSecondFactorSend() {
  const challenge = secondFactor.value;
  if (!challenge || Date.now() >= challenge.expiresAt || sendingSecondFactor.value || verifyingSecondFactor.value || secondFactorCountdown.value > 0) return;
  sendingSecondFactor.value = true;
  secondFactorError.value = "";
  try {
    const response = await sendSecondFactorCode(challenge.challengeToken);
    if (disposed || secondFactor.value !== challenge) return;
    const seconds = response.data?.intervalSeconds;
    const length = response.data?.codeLength;
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0 || !validCodeLength(length)) throw new Error(response.msg || "验证码发送失败");
    challenge.codeLength = length;
    secondFactorCode.value = "";
    const deadline = Date.now() + seconds * 1000;
    if (secondFactorTimer) clearInterval(secondFactorTimer);
    const tick = () => {
      secondFactorClock.value = Date.now();
      secondFactorCountdown.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    };
    tick();
    secondFactorTimer = setInterval(tick, 1000);
    msgSuccess("验证码已发送，请查收");
    secondFactorInput.value?.focus();
  } catch (error) {
    if (!disposed && secondFactor.value === challenge) secondFactorError.value = (error as Error).message || "验证码发送失败";
  } finally {
    if (secondFactor.value === challenge) sendingSecondFactor.value = false;
  }
}

async function handleSecondFactorComplete() {
  const challenge = secondFactor.value;
  if (!challenge || Date.now() >= challenge.expiresAt || verifyingSecondFactor.value || sendingSecondFactor.value) return;
  if (!secondFactorCodeValid(secondFactorCode.value.trim().toUpperCase(), challenge.codeLength)) {
    secondFactorError.value = `请输入${challenge.codeLength}位${secondFactorIsEmail.value ? "邮箱" : "短信"}验证码`;
    secondFactorInput.value?.focus();
    return;
  }
  verifyingSecondFactor.value = true;
  secondFactorError.value = "";
  try {
    const response = await completeSecondFactor(challenge.challengeToken, secondFactorCode.value.trim().toUpperCase());
    if (disposed || secondFactor.value !== challenge) return;
    if (!response.data?.accessToken || response.data.secondFactor || response.data.bindToken) throw new Error(response.msg || "二次认证未通过，请重新登录或重试验证码");
    await acceptLoginResult(response.data, continuation);
  } catch (error) {
    if (!disposed && secondFactor.value === challenge) secondFactorError.value = (error as Error).message || "二次认证失败";
  } finally {
    if (secondFactor.value === challenge) verifyingSecondFactor.value = false;
  }
}

async function handleMiniLoginResult(result: LoginResult) {
  if (loading.value || secondFactor.value || disposed) return;
  const generation = loginGeneration;
  loading.value = true;
  try {
    await acceptLoginResult(result);
  } catch (error) {
    if (loginCurrent(generation)) msgError((error as Error).message || "小程序登录失败");
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
}

onBeforeUnmount(() => {
  disposed = true;
  loginGeneration++;
  smsGeneration++;
  captchaGeneration++;
  clearSecondFactor();
});

interface ILoginUser {
  loginName: string;
  password: string | number;
  securityCode: string | number;
  codeKey: string | number;
  captchaPicture: any;
  otpCode: string;
  tenantCode: string;
}

const loginForm = reactive<ILoginUser>({
  loginName: "",
  password: "",
  securityCode: "",
  codeKey: "",
  captchaPicture: "",
  otpCode: "",
  tenantCode: "",
});

/**
 * 是否记住账号密码。
 *
 * <p>默认不勾选：没有已保存凭据时不主动落盘，避免共用电脑上悄悄记住口令；
 * 上次勾选过（本地有凭据）时进入页面会自动勾选并回填。</p>
 */
const rememberMe = ref(false);

/**
 * 把当前登录入口已记住的凭据回填到表单。
 *
 * <p>只填空字段：浏览器自动填充或用户已经输入时不被覆盖。</p>
 */
const fillRememberedLogin = () => {
  const saved = readRememberedLogin(activeLoginType.value);
  if (!saved) {
    rememberMe.value = false;
    return;
  }
  rememberMe.value = true;
  if (!loginForm.loginName) loginForm.loginName = saved.loginName;
  if (!loginForm.password) loginForm.password = saved.password;
  if (!loginForm.tenantCode && saved.tenantCode) loginForm.tenantCode = saved.tenantCode;
};

/**
 * 登录成功后的凭据处理。
 *
 * <p>勾选：写入凭据专用加密存储（强制 AES）并请求浏览器密码本保存；
 * 未勾选：清除该入口之前记住的凭据，下次进入不再回填。</p>
 *
 * @param loginName 本次登录账号
 * @param password  本次登录口令
 */
const persistLoginCredential = (loginName: string, password: string) => {
  const tenantCode = String(loginForm.tenantCode || "").trim().toLowerCase();
  if (rememberMe.value) {
    saveRememberedLogin(activeLoginType.value, {
      loginName,
      password,
      ...(tenantCode ? { tenantCode } : {}),
    });
    // 浏览器密码本与本机存储是两条独立通道：不支持 / 非 HTTPS 时静默跳过
    void saveBrowserCredential({ username: loginName, password, displayName: loginName });
    return;
  }
  clearRememberedLogin(activeLoginType.value);
};

const loginRules: any = reactive<FormRules<ILoginUser>>({
  loginName: [
    { required: true, message: t("menu.login.rules.loginName.required"), trigger: "blur" },
    {
      validator: (_rule: any, value: any, callback: any) => {
        if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
          callback(new Error(t("menu.login.rules.loginName.validator")));
        } else {
          callback();
        }
      },
      trigger: "blur"
    }
  ],
  password: [
    { required: true, message: t("menu.login.rules.password.required"), trigger: "blur" },
  ],
  tenantCode: [
    {
      // 选填：平台用户留空。填了就必须是合法短码，否则后端只会回「租户编码不存在」，
      // 在本地先拦一道，省一次往返也避免用户以为是自己账号的问题
      validator: (_rule: any, value: any, callback: any) => {
        const code = String(value || "").trim();
        if (!code) {
          callback();
          return;
        }
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$/.test(code)) {
          callback(new Error(t("menu.login.rules.tenantCode.validator")));
          return;
        }
        callback();
      },
      trigger: "blur",
    },
  ],
});

/** 获取验证码（force=true 时用于登录失败后强制刷新，绕过 loading 拦截） */
const handleCaptcha = async (force = false) => {
  if (disposed || secondFactor.value || (loading.value && !force)) return;
  const generation = ++captchaGeneration;
  userStore.setToken({});
  // 验证码由所选入口的后端签发，必须把入口地址先交给请求层，否则会拿到默认站点的验证码
  setActiveBaseUrl(activeLoginEntry.value.baseUrl);
  try {
    const res = await getCaptcha();
    if (disposed || generation !== captchaGeneration) return;
    const data = res?.data as any;
    loginForm.codeKey = data?.verifyCodeKey ?? data?.codeKey ?? "";
    loginForm.captchaPicture = data?.verifyCodeBase64 ?? data?.captchaPicture ?? "";
  } catch (error) {
    if (disposed || generation !== captchaGeneration) return;
    msgError(t("msg.yzmFail"));
  }
};

/** 切换登录类型＝换一个后端：旧验证码在新站点上无效，清空并重新拉取 */
watch(activeLoginType, () => {
  loginGeneration++;
  smsGeneration++;
  captchaGeneration++;
  loading.value = false;
  sendingSmsCode.value = false;
  smsCodeLength.value = null;
  smsSliderVisible.value = false;
  smsSliderPassed.value = false;
  clearSecondFactor();
  bindMode.value = false;
  bindToken.value = "";
  bindLoading.value = false;
  bindForm.password = "";
  setActiveBaseUrl(activeLoginEntry.value.baseUrl);
  smsForm.code = "";
  stopSmsCountdown();
  smsCountdown.value = 0;
  loginForm.loginName = "";
  loginForm.password = "";
  loginForm.tenantCode = "";
  loginForm.securityCode = "";
  loginForm.codeKey = "";
  loginForm.captchaPicture = "";
  sliderPassed.value = false;
  sliderRef.value?.reset();
  resetThirdCaptcha();
  // 不同入口的账号口令互不通用：切过去就回填该入口自己记住的那份
  fillRememberedLogin();
  if (loginConfig.value.captcha) void handleCaptcha();
}, { flush: "sync" });

// 系统是否可用：loadDefaultSetting 已静默降级（远程配置失败保留本地配置），
// 仅当加载流程本身出现非预期异常时才标记系统不可用。
const systemUnavailable = ref(false);
const retrying = ref(false);

/** 加载验证码（开启图形验证码时） */
const loadSettingAndInit = async () => {
  try {
    systemUnavailable.value = false;
    if (loginConfig.value.captcha) {
      await handleCaptcha();
    }
  } catch {
    systemUnavailable.value = true;
  }
};

/** 系统不可用时手动重试 */
const retryLoadSetting = async () => {
  if (retrying.value || disposed) return;
  retrying.value = true;
  try {
    await loadSettingAndInit();
  } finally {
    retrying.value = false;
  }
};

/** 剥离 URL 上的三方回跳参数（停留登录页时防刷新重放凭证 / 重复错误提示） */
const stripThirdCallbackQuery = async () => {
  // hash 模式下参数可能落在 location.search（router 管不到），先一并剥掉
  clearThirdCallbackSearchParams();
  const current = router.currentRoute.value;
  const rest = { ...current.query };
  delete rest.redirectParam;
  delete rest.bindToken;
  delete rest.thirdMsg;
  delete rest.oauthPopupId;
  if (Object.keys(rest).length === Object.keys(current.query).length) return;
  await router.replace({ path: current.path, query: rest, hash: current.hash });
};

/**
 * 三方登录回跳换票：兑换一次性凭证 → 写入登录态 → 初始化路由 → 跳目标页
 *
 * <p>状态写入与账号密码登录（userStore.loginByUsername）保持同一套语义：
 * setToken → roles/perms → refreshDefaultSetting → initAuthRouter → 目标页。</p>
 *
 * @param redirectParam 回调签发的一次性加密凭证
 * @param redirect      登录成功后的跳转目标（可空）
 */
const consumeThirdLogin = async (redirectParam: string, redirect: string) => {
  if (disposed) return;
  const generation = loginGeneration;
  try {
    loading.value = true;
    const res = await thirdLoginExchange({ redirectParam });
    if (!loginCurrent(generation)) return;
    const result = res?.data;
    if (!result?.accessToken && !result?.secondFactor && !result?.bindToken) {
      // 凭证为一次性（服务端先核销后解密），失败无法重试：提示后剥参留在登录页
      msgError(res?.msg || "三方登录失败，请重试");
      await stripThirdCallbackQuery();
      return;
    }
    await acceptLoginResult(result, { redirect });
  } catch (error) {
    if (!loginCurrent(generation)) return;
    msgError((error as Error)?.message || "三方登录失败，请重试");
    await stripThirdCallbackQuery();
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
};

/**
 * 三方账号绑定视图：回调未绑定时暂存 bindToken，先回显三方身份，
 * 用户输入本地账密核验通过后，由后端一次性完成「落绑定 + 签发登录态」。
 */
const bindMode = ref(false);
const bindToken = ref("");
/** 绑定成功后的跳转目标（回调 redirect 参数，可空） */
const bindRedirect = ref("");
const bindLoading = ref(false);
const bindInfo = reactive<ThirdBindPendingInfo>({
  thirdPartyType: "",
  username: "",
  nickname: "",
  avatar: "",
  email: "",
});
const bindForm = reactive({ username: "", password: "" });
const bindFormRef = ref<FormInstance>();
const bindRules: FormRules = {
  username: [{ required: true, message: "请输入本地账号", trigger: "blur" }],
  password: [{ required: true, message: "请输入本地密码", trigger: "blur" }],
};

/** 平台展示名：小写 loginType → 常见平台名，未知名原样展示 */
const BIND_PLATFORM_LABELS: Record<string, string> = {
  gitee: "Gitee",
  github: "GitHub",
  google: "Google",
  oidc: "OIDC",
  wechat: "微信",
  phone: "手机号",
};
const bindPlatformLabel = computed(
  () => BIND_PLATFORM_LABELS[bindInfo.thirdPartyType?.toLowerCase()] || bindInfo.thirdPartyType || "第三方"
);

/**
 * 进入绑定视图：回显三方身份（pending 接口只读不核销，complete 时才消费）
 *
 * @param token    回调带回的一次性待绑定凭证
 * @param redirect 绑定成功后的跳转目标（可空）
 */
const enterBindMode = async (token: string, redirect: string) => {
  if (disposed) return;
  const generation = loginGeneration;
  try {
    loading.value = true;
    const res = await thirdBindPending({ bindToken: token });
    if (!loginCurrent(generation)) return;
    const info = res?.data;
    if (!info?.thirdPartyType) {
      // 凭证缺失/过期：剥参留在登录页，用户需重新发起三方登录
      msgError(res?.msg || "绑定凭证已失效，请重新发起第三方登录");
      await stripThirdCallbackQuery();
      return;
    }
    Object.assign(bindInfo, info);
    bindToken.value = token;
    bindRedirect.value = redirect || "";
    bindMode.value = true;
  } catch (error) {
    if (!loginCurrent(generation)) return;
    msgError((error as Error)?.message || "绑定凭证已失效，请重新发起第三方登录");
    await stripThirdCallbackQuery();
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
};

/** 授权弹窗把回调结果交还本页；换票/绑定仍沿用同一条登录流程。 */
const handlePopupThirdCallback = async (
  callback: Pick<ThirdCallbackParams, "redirectParam" | "bindToken" | "thirdMsg" | "redirect">,
) => {
  if (loading.value || bindLoading.value || secondFactor.value || disposed) return;
  if (callback.redirectParam) {
    await consumeThirdLogin(callback.redirectParam, callback.redirect);
    return;
  }
  if (callback.bindToken) {
    await enterBindMode(callback.bindToken, callback.redirect);
    return;
  }
  if (callback.thirdMsg) {
    msgError(callback.thirdMsg);
  } else {
    msgError("第三方登录未返回有效结果，请重试");
  }
};

/** 绑定并登录：表单校验通过后提交 */
const handleBindComplete = () => {
  if (!bindFormRef.value || bindLoading.value || disposed) return;
  bindFormRef.value.validate(async (valid: any) => {
    if (!valid) {
      msgError(t("msg.validFail"));
      return;
    }
    await submitBind();
  });
};

/**
 * 提交绑定：核验本地账密 → 落绑定 → 签发登录态。
 *
 * <p>登录收尾与三方换票（consumeThirdLogin）同一套语义：
 * setToken → roles/perms → refreshDefaultSetting → initAuthRouter → 目标页。</p>
 *
 * <p>bindToken 是一次性凭证（服务端先核销再校验账密，防凭 token 试口令），
 * 业务失败即失效：回登录视图让用户重新发起三方登录。</p>
 */
const submitBind = async () => {
  if (bindLoading.value || disposed || !bindMode.value || !bindToken.value) return;
  const generation = loginGeneration;
  const username = bindForm.username.trim();
  const redirect = bindRedirect.value;
  try {
    bindLoading.value = true;
    const res = await thirdBindComplete({
      bindToken: bindToken.value,
      username,
      password: bindForm.password,
    });
    if (!loginCurrent(generation)) return;
    const result = res?.data;
    if (!result?.accessToken && !result?.secondFactor) {
      msgError(res?.msg || "绑定失败，请检查账号密码");
      bindMode.value = false;
      bindToken.value = "";
      await stripThirdCallbackQuery();
      return;
    }
    await acceptLoginResult(result, { username, redirect });
  } catch (error) {
    if (!loginCurrent(generation)) return;
    // 请求可能已核销凭证并提交绑定，避免重放同一凭证。
    bindMode.value = false;
    bindToken.value = "";
    msgError((error as Error)?.message || "绑定结果未确认，请重新发起登录");
    await stripThirdCallbackQuery();
  } finally {
    if (loginCurrent(generation)) {
      bindForm.password = "";
      bindLoading.value = false;
    }
  }
};

/** 放弃绑定：回登录视图并剥掉 bindToken，防止刷新重放 */
const cancelBind = async () => {
  if (bindLoading.value) return;
  bindMode.value = false;
  bindToken.value = "";
  bindForm.password = "";
  await stripThirdCallbackQuery();
};

// 进入页面加载管理员信息
onMounted(async () => {
  await loadSettingAndInit();
  if (disposed) return;
  // 上次勾选过「记住账号密码」时回填该入口的账号与口令
  fillRememberedLogin();

  // 三方登录回跳：redirectParam=一次性换票凭证（成功路径），thirdMsg=回调错误提示。
  // 参数由 core 在启动期快照（history 模式守卫 replace 到登录页时不带 query，
  // 挂载时 route.query 已被清空），必须在「已登录自动跳转」之前消费。
  const third = takeThirdCallbackParams();
  if (third.redirectParam) {
    await consumeThirdLogin(third.redirectParam, third.redirect);
    return;
  }
  // 三方未绑定回跳：进绑定视图完成本地账密核验，绑定成功即登录
  if (third.bindToken) {
    await enterBindMode(third.bindToken, third.redirect);
    return;
  }
  if (third.thirdMsg) {
    msgError(third.thirdMsg);
    await stripThirdCallbackQuery();
  }

  // 如果用户已经登录，自动跳转到 redirect 地址或首页
  if (!props.forced && userStore?.token) {
    const redirect = router.currentRoute.value.query.redirect as string;
    if (redirect) {
      router.replace(redirect);
    } else {
      router.replace(HOME_URL);
    }
  }
});

/** 登录 */
const handleKoiLogin = () => {
  if (!loginFormRef.value || loading.value || disposed || secondFactor.value) return;
  // 第三方人机验证优先：配了就用它替代本地滑块，避免滑块未渲染却仍卡在「请先完成滑块验证」
  if (thirdCaptchaEnabled.value) {
    if (!requireThirdCaptcha()) return;
  } else if (loginConfig.value.slider && !sliderPassed.value) {
    msgWarning(t("menu.login.sliderRequired"));
    return;
  }
  (loginFormRef.value as any).validate(async (valid: any) => {
    if (!valid) {
      msgError(t("msg.validFail"));
      return;
    }
    // 不做前端全局预判：直接提交，由后端按该用户是否已绑定 TOTP 决定是否要求动态码
    await submitLogin("");
  });
};

/** OTP 弹窗确认后提交登录 */
const handleOtpConfirm = async (code: string) => {
  await submitLogin(code);
};

/** 执行登录请求 */
const submitLogin = async (otpCode: string) => {
  if (loading.value || disposed || secondFactor.value) return;
  const generation = loginGeneration;
  const loginName = loginForm.loginName;
  const password = loginForm.password;
  const securityCode = loginForm.securityCode;
  const codeKey = loginForm.codeKey;
  // 租户编码是登录页的人工输入，空格与大小写都不该导致登不进去：
  // 去空格后与后端一致地按小写提交；空串不发送，保持平台入口语义
  const tenantCode = String(loginForm.tenantCode || "").trim().toLowerCase();
  try {
    loading.value = true;
    authStore.$reset();
    resetRouter();
    // 入口地址必须在发请求前落定：先用它签出令牌，登录成功后再写进全局配置，
    // 保证之后 refreshDefaultSetting / initAuthRouter 拉数据时打的是同一个后端
    setActiveBaseUrl(activeLoginEntry.value.baseUrl);
    const response = await login({
      username: loginName,
      password: String(password),
      codeKey,
      securityCode,
      // 后端若按「记住登录」区分令牌有效期，这里就是它的开关；
      // 未实现时该字段被忽略，不影响登录
      isRemembered: rememberMe.value,
      ...(tenantCode ? { tenantCode } : {}),
      ...(otpCode ? { otpCode } : {}),
    }, thirdCaptchaEnabled.value ? thirdCaptchaToken.value : undefined);
    if (!loginCurrent(generation)) return;
    if (!response.data) throw new Error(response.msg || "账号或密码错误");
    await acceptLoginResult(response.data, {
      username: loginName,
      credential: { username: loginName, password: String(password) },
    });
  } catch (error: any) {
    if (!loginCurrent(generation)) return;
    sliderPassed.value = false;
    sliderRef.value?.reset();
    resetThirdCaptcha();
    // 图形验证码在服务端校验通过后即作废（一次性），失败重试必须换一张
    if (loginConfig.value.captcha) {
      void handleCaptcha(true);
    }
    // 登录失败：撤销入口地址，避免停留在错误站点（例如租户站点 500）上反复重试
    resetActiveBaseUrl();
    // 显示登录失败错误提示
    const errorMsg = error?.message || error?.msg || t("msg.logInFail");
    if (String(errorMsg).includes(OTP_REQUIRED_MESSAGE)) {
      otpDialogRef.value?.open();
      return;
    }
    msgError(errorMsg);
  } finally {
    if (loginCurrent(generation)) loading.value = false;
  }
};
</script>

<style lang="scss" scoped>
.login-form {
  width: 100%;
}

.login-remember-item {
  margin-top: -4px;
  margin-bottom: 12px;
}

.login-input {
  :deep(.el-input__wrapper) {
    border: 1px solid var(--el-border-color-lighter) !important;
    border-radius: 10px;
    background: var(--el-fill-color-blank) !important;
    box-shadow: none !important;
    transition: all 0.3s;

    /* 登录页不做品牌色高亮：hover 与聚焦都保持同一根浅边框，
       避免点进输入框时边框突然变蓝、再叠一圈光晕。
       错误态仍按下方 :is-error 规则变红，不影响校验反馈。 */
    &:hover,
    &.is-focus {
      border-color: var(--el-border-color-lighter) !important;
      box-shadow: none !important;
    }
  }
}

.login-form {
  :deep(.el-form-item.is-error .el-input__wrapper) {
    border-color: color-mix(in srgb, var(--el-color-danger) 65%, var(--el-border-color));
    box-shadow: none;

    &:hover,
    &.is-focus {
      border-color: var(--el-color-danger);
      box-shadow: none;
    }
  }
}

.login-verify-img {
  transition: transform 0.3s, box-shadow 0.3s, border-color 0.3s;

  &:hover {
    border-color: var(--el-color-primary) !important;
    box-shadow: 0 2px 8px rgba(var(--el-color-primary-rgb), 0.2);
    transform: scale(1.02);
  }
}

.login-verify-tip-img {
  width: 240px;
  height: 72px;
  border-radius: 8px;
}

.login-btn {
  height: 44px;
  font-size: 16px;
  font-weight: 600;
  border-radius: 10px;
  /* 登录页主按钮固定跟随主题主色（--el-color-primary）。
     应用级 telemetry.css 会给 .el-button--primary 上自定义品牌渐变（--brand-gradient），
     这里用高特异度 + !important 覆盖，保证登录页是主色纯蓝而不是品牌紫。 */
  background: linear-gradient(135deg, var(--el-color-primary) 0%, var(--el-color-primary-light-3) 100%) !important;
  border: none !important;
  color: #fff !important;
  box-shadow: 0 4px 14px rgba(var(--el-color-primary-rgb), 0.35);
  transition: all 0.3s;

  &:hover {
    transform: translateY(-2px);
    background: linear-gradient(135deg, var(--el-color-primary) 0%, var(--el-color-primary-light-3) 100%) !important;
    box-shadow: 0 6px 20px rgba(var(--el-color-primary-rgb), 0.45);
  }

  &:active {
    transform: translateY(0);
  }
}

/* 登录方式切换（账号密码 / 短信登录）
   与「登录类型卡片」区分：卡片换的是后端入口（平台 / 租户），这里换的是同后端的登录方式 */
.login-mode-switch {
  display: flex;
  gap: 4px;
  padding: 4px;
  margin-bottom: 20px;
  background: var(--el-fill-color-light);
  border-radius: 10px;
}

.login-mode-switch__item {
  display: flex;
  flex: 1;
  gap: 6px;
  align-items: center;
  justify-content: center;
  padding: 8px 12px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 8px;
  transition:
    background var(--el-transition-duration, 0.2s) ease,
    color var(--el-transition-duration, 0.2s) ease;

  &:hover:not(:disabled):not(.is-active) {
    color: var(--el-color-primary);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  &.is-active {
    color: var(--el-color-primary);
    background: var(--el-bg-color);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  }
}

/* 短信验证码 + 获取按钮同行：按钮定宽，输入框吃掉剩余宽度 */
.login-sms-code {
  display: flex;
  gap: 12px;
  align-items: center;
  width: 100%;
}

.login-sms-code__input {
  flex: 1;
}

.login-sms-code__send {
  flex-shrink: 0;
  min-width: 104px;
  border-radius: 10px;
}

/* 短信登录自动注册提示：贴在验证码行下方，弱化展示 */
.login-sms-hint {
  margin: -10px 0 18px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* 三方账号绑定视图：身份回显卡片 */
.login-bind-identity {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 14px;
  margin-bottom: 20px;
  background: var(--el-fill-color-light);
  border-radius: 10px;
}

.login-bind-identity__meta {
  min-width: 0;
}

.login-bind-identity__name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.login-bind-identity__sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.login-mobile-brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 16px;
}

.login-logo-wrap {
  flex-shrink: 0;
  overflow: hidden;
  line-height: 0;

  &--mobile {
    width: 40px;
    height: 40px;
    padding: 2px;
    border-radius: 10px;
    background: #fff;
    border: 1px solid rgba(0, 0, 0, 0.06);
    box-shadow: 0 2px 10px rgba(var(--el-color-primary-rgb), 0.14);
  }
}

.login-logo {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 10px;
}

/* 系统不可用（default 配置加载失败） */
.login-system-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 320px;
  min-height: 320px;
  padding: 40px 24px;
  text-align: center;
}

.system-error-icon {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96px;
  height: 96px;
  margin-bottom: 24px;
  color: var(--el-color-warning);
  background: rgba(var(--el-color-warning-rgb), 0.1);
  border-radius: 50%;
  animation: system-error-breathe 2.4s ease-in-out infinite;
}

.system-error-icon::before {
  position: absolute;
  inset: 0;
  content: "";
  border: 1.5px solid rgba(var(--el-color-warning-rgb), 0.25);
  border-radius: 50%;
  animation: system-error-ping 2.4s ease-in-out infinite;
}

.system-error-icon .el-icon {
  position: relative;
  z-index: 1;
}

@keyframes system-error-breathe {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.04);
  }
}

@keyframes system-error-ping {
  0% {
    transform: scale(1);
    opacity: 0.6;
  }
  70%,
  100% {
    transform: scale(1.25);
    opacity: 0;
  }
}

.system-error-title {
  margin: 0 0 10px;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--el-text-color-primary);
}

.system-error-desc {
  margin: 0 0 28px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}

.login-system-error :deep(.el-button) {
  min-width: 120px;
  border-radius: var(--el-border-radius-base);
  font-weight: 500;
  letter-spacing: 1px;
}
</style>
