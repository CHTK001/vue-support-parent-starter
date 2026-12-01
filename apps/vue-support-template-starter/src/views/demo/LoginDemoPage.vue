<script setup lang="ts">
/**
 * 登录页示例（文档站演示页，不连接后端）
 *
 * 视觉参考：萌宠风登录页（玻璃卡片 + 水滴圆角 + 漂浮装饰）。
 * 与参考实现的差异（按仓库规约）：
 *   - 交互全部使用 @repo/ui 的 Re* 组件，不用裸 input/button；
 *   - 颜色/圆角/阴影/缓动全部取 koi 令牌，无硬编码色值；
 *   - 提交只做本地校验并明确提示「演示页不提交」，不伪造登录成功、不写存储；
 *   - 尊重 prefers-reduced-motion，动画可被系统偏好关掉。
 */
import { computed, reactive, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReSwitch from "@repo/ui/re-switch";

const mode = ref<string | number | boolean>("login");
const isLogin = computed(() => mode.value === "login");
const modeOptions = [
  { label: "登录", value: "login" },
  { label: "注册", value: "register" },
];

const form = reactive({
  account: "",
  password: "",
  confirm: "",
  invite: "",
  remember: true,
  agree: false,
});
const errors = reactive<Record<string, string>>({});
const notice = ref("");

/** 本地密码强度：长度 + 大小写 + 数字 + 符号，四项各 1 分 */
const strength = computed(() => {
  const value = form.password;
  let score = 0;
  if (value.length >= 8) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^\w\s]/.test(value)) score += 1;
  return score;
});
const strengthPercent = computed(() => (strength.value / 4) * 100);
const strengthLabel = computed(() => ["未输入", "弱", "一般", "较强", "很强"][strength.value] ?? "");
const strengthTone = computed(() => (strength.value >= 3 ? "success" : strength.value === 2 ? "warning" : "error"));

function clearErrors(): void {
  for (const key of Object.keys(errors)) delete errors[key];
}

function validate(): boolean {
  clearErrors();
  const account = form.account.trim();
  if (!account) errors.account = "请输入邮箱或手机号";
  else if (!/^(\S+@\S+\.\S+|1\d{10})$/.test(account)) errors.account = "邮箱或手机号格式不正确";
  if (!form.password) errors.password = "请输入密码";
  else if (form.password.length < 6) errors.password = "密码至少 6 位";
  if (!isLogin.value) {
    if (!form.confirm) errors.confirm = "请再次输入密码";
    else if (form.confirm !== form.password) errors.confirm = "两次输入的密码不一致";
    if (!form.agree) errors.agree = "请先同意服务条款与隐私政策";
  }
  return Object.keys(errors).length === 0;
}

function submit(): void {
  if (!validate()) {
    notice.value = "请先修正表单中的问题。";
    return;
  }
  notice.value = "本地校验通过：演示页不连接后端，也不会写入登录态。";
}

function switchMode(): void {
  mode.value = isLogin.value ? "register" : "login";
}

/** 分段控件也能切模式：切换即清掉另一模式遗留的错误与提示，避免错误串页 */
watch(mode, () => {
  clearErrors();
  notice.value = "";
});

function backToDocs(): void {
  window.location.hash = "#/";
}
</script>

<template>
  <div class="login-demo">
    <span class="login-demo__blob login-demo__blob--a" aria-hidden="true"></span>
    <span class="login-demo__blob login-demo__blob--b" aria-hidden="true"></span>
    <span class="login-demo__drop" aria-hidden="true"></span>

    <section class="login-demo__card">
      <header class="login-demo__head">
        <span class="login-demo__mark" aria-hidden="true"></span>
        <h1 class="login-demo__title">{{ isLogin ? "欢迎回来" : "创建账户" }}</h1>
        <p class="login-demo__sub">{{ isLogin ? "登录后继续浏览组件文档" : "演示注册流程，不写入任何账号" }}</p>
      </header>

      <ReSegmented v-model="mode" :options="modeOptions" block aria-label="登录或注册" />

      <form class="login-demo__form" novalidate @submit.prevent="submit">
        <div class="login-demo__field">
          <span class="login-demo__label">邮箱或手机号</span>
          <ReInput v-model="form.account" placeholder="you@example.com" prefix-icon="Message" clearable aria-label="邮箱或手机号" />
          <span v-if="errors.account" class="login-demo__error">{{ errors.account }}</span>
        </div>

        <div class="login-demo__field">
          <span class="login-demo__label">密码</span>
          <ReInput v-model="form.password" type="password" show-password placeholder="至少 6 位" prefix-icon="Lock" aria-label="密码" />
          <span v-if="!isLogin" class="login-demo__strength" :data-tone="strengthTone">
            <span class="login-demo__strength-track" aria-hidden="true"><i :style="{ width: `${strengthPercent}%` }"></i></span>
            <em class="login-demo__strength-label">{{ strengthLabel }}</em>
          </span>
          <span v-if="errors.password" class="login-demo__error">{{ errors.password }}</span>
        </div>

        <div v-if="!isLogin" class="login-demo__field">
          <span class="login-demo__label">确认密码</span>
          <ReInput v-model="form.confirm" type="password" show-password placeholder="再次输入密码" prefix-icon="Lock" aria-label="确认密码" />
          <span v-if="errors.confirm" class="login-demo__error">{{ errors.confirm }}</span>
        </div>
        <div v-else class="login-demo__field">
          <span class="login-demo__label">邀请码（选填）</span>
          <ReInput v-model="form.invite" placeholder="没有邀请码可留空" prefix-icon="Ticket" aria-label="邀请码" />
        </div>

        <div class="login-demo__row">
          <span class="login-demo__remember">
            <ReSwitch v-model="form.remember" aria-label="记住我" />
            <span>记住我</span>
          </span>
          <ReButton text size="small" @click="notice = '演示页不提供找回密码。'">忘记密码？</ReButton>
        </div>

        <div v-if="!isLogin" class="login-demo__agree">
          <ReSwitch v-model="form.agree" aria-label="同意服务条款与隐私政策" />
          <span>我已阅读并同意服务条款和隐私政策</span>
        </div>
        <span v-if="!isLogin && errors.agree" class="login-demo__error">{{ errors.agree }}</span>

        <ReButton type="primary" size="large" native-type="submit" class="login-demo__submit">
          {{ isLogin ? "登录" : "注册" }}
        </ReButton>
      </form>

      <p class="login-demo__notice" role="status">
        {{ notice || "演示页：不连接后端，提交只做本地校验，不写入登录态。" }}
      </p>

      <footer class="login-demo__foot">
        <ReButton text size="small" @click="switchMode">
          {{ isLogin ? "还没有账户？立即注册" : "已有账户？立即登录" }}
        </ReButton>
        <ReButton text size="small" @click="backToDocs">← 返回组件文档</ReButton>
      </footer>
    </section>
  </div>
</template>

<style scoped>
/*
 * 独立演示页：本页不使用 koi 外壳，但颜色/圆角/阴影/间距全部取 koi 令牌，
 * 明暗主题跟随 tokens.css；除 transparent 关键字外无任何字面色值。
 */
.login-demo {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding: var(--space-7) var(--space-4);
  overflow: hidden;
  background:
    radial-gradient(1200px 620px at 12% -8%, color-mix(in srgb, var(--brand-500) 16%, transparent), transparent 62%),
    radial-gradient(900px 520px at 92% 108%, color-mix(in srgb, var(--status-warning) 12%, transparent), transparent 58%),
    var(--bg-page);
}

/* 漂浮装饰：两团柔光 + 一颗水滴，纯视觉，不接收指针事件 */
.login-demo__blob,
.login-demo__drop {
  position: absolute;
  pointer-events: none;
  z-index: 0;
}

.login-demo__blob {
  border-radius: 50%;
  background: color-mix(in srgb, var(--brand-500) 10%, transparent);
  filter: blur(2px);
  animation: login-demo-float 9s var(--ease-out, ease-in-out) infinite;
}

.login-demo__blob--a {
  top: 12%;
  left: 8%;
  width: 220px;
  height: 220px;
}

.login-demo__blob--b {
  right: 10%;
  bottom: 8%;
  width: 280px;
  height: 280px;
  background: color-mix(in srgb, var(--status-warning) 10%, transparent);
  animation-delay: -4s;
}

.login-demo__drop {
  top: 16%;
  right: 22%;
  width: 44px;
  height: 44px;
  border-radius: 50% 50% 50% var(--radius-sm);
  transform: rotate(45deg);
  background: color-mix(in srgb, var(--brand-500) 22%, transparent);
  animation: login-demo-float 7s var(--ease-out, ease-in-out) infinite;
  animation-delay: -2s;
}

.login-demo__card {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: min(420px, 100%);
  padding: var(--space-7) var(--space-6);
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter));
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--bg-container) 88%, transparent);
  box-shadow: var(--shadow-lg);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.login-demo__head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  text-align: center;
}

/* 品牌标记：渐变圆角块 + 内部留白，替代参考稿里的 logo 图片（无外部素材） */
.login-demo__mark {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-lg);
  background: var(--brand-gradient, var(--brand-500));
  box-shadow: var(--shadow-brand);
}

.login-demo__mark::after {
  content: "";
  display: block;
  width: 14px;
  height: 14px;
  margin: 15px;
  border-radius: 50%;
  background: var(--text-inverse);
  opacity: 0.9;
}

.login-demo__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.login-demo__sub {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 13px;
}

.login-demo__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.login-demo__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.login-demo__label {
  color: var(--text-secondary);
  font-size: 12px;
}

.login-demo__error {
  color: var(--status-error);
  font-size: 12px;
  line-height: 1.4;
}

/* 密码强度：轨道 + 三段色（弱/一般/较强），色值取状态令牌 */
.login-demo__strength {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.login-demo__strength-track {
  flex: 1;
  height: 4px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  overflow: hidden;
}

.login-demo__strength-track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--status-error);
  transition: width 180ms var(--ease-out, ease-out), background-color 180ms var(--ease-out, ease-out);
}

.login-demo__strength[data-tone="warning"] .login-demo__strength-track i {
  background: var(--status-warning);
}

.login-demo__strength[data-tone="success"] .login-demo__strength-track i {
  background: var(--status-success);
}

.login-demo__strength-label {
  flex: none;
  min-width: 3em;
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
  text-align: right;
}

.login-demo__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.login-demo__remember,
.login-demo__agree {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-secondary);
  font-size: 12px;
}

.login-demo__agree {
  align-items: flex-start;
  line-height: 1.5;
}

.login-demo__submit {
  width: 100%;
  margin-top: var(--space-1);
}

.login-demo__notice {
  min-height: 2.6em;
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--brand-500) 8%, transparent);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
}

.login-demo__foot {
  display: flex;
  justify-content: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

@keyframes login-demo-float {
  0%,
  100% {
    transform: translateY(0) rotate(0deg);
  }
  50% {
    transform: translateY(-18px) rotate(3deg);
  }
}

@media (max-width: 480px) {
  .login-demo {
    padding: var(--space-5) var(--space-3);
  }

  .login-demo__card {
    padding: var(--space-6) var(--space-4);
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-demo__blob,
  .login-demo__drop {
    animation: none;
  }

  .login-demo__strength-track i {
    transition: none;
  }
}
</style>
