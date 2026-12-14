<script setup lang="ts">
/**
 * 签到经验等级卡片组件
 *
 * <p>展示用户头像、当前等级与称号、经验进度条，并提供签到动作。
 * 经验（XP）口径 = 累计签到积分，等级规则与经验开关由管理端配置。
 * 升级反馈由父组件传入：{@code levelUp} 控制升级横幅，{@code gainedXp} 控制经验飘字。</p>
 */
import { computed } from "vue";
import ReButton from "@repo/ui/re-button";
import ReProgress from "@repo/ui/re-progress";
import { Calendar, Check } from "@element-plus/icons-vue";
import type { SignInLevelState } from "../api/types";

const props = defineProps<{
  /** 经验等级快照 */
  state: SignInLevelState;
  /** 今日是否已签到 */
  signed: boolean;
  /** 签到请求进行中 */
  signing: boolean;
  /** 用户头像地址 */
  avatar?: string;
  /** 用户显示名 */
  userName?: string;
  /** 本次签到是否触发升级（父组件控制展示时长） */
  levelUp: boolean;
  /** 本次签到获得的经验，大于 0 时展示飘字 */
  gainedXp: number;
}>();

const emit = defineEmits<{
  /** 点击签到 */
  (e: "sign-in"): void;
}>();

const initial = computed(() => (props.userName ?? "").trim().charAt(0).toUpperCase() || "U");

const progress = computed(() => Math.max(0, Math.min(100, props.state.progress ?? 0)));

const xpText = computed(() => {
  const state = props.state;
  if (state.maxLevel || state.nextLevelXp == null) {
    return `${state.xp ?? 0} XP`;
  }
  return `${state.xp ?? 0} / ${state.nextLevelXp} XP`;
});

const remainingXp = computed(() => {
  const state = props.state;
  if (state.maxLevel || state.nextLevelXp == null) {
    return 0;
  }
  return Math.max(0, state.nextLevelXp - (state.xp ?? 0));
});

const actionLabel = computed(() => {
  if (props.signed) {
    return "Checked in today";
  }
  if (props.signing) {
    return "Checking in...";
  }
  const xp = props.state.signInXp ?? 0;
  return xp > 0 ? `Check in +${xp} XP` : "Check in";
});

const progressAriaLabel = computed(
  () => `Lv.${props.state.level}，${props.state.xp ?? 0}/${props.state.nextLevelXp ?? props.state.xp ?? 0} XP`,
);

const milestoneHint = computed(() => {
  const state = props.state;
  const parts: string[] = [];
  if (state.nextStreakDays != null && state.daysToNextStreak != null) {
    parts.push(
      `连续 ${state.nextStreakDays} 天奖励 +${state.nextStreakPoints ?? 0} XP（还差 ${state.daysToNextStreak} 天）`,
    );
  }
  if (!state.maxLevel && state.daysToNextLevel != null) {
    parts.push(`按每日 +${state.signInXp ?? 0} XP 预计 ${state.daysToNextLevel} 次签到升下一级`);
  }
  return parts.join(" · ");
});
</script>

<template>
  <section class="rsl-card" aria-label="Level and experience">
    <header class="rsl-head">
      <div class="rsl-avatar-wrap">
        <div
          class="rsl-avatar"
          :style="avatar ? { backgroundImage: `url(${avatar})` } : undefined"
          aria-hidden="true"
        >
          <span v-if="!avatar">{{ initial }}</span>
        </div>
        <span class="rsl-level-badge">Lv.{{ state.level }}</span>
      </div>
      <div class="rsl-identity">
        <p class="rsl-name">{{ userName || "Player" }}</p>
        <p class="rsl-title">{{ state.title || `Lv.${state.level}` }}</p>
      </div>
      <span class="rsl-state" :class="{ 'is-signed': signed }">{{ signed ? "Signed" : "Not signed" }}</span>
    </header>

    <div class="rsl-progress">
      <div class="rsl-progress-meta">
        <span class="rsl-xp">{{ xpText }}</span>
        <span v-if="state.maxLevel" class="rsl-next">Max level</span>
        <span v-else class="rsl-next">Next: {{ state.nextTitle || `Lv.${state.level + 1}` }}</span>
      </div>
      <ReProgress
        :progress="progress / 100"
        color="primary"
        :height="10"
        :stripe="false"
        :aria-label="progressAriaLabel"
        :aria-valuetext="progressAriaLabel"
      />
      <p class="rsl-hint">
        {{ state.maxLevel ? "Top level reached" : `${remainingXp} XP to next level` }}
      </p>
      <p v-if="milestoneHint" class="rsl-hint rsl-hint--milestone">{{ milestoneHint }}</p>
    </div>

    <transition name="rsl-rise">
      <div v-if="levelUp" class="rsl-levelup" role="status" aria-live="polite">
        <span class="rsl-levelup__title">Level up!</span>
        <span class="rsl-levelup__desc">Lv.{{ state.level }} {{ state.title }}</span>
      </div>
    </transition>

    <div class="rsl-actions">
      <ReButton
        type="primary"
        size="large"
        round
        class="rsl-checkin"
        :icon="signed ? Check : Calendar"
        :loading="signing"
        :disabled="signed || signing"
        @click="emit('sign-in')"
      >
        {{ actionLabel }}
      </ReButton>
    </div>

    <transition name="rsl-gain">
      <span v-if="gainedXp > 0" class="rsl-gain" aria-live="polite">+{{ gainedXp }} XP</span>
    </transition>
  </section>
</template>

<style scoped>
.rsl-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 22px;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-sm);
}

.rsl-head {
  display: flex;
  align-items: center;
  gap: 14px;
}

.rsl-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.rsl-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  font-size: 20px;
  font-weight: 700;
  color: var(--brand-600);
  background-color: var(--brand-100);
  background-position: center;
  background-size: cover;
  border-radius: 50%;
}

.rsl-level-badge {
  position: absolute;
  right: -8px;
  bottom: -6px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--text-inverse);
  background: var(--brand-gradient);
  border-radius: 999px;
  box-shadow: var(--shadow-sm);
}

.rsl-identity {
  flex: 1;
  min-width: 0;
}

.rsl-name {
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rsl-title {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.rsl-state {
  flex-shrink: 0;
  padding: 3px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
}

.rsl-state.is-signed {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 10%, var(--bg-container));
  border-color: color-mix(in srgb, var(--status-success) 30%, transparent);
}

.rsl-progress {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rsl-progress-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.rsl-xp {
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.rsl-next {
  color: var(--text-secondary);
}

.rsl-hint {
  margin: 0;
  font-size: 11px;
  color: var(--text-tertiary);
}

.rsl-hint--milestone {
  color: var(--brand-600);
  font-weight: 600;
}

.rsl-levelup {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--brand-600);
  background: color-mix(in srgb, var(--brand-500) 12%, var(--bg-container));
  border: 1px solid color-mix(in srgb, var(--brand-500) 35%, transparent);
  border-radius: var(--radius-lg);
}

.rsl-levelup__title {
  font-weight: 700;
}

.rsl-levelup__desc {
  color: var(--text-secondary);
}

.rsl-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rsl-checkin {
  width: 100%;
}

.rsl-gain {
  position: absolute;
  right: 24px;
  bottom: 68px;
  font-size: 14px;
  font-weight: 700;
  color: var(--status-success);
  pointer-events: none;
}

.rsl-rise-enter-active {
  transition: opacity 0.25s var(--ease-out), transform 0.25s var(--ease-out);
}

.rsl-rise-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}

.rsl-gain-enter-active {
  animation: rsl-float 1.8s var(--ease-out) both;
}

.rsl-gain-leave-active {
  transition: opacity 0.2s var(--ease-out);
}

.rsl-gain-leave-to {
  opacity: 0;
}

@keyframes rsl-float {
  0% {
    opacity: 0;
    transform: translateY(6px) scale(0.9);
  }

  20% {
    opacity: 1;
  }

  100% {
    opacity: 0;
    transform: translateY(-28px) scale(1.05);
  }
}

@media (prefers-reduced-motion: reduce) {
  .rsl-rise-enter-active,
  .rsl-gain-enter-active,
  .rsl-gain-leave-active {
    transition: none;
    animation: none;
  }
}
</style>
