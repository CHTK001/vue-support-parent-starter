<script setup lang="ts">
/**
 * 顶栏签到入口（`@pages/signin` 安装期注册，key=signin）
 *
 * <p>状态全部来自后端：`/signin/today/{userId}` 判今日是否已签，
 * 点击未签时调用 `/signin/do` 真实签到，已签则跳签到页。
 * 取数失败只显示「签到状态不可用」，不猜测「已签」或「未签」。</p>
 */
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Calendar, CircleCheckFilled } from "@element-plus/icons-vue";
import { message, useSocketService } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import { checkToday, doSignIn } from "../api/signinApi";

const router = useRouter();
const userStore = useUserStore();
const userId = computed(
  () => userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId,
);

/** null = 尚未取到（加载中或失败），不得当作「未签」渲染 */
const signed = ref<boolean | null>(null);
const streak = ref(0);
const loading = ref(false);
const failed = ref(false);
/** 读屏播报（aria-live），与 toast 同源文案 */
const announce = ref("");

const tip = computed(() => {
  if (loading.value) return "签到状态加载中…";
  if (signed.value === true) return `今日已签到 · 连续 ${streak.value} 天`;
  if (signed.value === false) return "每日签到";
  return failed.value ? "签到状态不可用，点击重试" : "每日签到";
});
const ariaLabel = computed(() => (signed.value === true ? "今日已签到" : "每日签到"));

async function refresh() {
  if (!userId.value) return;
  loading.value = true;
  failed.value = false;
  try {
    const res = await checkToday(userId.value);
    signed.value = res?.data?.signed ?? null;
  } catch {
    failed.value = true;
    signed.value = null;
  } finally {
    loading.value = false;
  }
}

async function onClick() {
  if (loading.value) return;
  if (!userId.value) {
    message.warning("未获取到当前用户，无法签到");
    announce.value = "未获取到当前用户，无法签到";
    return;
  }
  // 状态未知（加载失败）时先重试判定，不能直接签到——否则「已签」用户会被误打一次请求
  if (signed.value === null) {
    await refresh();
    if (signed.value === null) {
      message.warning(tip.value);
      return;
    }
  }
  if (signed.value === true) {
    void router.push("/signin/mine").catch(() => {});
    return;
  }
  loading.value = true;
  try {
    const res = await doSignIn(userId.value);
    const result = res?.data;
    if (result?.success) {
      signed.value = true;
      streak.value = result.streak ?? 0;
      const okText = `签到成功！获得 ${result.todayPoints ?? 0} 积分，连续 ${result.streak ?? 0} 天`;
      message.success(okText);
      announce.value = okText;
    } else if (result?.alreadySigned) {
      // 幂等返回：以服务端结果为准，不再反复刷新造成状态抖动
      signed.value = true;
      if (typeof result.streak === "number") streak.value = result.streak;
      message.info(result.msg || "今日已签到");
      announce.value = result.msg || "今日已签到";
    } else {
      message.warning(result?.msg ?? "签到失败");
      announce.value = result?.msg ?? "签到失败";
      await refresh();
    }
  } catch (e) {
    const errText = (e as Error)?.message ?? "签到失败";
    message.error(errText);
    announce.value = errText;
  } finally {
    loading.value = false;
  }
}

// 与签到页同源：页面签到成功后 socket 推送 signin:done，顶栏跟随刷新，避免两处状态不一致
const socket = useSocketService();
let unsubSignIn: (() => void) | null = null;
function onSignInDone(msg: unknown) {
  const payload = (msg as { data?: Record<string, unknown> } | null)?.data;
  if (!payload) return;
  const payloadUserId = Number(
    payload.userId ?? (payload.result as Record<string, unknown> | undefined)?.userId ?? 0,
  );
  if (payloadUserId && userId.value && payloadUserId !== Number(userId.value)) return;
  void refresh();
}

onMounted(() => {
  void refresh();
  unsubSignIn = socket?.subscribe?.("signin", "done", onSignInDone) ?? null;
});
onUnmounted(() => {
  unsubSignIn?.();
  unsubSignIn = null;
});
</script>

<template>
  <el-tooltip v-if="!!userId" :content="tip" placement="bottom" :show-after="200">
    <button
      type="button"
      class="signin-entry"
      :class="{ 'is-done': signed === true, 'is-loading': loading }"
      :aria-label="ariaLabel"
      :aria-busy="loading ? 'true' : 'false'"
      @click="onClick"
    >
      <el-icon v-if="signed === true" class="signin-entry__icon">
        <CircleCheckFilled />
      </el-icon>
      <el-icon v-else class="signin-entry__icon">
        <Calendar />
      </el-icon>
      <span v-if="signed === false" class="signin-entry__dot" aria-hidden="true" />
    </button>
  </el-tooltip>
  <span class="signin-entry__sr" role="status" aria-live="polite">{{ announce }}</span>
</template>

<style scoped>
.signin-entry {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary, inherit);
  cursor: pointer;
  transition: background-color var(--ease-out, 160ms ease), color var(--ease-out, 160ms ease);
}

.signin-entry:hover {
  background: var(--bg-hover, rgba(0, 0, 0, 0.06));
  color: var(--text-primary, inherit);
}

.signin-entry.is-done {
  color: var(--brand-500, var(--el-color-primary));
}

.signin-entry:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring, inset 0 0 0 3px rgba(64, 128, 255, 0.35));
}

.signin-entry__icon {
  font-size: 18px;
}

.signin-entry__dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-500, var(--el-color-primary));
}

.signin-entry.is-loading {
  opacity: 0.6;
}

@media (prefers-reduced-motion: reduce) {
  .signin-entry {
    transition: none;
  }
}

.signin-entry__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
</style>
