<template>
  <div class="koi-error-page">
    <div class="koi-error-page__inner">
      <img class="koi-error-page__banner" :src="banner" :alt="code" />
      <div class="koi-error-page__caption">
        <div class="koi-error-page__code">{{ code }}</div>
        <p class="koi-error-page__msg">{{ message }}</p>
        <div class="koi-error-page__actions">
          <ReButton
            class="koi-error-btn koi-error-btn--primary"
            type="primary"
            icon="HomeFilled"
            @click="handleHome"
          >
            返回首页
          </ReButton>
          <ReButton
            class="koi-error-btn koi-error-btn--ghost"
            icon="ArrowLeft"
            @click="handleBack"
          >
            返回上页
          </ReButton>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts" name="KoiErrorPage">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { HOME_URL } from "@repo/config";
import img403 from "@repo/assets/images/error/403.png";
import img404 from "@repo/assets/images/error/404.png";
import img500 from "@repo/assets/images/error/500.png";

const route = useRoute();
const router = useRouter();

/**
 * 按 path / name 推断错误码
 * /403 → 403, /404 → 404, /500 → 500
 * 也可由 query.code 强制覆盖
 */
const code = computed<string>(() => {
  const q = route.query?.code;
  if (typeof q === "string" && /^\d{3}$/.test(q)) return q;
  const name = String(route.name ?? "");
  if (name === "403") return "403";
  if (name === "500") return "500";
  return "404";
});

const message = computed<string>(() => {
  switch (code.value) {
    case "403":
      return "您没有权限访问此页面";
    case "500":
      return "服务器开小差了，请稍后再试";
    default:
      return "您想看的页面不存在哟";
  }
});

const banner = computed(() => {
  switch (code.value) {
    case "403":
      return img403;
    case "500":
      return img500;
    default:
      return img404;
  }
});

const handleHome = () => router.replace(HOME_URL);
const handleBack = () => router.back();
</script>

<style scoped lang="scss">
.koi-error-page {
  width: 100vw;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(90% 70% at 50% 8%, var(--brand-50) 0%, transparent 62%),
    var(--bg-container);
}

.koi-error-page__inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
}

.koi-error-page__banner {
  max-width: 480px;
  width: 60vw;
  height: auto;
  border-radius: var(--radius-xl);
  filter: drop-shadow(0 18px 32px color-mix(in srgb, var(--overlay-bg) 55%, transparent));
  user-select: none;
}

.koi-error-page__caption {
  text-align: center;
}

.koi-error-page__code {
  font-size: 32px;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: 4px;
}

.koi-error-page__msg {
  margin: 8px 0 24px;
  font-size: 14px;
  color: var(--text-secondary);
}

.koi-error-page__actions {
  display: flex;
  gap: 12px;
  justify-content: center;
}

.koi-error-btn {
  border-radius: var(--radius-lg);
  transition:
    background-color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);
}

.koi-error-btn:hover {
  transform: translateY(-1px);
}

.koi-error-btn:active {
  transform: translateY(0);
}

.koi-error-btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.koi-error-btn--primary {
  color: var(--text-inverse);
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
  box-shadow: 0 6px 16px color-mix(in srgb, var(--el-color-primary) 24%, transparent);
}

.koi-error-btn--primary:hover,
.koi-error-btn--primary:focus {
  color: var(--text-inverse);
  background: var(--el-color-primary-dark-2);
  border-color: var(--el-color-primary-dark-2);
  box-shadow: 0 10px 22px color-mix(in srgb, var(--el-color-primary) 32%, transparent);
}

.koi-error-btn--primary:active {
  background: var(--el-color-primary-dark-2);
  border-color: var(--el-color-primary-dark-2);
  box-shadow: 0 4px 10px color-mix(in srgb, var(--el-color-primary) 22%, transparent);
}

.koi-error-btn--primary:focus-visible {
  box-shadow: var(--focus-ring), 0 6px 16px color-mix(in srgb, var(--el-color-primary) 24%, transparent);
}

.koi-error-btn--ghost {
  color: var(--text-primary);
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  box-shadow: var(--shadow-sm);
}

.koi-error-btn--ghost:hover,
.koi-error-btn--ghost:focus {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
  box-shadow: var(--shadow-md);
}

.koi-error-btn--ghost:active {
  background: var(--el-color-primary-light-8);
  border-color: var(--el-color-primary-light-7);
  box-shadow: var(--shadow-sm);
}

.koi-error-btn--ghost:focus-visible {
  box-shadow: var(--focus-ring), var(--shadow-sm);
}

@media (prefers-reduced-motion: reduce) {
  .koi-error-btn {
    transition: none;
  }
  .koi-error-btn:hover,
  .koi-error-btn:active {
    transform: none;
  }
}
</style>
