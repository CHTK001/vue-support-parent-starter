<template>
  <div class="login-page-container">
    <LoginToolbar :legacy="loginStyle === 'default'" />

    <Suspense>
      <component :is="loginStyleComp" />
      <template #fallback>
        <!-- 登录样式是异步块：加载期间给一个与登录页同底的轻量占位，避免闪白 -->
        <div class="login-suspense" aria-live="polite" aria-busy="true">
          <span class="login-suspense__dot"></span>
          <span class="login-suspense__dot"></span>
          <span class="login-suspense__dot"></span>
        </div>
      </template>
    </Suspense>
  </div>
</template>

<script lang="ts" setup>
import { shallowRef, watchEffect, defineAsyncComponent } from "vue";
import { storeToRefs } from "pinia";
import useGlobalStore from "@repo/pinia/modules/global";
import { resolveLoginStyle } from "./loginStyles";
import LoginToolbar from "./components/LoginToolbar.vue";

const globalStore = useGlobalStore();
const { loginStyle } = storeToRefs(globalStore);

const loginStyleComp = shallowRef(defineAsyncComponent(resolveLoginStyle("default")));

watchEffect(() => {
  const loader = resolveLoginStyle(loginStyle.value);
  loginStyleComp.value = defineAsyncComponent(loader);
});
</script>

<style scoped>
.login-page-container {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}

/* 登录样式块加载占位：与登录页同色，避免白闪 */
.login-suspense {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: var(--el-bg-color-page);
}

.login-suspense__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-color-primary);
  opacity: 0.35;
  animation: login-suspense-pulse 1s ease-in-out infinite;
}

.login-suspense__dot:nth-child(2) {
  animation-delay: 0.16s;
}

.login-suspense__dot:nth-child(3) {
  animation-delay: 0.32s;
}

@keyframes login-suspense-pulse {
  0%,
  100% {
    opacity: 0.25;
    transform: translateY(0);
  }

  50% {
    opacity: 1;
    transform: translateY(-4px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-suspense__dot {
    animation: none;
    opacity: 0.6;
  }
}
</style>

<style lang="scss">
/**
 * 登录页输入框：聚焦不发光、不换边框。
 *
 * <p>monitor 的 app 级 telemetry.css 用 `!important` 给
 * `.el-input.is-focus .el-input__wrapper` 加了品牌色内描边 + 光晕，
 * 组件 scoped 规则在构建顺序上可能压不住。这里用非 scoped 的更高特异性
 * 统一兜底：hover / focus / focus-visible 都保持默认浅边框。</p>
 *
 * <p>排除 `.is-error`：校验失败仍要红框，否则用户看不到哪一项错了。</p>
 */
.login-page-container {
  .el-form-item:not(.is-error) .login-input .el-input__wrapper,
  .el-form-item:not(.is-error) .login-input .el-input__wrapper:hover,
  .el-form-item:not(.is-error) .login-input .el-input__wrapper.is-focus,
  .el-form-item:not(.is-error) .login-input .el-input.is-focus .el-input__wrapper {
    border-color: var(--el-border-color-lighter) !important;
    box-shadow: none !important;
  }

  .login-input input,
  .login-input input:hover,
  .login-input input:focus,
  .login-input input:focus-visible {
    outline: none !important;
    box-shadow: none !important;
  }
}
</style>
