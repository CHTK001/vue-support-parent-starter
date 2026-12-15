<template>
  <div class="third-bind">
    <header class="third-bind__header">
      <div class="third-bind__heading">
        <span class="third-bind__mark" aria-hidden="true">
          <el-icon :size="22"><Connection /></el-icon>
        </span>
        <div>
          <h3 class="third-bind__title">第三方账号</h3>
          <p class="third-bind__subtitle">绑定后可使用第三方账号快捷登录，来源与登录页保持同步。</p>
        </div>
      </div>
      <div v-if="!loading && !loadError" class="third-bind__summary" aria-live="polite">
        <span class="third-bind__summary-item">
          <strong>{{ boundCount }}</strong>
          已绑定
        </span>
        <span class="third-bind__summary-divider" aria-hidden="true"></span>
        <span class="third-bind__summary-item">{{ providers.length }} 个可用来源</span>
      </div>
    </header>

    <el-skeleton v-if="loading" :rows="3" animated class="third-bind__skeleton" />

    <div v-else-if="loadError" class="third-bind__state" role="alert">
      <el-icon :size="28" class="third-bind__state-icon"><WarningFilled /></el-icon>
      <p class="third-bind__state-title">第三方账号加载失败</p>
      <p class="third-bind__state-desc">请检查网络或联系管理员后重试。</p>
      <el-button type="primary" plain :icon="RefreshRight" @click="refresh">重新加载</el-button>
    </div>

    <el-empty
      v-else-if="!providers.length"
      description="暂无可用的第三方登录来源"
      :image-size="72"
      class="third-bind__empty"
    />

    <template v-else>
      <div class="third-bind__grid">
        <article
          v-for="p in providers"
          :key="p"
          class="provider-card"
          :class="{ 'is-bound': isBound(p) }"
        >
          <div class="provider-card__top">
            <span class="provider-card__logo" :class="`provider-card__logo--${p}`">
              <span
                v-if="p === 'github'"
                class="provider-card__logo-mask"
                :style="{ maskImage: `url(${githubIcon})` }"
                role="img"
                aria-label="GitHub 图标"
              ></span>
              <img
                v-else-if="providerIcon(p)"
                class="provider-card__logo-img"
                :src="providerIcon(p)"
                :alt="`${label(p)} 图标`"
                draggable="false"
              />
              <el-icon v-else :size="22"><Connection /></el-icon>
            </span>
            <span class="provider-card__status" :class="isBound(p) ? 'is-bound' : 'is-unbound'" role="status">
              <el-icon v-if="isBound(p)" :size="13"><CircleCheckFilled /></el-icon>
              <span v-else class="provider-card__status-dot" aria-hidden="true"></span>
              {{ isBound(p) ? "已绑定" : "未绑定" }}
            </span>
          </div>

          <h4 class="provider-card__name">{{ label(p) }}</h4>
          <p class="provider-card__desc">{{ description(p) }}</p>

          <div class="provider-card__footer">
            <span class="provider-card__hint">{{ isBound(p) ? "可用于快捷登录" : "绑定后可使用快捷登录" }}</span>
            <el-button
              v-if="!isBound(p)"
              type="primary"
              plain
              size="small"
              :loading="acting === p"
              @click="handleBind(p)"
            >
              绑定
            </el-button>
            <el-button
              v-else
              type="danger"
              plain
              size="small"
              :loading="acting === p"
              @click="handleUnbind(p)"
            >
              解绑
            </el-button>
          </div>
        </article>
      </div>

      <div class="third-bind__notice">
        <el-icon :size="15" aria-hidden="true"><Lock /></el-icon>
        <span>解绑后将无法使用该第三方账号登录，请确保已设置登录密码。</span>
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { CircleCheckFilled, Connection, Lock, RefreshRight, WarningFilled } from "@element-plus/icons-vue";
import giteeIcon from "../../../assets/third-party/gitee.svg?url";
import githubIcon from "../../../assets/third-party/github.svg?url";
import googleIcon from "../../../assets/third-party/google.svg?url";
import microsoftIcon from "../../../assets/third-party/microsoft.svg?url";
import {
  msgError,
  msgSuccess,
  msgBox,
  takeThirdCallbackParams,
  THIRD_PARTY_POPUP_CHANNEL_PREFIX,
  THIRD_PARTY_POPUP_CALLBACK_EVENT,
} from "@repo/core";
import {
  getThirdPartyProviders,
  thirdBindCode,
  thirdBindInfo,
  thirdUnbind,
} from "@repo/core";

const LABELS: Record<string, string> = {
  gitee: "Gitee",
  github: "GitHub",
  google: "Google",
  oidc: "OIDC",
  wechat: "微信",
  wechat_mp: "微信公众号",
  wechat_enterprise: "企业微信",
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

const PROVIDER_META: Record<string, { description: string }> = {
  gitee: { description: "使用 Gitee 账号快捷登录" },
  github: { description: "使用 GitHub 账号快捷登录" },
  google: { description: "使用 Google 账号快捷登录" },
  oidc: { description: "使用企业统一身份账号登录" },
  wechat: { description: "使用微信账号快捷登录" },
  wechat_mp: { description: "使用微信公众号账号登录" },
  wechat_enterprise: { description: "使用企业微信账号登录" },
  qq: { description: "使用 QQ 账号快捷登录" },
  alipay: { description: "使用支付宝账号快捷登录" },
  dingtalk: { description: "使用钉钉账号快捷登录" },
  weibo: { description: "使用微博账号快捷登录" },
  baidu: { description: "使用百度账号快捷登录" },
  microsoft: { description: "使用微软账号快捷登录" },
  taobao: { description: "使用淘宝账号快捷登录" },
  douyin: { description: "使用抖音账号快捷登录" },
  feishu: { description: "使用飞书账号快捷登录" },
};

const PROVIDER_ICONS: Record<string, string> = {
  gitee: giteeIcon,
  github: githubIcon,
  google: googleIcon,
  microsoft: microsoftIcon,
};

const providers = ref<string[]>([]);
const bound = ref<string[]>([]);
const loading = ref(true);
const loadError = ref(false);
const acting = ref("");
const router = useRouter();

const boundCount = computed(() => bound.value.filter((item) => providers.value.includes(item)).length);

function isBound(provider: string): boolean {
  return bound.value.includes(provider.toLowerCase());
}

function providerIcon(provider: string): string | undefined {
  return PROVIDER_ICONS[provider];
}

function description(provider: string): string {
  return PROVIDER_META[provider]?.description || "使用该第三方账号快捷登录";
}

interface BindPopupCallback {
  redirectParam: string;
  bindToken: string;
  thirdMsg: string;
  redirect: string;
}

interface BindPopupSession {
  id: string;
  loginType: string;
  popup: Window;
  timer: number;
  channel: BroadcastChannel | null;
}

interface BindPopupMessage {
  type: typeof THIRD_PARTY_POPUP_CALLBACK_EVENT;
  popupId: string;
  callback: BindPopupCallback;
}

let activePopup: BindPopupSession | null = null;

function label(p: string): string {
  return LABELS[p] ?? p;
}

function unwrap<T>(res: unknown): T | null {
  const data = (res as { data?: unknown })?.data;
  return (data ?? res ?? null) as T | null;
}

async function refresh(): Promise<void> {
  loading.value = true;
  loadError.value = false;
  try {
    const [pRes, bRes] = await Promise.all([getThirdPartyProviders(), thirdBindInfo()]);
    const p = unwrap<string[]>(pRes);
    const b = unwrap<string[]>(bRes);
    providers.value = Array.isArray(p) ? p.map((item) => String(item).toLowerCase()) : [];
    bound.value = Array.isArray(b) ? b.map((item) => String(item).toLowerCase()) : [];
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

function closeActivePopup(): void {
  if (!activePopup) return;
  window.clearInterval(activePopup.timer);
  activePopup.channel?.close();
  try {
    activePopup.popup.close();
  } catch {
    // 忽略已被浏览器关闭的窗口。
  }
  activePopup = null;
  acting.value = "";
}

async function acceptBindCallback(popupId: string, value: unknown): Promise<void> {
  const session = activePopup;
  if (!session || session.id !== popupId || !value || typeof value !== "object") return;
  const callback = value as Partial<BindPopupCallback>;
  if (
    typeof callback.redirectParam !== "string" ||
    typeof callback.bindToken !== "string" ||
    typeof callback.thirdMsg !== "string" ||
    typeof callback.redirect !== "string"
  ) return;

  closeActivePopup();
  if (callback.thirdMsg) {
    msgError(callback.thirdMsg);
    return;
  }
  await refresh();
  if (bound.value.includes(session.loginType.toLowerCase())) {
    msgSuccess(`${label(session.loginType)} 绑定成功`);
  } else {
    msgError("未检测到绑定结果，请刷新后确认");
  }
}

function createPopupId(): string {
  try {
    if (typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  } catch {
    // HTTP 内网环境可能不开放 randomUUID；流程 ID 仅用于消息关联。
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function handlePopupMessage(event: MessageEvent<unknown>): void {
  if (event.origin !== window.location.origin || !event.data || typeof event.data !== "object") return;
  const data = event.data as Partial<BindPopupMessage>;
  if (data.type !== THIRD_PARTY_POPUP_CALLBACK_EVENT || !activePopup || event.source !== activePopup.popup) return;
  void acceptBindCallback(data.popupId || "", data.callback);
}

async function handleBind(loginType: string): Promise<void> {
  acting.value = loginType;
  const popupId = createPopupId();
  const popup = window.open("about:blank", `third-party-bind-${popupId}`, "popup,width=640,height=760,resizable=yes,scrollbars=yes");
  if (!popup) {
    acting.value = "";
    msgError("授权窗口被浏览器拦截，请允许此站点打开弹窗后重试");
    return;
  }
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(`${THIRD_PARTY_POPUP_CHANNEL_PREFIX}${popupId}`);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as Partial<BindPopupMessage> | null;
      if (data?.type === THIRD_PARTY_POPUP_CALLBACK_EVENT && data.popupId === popupId) {
        void acceptBindCallback(popupId, data.callback);
      }
    };
  } catch {
    // 不支持 BroadcastChannel 时使用同源 window.opener 消息。
  }
  const timer = window.setInterval(() => {
    if (popup.closed && activePopup?.id === popupId) closeActivePopup();
  }, 500);
  activePopup = { id: popupId, loginType, popup, timer, channel };
  try {
    const callbackUrl = new URL(`${window.location.origin}${window.location.pathname}`);
    callbackUrl.searchParams.set("oauthPopupId", popupId);
    const callback = callbackUrl.toString();
    const res = await thirdBindCode({ loginType, thirdType: "0", loginCode: "", callback });
    const url = unwrap<string>(res);
    if (typeof url === "string" && url) {
      if (!popup.closed) popup.location.assign(url);
    } else {
      closeActivePopup();
      msgError("第三方绑定未配置或未启用，请联系管理员");
    }
  } catch (e) {
    closeActivePopup();
    msgError((e as Error)?.message || "第三方绑定失败");
  }
}

async function handleUnbind(loginType: string): Promise<void> {
  try {
    await msgBox(`解绑后将无法使用 ${label(loginType)} 登录，确认解绑？`, "解绑第三方账号", "确定", "取消", "warning");
  } catch {
    return;
  }
  acting.value = loginType;
  try {
    await thirdUnbind({ loginType });
    msgSuccess("解绑成功");
    await refresh();
  } catch (e) {
    msgError((e as Error)?.message || "解绑失败");
  } finally {
    acting.value = "";
  }
}

onMounted(() => {
  window.addEventListener("message", handlePopupMessage);
  // 三方绑定回跳错误提示：跨域回跳 flash 必丢，错误经 query（thirdMsg）携带；
  // 参数由 core 启动期快照（守卫 replace 可能清空 route.query），此处一次性取用。
  const third = takeThirdCallbackParams();
  if (third.thirdMsg) {
    msgError(third.thirdMsg);
    // 剥离 URL 残留参数，防刷新页面重复提示
    const current = router.currentRoute.value;
    const rest = { ...current.query };
    delete rest.thirdMsg;
    delete rest.redirectParam;
    delete rest.oauthPopupId;
    void router.replace({ path: current.path, query: rest, hash: current.hash });
  }
  void refresh();
});

onBeforeUnmount(() => {
  window.removeEventListener("message", handlePopupMessage);
  closeActivePopup();
});
</script>

<style scoped>
.third-bind {
  min-width: 0;
}

.third-bind__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 20px;
  margin-bottom: 16px;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-lg);
  background: var(--brand-50);
}

.third-bind__heading {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.third-bind__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  color: var(--brand-500);
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
}

.third-bind__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 16px;
  font-weight: 650;
  line-height: 1.4;
}

.third-bind__subtitle {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.third-bind__summary {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 12px;
  padding: 8px 12px;
  color: var(--text-secondary);
  font-size: 12px;
  white-space: nowrap;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.third-bind__summary-item {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.third-bind__summary strong {
  color: var(--brand-500);
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}

.third-bind__summary-divider {
  width: 1px;
  height: 14px;
  background: var(--border-default);
}

.third-bind__skeleton {
  padding: 18px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.third-bind__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 220px;
  padding: 28px;
  text-align: center;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.third-bind__state-icon {
  color: var(--status-warning);
}

.third-bind__state-title {
  margin: 12px 0 4px;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}

.third-bind__state-desc {
  margin: 0 0 16px;
  color: var(--text-secondary);
  font-size: 12px;
}

.third-bind__empty {
  min-height: 220px;
  padding: 28px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.third-bind__grid {
  display: grid;
  /* 固定列位而不是让单个来源铺满整行：宽屏 4 列、中屏 3 列、窄屏 2 列，
     只剩一个来源时也只占一格，避免一行一张卡片的拉伸感。 */
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 14px;
  padding: 14px;
  border-radius: var(--radius-lg);
  background: var(--bg-page);
}

.provider-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  transition: border-color 0.18s var(--ease-out), box-shadow 0.18s var(--ease-out), transform 0.18s var(--ease-out);
}

.provider-card:hover {
  border-color: var(--brand-400);
  box-shadow: var(--shadow-md);
  transform: translateY(-2px);
}

.provider-card.is-bound {
  border-color: color-mix(in srgb, var(--status-success) 34%, var(--border-default));
}

.provider-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.provider-card__logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  color: var(--brand-500);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-lg);
  background: var(--brand-50);
}

.provider-card__logo--github {
  color: var(--text-primary);
}

.provider-card__logo-img {
  width: 22px;
  height: 22px;
  object-fit: contain;
  pointer-events: none;
}

.provider-card__logo-mask {
  width: 22px;
  height: 22px;
  background: currentColor;
  mask-size: contain;
  mask-position: center;
  mask-repeat: no-repeat;
}

.provider-card__status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  font-size: 11px;
  line-height: 1.2;
  border-radius: 999px;
}

.provider-card__status.is-bound {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 10%, var(--bg-container));
}

.provider-card__status.is-unbound {
  color: var(--text-tertiary);
  background: var(--bg-hover);
}

.provider-card__status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.provider-card__name {
  margin: 14px 0 4px;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 650;
  line-height: 1.4;
}

.provider-card__desc {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.provider-card__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 16px;
}

.provider-card__hint {
  min-width: 0;
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 1.5;
}

.provider-card__footer .el-button {
  flex: 0 0 auto;
}

.third-bind__notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 16px;
  padding: 11px 13px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-hover);
}

.third-bind__notice .el-icon {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--text-tertiary);
}

@media (max-width: 720px) {
  .third-bind__header {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
  }

  .third-bind__summary {
    width: 100%;
    justify-content: center;
  }

  .third-bind__grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 420px) {
  .third-bind__mark {
    width: 38px;
    height: 38px;
  }

  .third-bind__heading {
    gap: 10px;
  }

  .provider-card__footer {
    align-items: stretch;
    flex-direction: column;
  }

  .provider-card__footer .el-button {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .provider-card {
    transition: none;
  }

  .provider-card:hover {
    transform: none;
  }
}
</style>
