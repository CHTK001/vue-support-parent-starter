<template>
  <div class="third-captcha" :class="{ 'is-inline': provider === 'turnstile' }">
    <!-- 服务商 widget 挂载点：Turnstile 直接渲染在这里，其它服务商作为弹层的挂载容器 -->
    <div ref="containerRef" class="third-captcha__stage"></div>

    <!-- 阿里云/极验/腾讯云需要一个触发元素（阿里云由 SDK 绑定到该按钮上） -->
    <el-button
      v-if="provider && provider !== 'turnstile'"
      ref="triggerRef"
      class="third-captcha__trigger"
      :type="solved ? 'success' : 'primary'"
      :plain="!solved"
      :loading="state === 'loading'"
      :disabled="disabled || solved"
      @click="handleTrigger"
    >
      {{ triggerLabel }}
    </el-button>

    <p v-if="state === 'error'" class="third-captcha__tip">
      {{ $t("menu.login.captchaUnavailable") }}
    </p>
    <p v-else-if="solved" class="third-captcha__tip is-passed">
      {{ $t("menu.login.captchaPassed") }}
    </p>
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ThirdPartyCaptchaConfig } from "@repo/config";
import { resolveThirdPartyCaptcha, type ThirdPartyCaptchaProvider } from "./thirdPartyCaptcha";

/**
 * 第三方人机验证 widget（登录页用）。
 *
 * <p>按 app.yaml {@code login.thirdPartyCaptcha.provider} 加载服务商前端脚本，
 * 用户通过后把一次性凭证 emit 给登录表单，表单随登录/发信请求以 {@code X-Captcha-Token} 提交，
 * 服务端再调服务商接口换结论。前端这里不判定成败，只负责拿凭证与重置。</p>
 *
 * <p>脚本按需加载（首屏只多一个 <script> 标签），加载失败或参数不全时给出可读提示，
 * 由登录表单决定是否回落到本地滑块。</p>
 */
const props = withDefaults(
  defineProps<{
    /** app.yaml login.thirdPartyCaptcha */
    config?: ThirdPartyCaptchaConfig;
    /** 登录请求进行中时禁用交互 */
    disabled?: boolean;
  }>(),
  { config: () => ({}), disabled: false }
);

const emit = defineEmits<{ (e: "success", token: string): void }>();

const { t } = useI18n();

const containerRef = ref<HTMLElement>();
const triggerRef = ref<{ $el?: HTMLElement } | HTMLElement>();
const state = ref<"idle" | "loading" | "ready" | "error">("idle");
const solved = ref(false);
const token = ref("");

const resolved = computed(() => resolveThirdPartyCaptcha(props.config));
const provider = computed<ThirdPartyCaptchaProvider | "">(() => resolved.value.provider);

const triggerLabel = computed(() => {
  if (solved.value) {
    return t("menu.login.captchaPassed");
  }
  return t("menu.login.captchaStart");
});

/** 服务商脚本地址（固定官方 CDN，不走第三方镜像） */
const SCRIPTS: Record<ThirdPartyCaptchaProvider, string> = {
  aliyun: "https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js",
  geetest: "https://static.geetest.com/v4/gt4.js",
  tencent: "https://turing.captcha.qcloud.com/TCaptcha.js",
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
};

/** 全局 SDK 对象名（用于等待脚本就绪） */
const GLOBALS: Record<ThirdPartyCaptchaProvider, string> = {
  aliyun: "initAliyunCaptcha",
  geetest: "initGeetest4",
  tencent: "TencentCaptcha",
  turnstile: "turnstile",
};

/** 同一脚本只加载一次：多次进出登录页不重复插入 <script> */
const scriptCache = new Map<string, Promise<void>>();

/** 服务商实例（销毁时按类型调用对应方法） */
let gtInstance: GeetestInstance | null = null;
let aliyunInstance: AliyunInstance | null = null;
let turnstileWidgetId: string | null = null;
let disposed = false;

interface GeetestValidate {
  lot_number: string;
  captcha_output: string;
  pass_token: string;
  gen_time: string;
}

interface GeetestInstance {
  showBox?: () => void;
  getValidate?: () => GeetestValidate;
  onSuccess?: (cb: () => void) => void;
  onError?: (cb: () => void) => void;
  destroy?: () => void;
}

interface AliyunInstance {
  destroy?: () => void;
}

/** 服务商 SDK 挂到 window 上的入口集合 */
interface CaptchaSdkWindow {
  initAliyunCaptcha?: (options: Record<string, unknown>) => void;
  initGeetest4?: (options: Record<string, unknown>, callback: (captcha: GeetestInstance) => void) => void;
  TencentCaptcha?: new (appId: string, callback: (res: TencentResult) => void, options?: Record<string, unknown>) => {
    show?: () => void;
    destroy?: () => void;
  };
  turnstile?: {
    render: (el: HTMLElement, options: Record<string, unknown>) => string;
    reset: (id: string) => void;
    remove: (id: string) => void;
  };
}

interface TencentResult {
  ret?: number;
  ticket?: string;
  randstr?: string;
}

const sdk = (): CaptchaSdkWindow => window as unknown as CaptchaSdkWindow;

/**
 * 按需加载服务商脚本，同一地址只加载一次。
 *
 * @param src 脚本地址
 * @returns 加载完成的 Promise（失败 reject）
 */
function loadScript(src: string): Promise<void> {
  const cached = scriptCache.get(src);
  if (cached) {
    return cached;
  }
  const task = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptCache.delete(src);
      reject(new Error(`验证码脚本加载失败: ${src}`));
    };
    document.head.appendChild(script);
  });
  scriptCache.set(src, task);
  return task;
}

/**
 * 等待全局 SDK 对象出现（脚本 onload 后仍可能异步注入）。
 *
 * @param name 全局对象名
 * @param timeout 超时毫秒
 * @returns 就绪 Promise
 */
async function waitGlobal(name: string, timeout = 10000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if ((window as unknown as Record<string, unknown>)[name]) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`验证码脚本未就绪: ${name}`);
}

/** 标记通过并把凭证抛给登录表单 */
function markSolved(value: string) {
  if (disposed || !value) {
    return;
  }
  solved.value = true;
  token.value = value;
  state.value = "ready";
  emit("success", value);
}

/** 清空本地通过状态（不影响服务商实例，凭证由服务端一次性消费） */
function clearSolved() {
  solved.value = false;
  token.value = "";
}

/** 重置：登录/发信失败或切换登录方式后重新验证 */
function reset() {
  clearSolved();
  if (state.value === "error") {
    return;
  }
  switch (provider.value) {
    case "turnstile":
      if (turnstileWidgetId) {
        sdk().turnstile?.reset(turnstileWidgetId);
      }
      break;
    case "geetest":
      gtInstance?.destroy?.();
      gtInstance = null;
      void mountGeetest();
      break;
    case "aliyun":
      aliyunInstance?.destroy?.();
      aliyunInstance = null;
      void mountAliyun();
      break;
    default:
      break;
  }
}

/** 触发元素：阿里云需要真实 DOM 元素绑定事件 */
function triggerElement(): HTMLElement | null {
  const instance = triggerRef.value;
  if (!instance) {
    return null;
  }
  return instance instanceof HTMLElement ? instance : instance.$el ?? null;
}

/** 用户点击「开始验证」 */
function handleTrigger() {
  if (solved.value || props.disabled) {
    return;
  }
  if (provider.value === "geetest") {
    gtInstance?.showBox?.();
  } else if (provider.value === "tencent") {
    openTencent();
  }
  // 阿里云：SDK 已把弹层绑定到触发按钮上，这里不再重复打开
}

/** 腾讯云：每次点击新建实例，解出后回调给出 ticket/randstr */
function openTencent() {
  const TencentCaptcha = sdk().TencentCaptcha;
  if (!TencentCaptcha) {
    return;
  }
  const appId = String(props.config?.appId || "");
  const captcha = new TencentCaptcha(
    appId,
    (res: TencentResult) => {
      if (res && res.ret === 0 && res.ticket) {
        markSolved(JSON.stringify({ ticket: res.ticket, randstr: res.randstr ?? "" }));
      }
    },
    { type: "popup", showHeader: false }
  );
  captcha.show?.();
}

/** 阿里云验证码 2.0：embed/popup 由 SDK 渲染，回调返回 captchaVerifyParam */
function mountAliyun() {
  const init = sdk().initAliyunCaptcha;
  const container = containerRef.value;
  const button = triggerElement();
  const config = props.config || {};
  if (!init || !container || !button) {
    state.value = "error";
    return;
  }
  try {
    init({
      SceneId: String(config.sceneId || ""),
      prefix: String(config.prefix || ""),
      mode: "popup",
      element: container,
      button,
      language: String(config.language || "zh"),
      captchaVerifyCallback: (captchaVerifyParam: string) => {
        markSolved(captchaVerifyParam);
        // 服务端在登录/发信时真正校验一次，这里只负责放行前端交互
        return { captchaResult: true, bizResult: true };
      },
      onBizResultCallback: () => undefined,
      getInstance: (instance: AliyunInstance) => {
        aliyunInstance = instance;
      },
      slideStyle: { width: 360, height: 40 },
    });
    state.value = "ready";
  } catch {
    state.value = "error";
  }
}

/** 极验 4 代：float/popup 形态，onSuccess 后 getValidate 拿到四项凭证 */
async function mountGeetest() {
  const init = sdk().initGeetest4;
  if (!init || !containerRef.value) {
    state.value = "error";
    return;
  }
  const config = props.config || {};
  await new Promise<void>((resolve) => {
    try {
      init(
        {
          captchaId: String(config.captchaId || ""),
          product: String(config.product || "float"),
          language: String(config.language || "zho"),
          hideBar: ["close"],
        },
        (captcha: GeetestInstance) => {
          gtInstance = captcha;
          captcha.onSuccess?.(() => {
            const validate = captcha.getValidate?.() as GeetestValidate | undefined;
            if (!validate) {
              state.value = "error";
              return;
            }
            markSolved(
              JSON.stringify({
                lot_number: validate.lot_number,
                captcha_output: validate.captcha_output,
                pass_token: validate.pass_token,
                gen_time: validate.gen_time,
              })
            );
          });
          captcha.onError?.(() => {
            state.value = "error";
          });
          state.value = "ready";
          resolve();
        }
      );
    } catch {
      state.value = "error";
      resolve();
    }
  });
}

/** Cloudflare Turnstile：显式渲染到容器，回调即 token */
function mountTurnstile() {
  const turnstile = sdk().turnstile;
  const container = containerRef.value;
  if (!turnstile || !container) {
    state.value = "error";
    return;
  }
  const config = props.config || {};
  turnstileWidgetId = turnstile.render(container, {
    sitekey: String(config.siteKey || ""),
    language: String(config.language || "zh-CN"),
    theme: "light",
    callback: (value: string) => markSolved(value),
    "expired-callback": () => clearSolved(),
    "error-callback": () => {
      state.value = "error";
    },
  });
  state.value = "ready";
}

/** 按服务商挂载 widget */
async function mount() {
  if (!resolved.value.ready || disposed) {
    return;
  }
  state.value = "loading";
  try {
    await loadScript(SCRIPTS[provider.value as ThirdPartyCaptchaProvider]);
    await waitGlobal(GLOBALS[provider.value as ThirdPartyCaptchaProvider]);
    await nextTick();
    if (disposed) {
      return;
    }
    switch (provider.value) {
      case "aliyun":
        mountAliyun();
        break;
      case "geetest":
        await mountGeetest();
        break;
      case "tencent":
        // 腾讯云在点击时实例化，这里只等脚本就绪
        state.value = "ready";
        break;
      case "turnstile":
        mountTurnstile();
        break;
      default:
        state.value = "idle";
    }
  } catch {
    state.value = "error";
  }
}

/** 卸载时清掉实例与 DOM，避免回到登录页时残留旧 widget */
function destroy() {
  disposed = true;
  try {
    if (turnstileWidgetId) {
      sdk().turnstile?.remove(turnstileWidgetId);
      turnstileWidgetId = null;
    }
    gtInstance?.destroy?.();
    gtInstance = null;
    aliyunInstance?.destroy?.();
    aliyunInstance = null;
  } catch {
    /* 卸载失败不影响页面卸载 */
  }
}

onMounted(() => {
  disposed = false;
  void mount();
});

watch(
  () => [resolved.value.provider, resolved.value.ready] as const,
  () => {
    destroy();
    disposed = false;
    clearSolved();
    state.value = "idle";
    void mount();
  }
);

onBeforeUnmount(destroy);

defineExpose({ reset, solved, token });
</script>

<style scoped lang="scss">
.third-captcha {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}

.third-captcha__stage {
  min-height: 0;
  display: flex;
  justify-content: center;
}

.third-captcha.is-inline .third-captcha__stage {
  min-height: 65px;
}

.third-captcha__trigger {
  width: 100%;
  height: 40px;
  border-radius: var(--radius-md, 8px);
}

.third-captcha__tip {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-color-danger);
}

.third-captcha__tip.is-passed {
  color: var(--el-color-success);
}
</style>
