<script setup lang="ts">
/**
 * 签到打卡卡片（集章式）
 *
 * <p>把「签到」做成实体集章卡：10 个章位，点「盖章」后印章沿抛物线落到当日章位，
 * 集满 10 天翻面显示满卡状态。数据全部来自后端：章位数取 {@code currentStreak}，
 * 今日是否已签取 {@code signed}，不本地累加、不伪造进度。</p>
 *
 * <p>动效为纯 Web Animations（无第三方库）：{@code prefers-reduced-motion} 命中时
 * 直接落到终态，不做飞入与翻面过渡。</p>
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const props = defineProps<{
  /** 今日是否已签到 */
  signed: boolean;
  /** 签到请求进行中 */
  signing: boolean;
  /** 当前连续签到天数（后端口径，含今日） */
  currentStreak: number;
  /** 累计签到天数 */
  totalDays: number;
  /** 本次签到获得积分，>0 时在印章旁飘字 */
  gainedPoints?: number;
}>();

const emit = defineEmits<{
  (e: "sign-in"): void;
}>();

/** 每张集章卡的章位数 */
const SLOT_SIZE = 10;

const rootRef = ref<HTMLElement | null>(null);
const flyRef = ref<HTMLElement | null>(null);
const inked = ref<number>(0);
const flying = ref(false);
const flipping = ref(false);

const reducedMotion = typeof window !== "undefined"
  ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
  : false;

/** 已集章数：连续天数按 10 取模，满 10 视为满卡 */
const collected = computed(() => {
  const n = Math.max(0, props.currentStreak ?? 0);
  return n >= SLOT_SIZE ? SLOT_SIZE : n;
});

const isFull = computed(() => collected.value >= SLOT_SIZE);

const slots = computed(() => Array.from({ length: SLOT_SIZE }, (_, i) => i));

const actionLabel = computed(() => {
  if (props.signed) {
    return t("pageCommands.signin.alreadySigned");
  }
  return props.signing ? t("pageCommands.signin.signing") : t("pageCommands.signin.signNow");
});

const ariaText = computed(() =>
  `集章进度 ${collected.value}/${SLOT_SIZE}，累计签到 ${props.totalDays ?? 0} 天`,
);

/** 立即把章位填到目标数量（无动效，首屏/降低动效时使用） */
function syncInked() {
  inked.value = collected.value;
}

/** 播放盖章动效：印章从卡片上方落到目标章位，落点后在章位留下印记 */
async function playStamp() {
  const target = collected.value;
  if (target <= 0) {
    syncInked();
    return;
  }
  if (reducedMotion || !flyRef.value || !rootRef.value) {
    syncInked();
    return;
  }
  const root = rootRef.value;
  const slotEl = root.querySelector<HTMLElement>(`[data-slot="${target - 1}"]`);
  const fly = flyRef.value;
  if (!slotEl) {
    syncInked();
    return;
  }
  const rb = root.getBoundingClientRect();
  const sb = slotEl.getBoundingClientRect();
  const size = sb.width || 44;
  const x = sb.left - rb.left + (sb.width - size) / 2;
  const y = sb.top - rb.top + (sb.height - size) / 2;
  flying.value = true;
  fly.style.opacity = "1";
  const anim = fly.animate(
    [
      { transform: `translate(${x + 26}px, ${y - 84}px) scale(1.28) rotate(9deg)`, opacity: 0 },
      { transform: `translate(${x}px, ${y - 12}px) scale(1.12) rotate(2deg)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${x}px, ${y + 3}px) scale(1.04, 0.9)`, offset: 0.58 },
      { transform: `translate(${x}px, ${y - 40}px) scale(1.14)`, opacity: 1, offset: 0.84 },
      { transform: `translate(${x - 12}px, ${y - 64}px) scale(1.2) rotate(-6deg)`, opacity: 0 },
    ],
    { duration: 560, easing: "ease-in-out" },
  );
  anim.onfinish = () => {
    fly.style.opacity = "0";
    flying.value = false;
  };
  // 落点在动画中段：此时才点亮章位，避免「章还没落下就亮」
  window.setTimeout(() => { inked.value = target; }, 300);
  // 满卡翻面：等落章完成后再翻，保证看到「最后一枚章」
  if (target >= SLOT_SIZE) {
    window.setTimeout(() => {
      flipping.value = true;
      window.setTimeout(() => { flipping.value = false; }, 1600);
    }, 900);
  }
}

watch(
  () => props.signed,
  async (now, before) => {
    if (now && !before) {
      await nextTick();
      void playStamp();
    } else if (!now) {
      syncInked();
    }
  },
);

watch(() => props.currentStreak, () => {
  if (!flying.value) syncInked();
});

onMounted(syncInked);

function onSignIn() {
  if (props.signed || props.signing) return;
  emit("sign-in");
}
</script>

<template>
  <section class="punch-card" :class="{ 'is-full': flipping }" aria-label="签到集章">
    <div class="punch-card__inner">
      <!-- 正面：集章卡 -->
      <div class="punch-card__face punch-card__front">
        <header class="punch-head">
          <div>
            <p class="punch-title">{{ t("pageCommands.signin.actionTitle") }}</p>
            <p class="punch-sub">连续签到 {{ currentStreak ?? 0 }} 天 · 累计 {{ totalDays ?? 0 }} 天</p>
          </div>
          <span class="punch-count" aria-live="polite">{{ collected }}/{{ SLOT_SIZE }}</span>
        </header>

        <p v-if="!currentStreak" class="punch-hint">还没有连续记录，今天盖章开始第一天</p>

        <div ref="rootRef" class="punch-grid">
          <span
            v-for="i in slots"
            :key="i"
            class="punch-slot"
            :class="{ 'is-inked': i < inked, 'is-today': i === collected - 1 && signed }"
            :data-slot="i"
            :aria-label="`第 ${i + 1} 天${i < inked ? '，已盖章' : '，未盖章'}`"
          >
            <svg class="punch-slot__ring" viewBox="0 0 44 44" aria-hidden="true">
              <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 4" />
            </svg>
            <span class="punch-slot__day">{{ i + 1 }}</span>
          </span>

          <!-- 飞入的印章（动画容器） -->
          <span ref="flyRef" class="punch-fly" aria-hidden="true">
            <svg viewBox="0 0 44 44">
              <circle cx="22" cy="22" r="20" fill="none" stroke="currentColor" stroke-width="2.4" />
              <circle cx="22" cy="22" r="15" fill="none" stroke="currentColor" stroke-width="1.2" />
              <path d="M15 19h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" fill="currentColor" opacity="0.9" />
              <text x="22" y="14" text-anchor="middle" font-size="4.6" font-weight="700" fill="currentColor">SIGN</text>
            </svg>
          </span>
        </div>

        <div class="punch-foot">
          <div class="punch-bar" role="progressbar" :aria-valuenow="collected" aria-valuemin="0" :aria-valuemax="SLOT_SIZE" :aria-valuetext="ariaText">
            <i :style="{ width: `${collected * (100 / SLOT_SIZE)}%` }"></i>
          </div>
          <ReButton
            type="primary"
            icon="Stamp"
            :loading="signing"
            :disabled="signed || signing"
            @click="onSignIn"
          >
            {{ actionLabel }}
          </ReButton>
        </div>
        <p v-if="gainedPoints && gainedPoints > 0" class="punch-gain" aria-live="polite">+{{ gainedPoints }} 积分</p>
      </div>

      <!-- 背面：满卡 -->
      <div class="punch-card__face punch-card__back" aria-hidden="false">
        <svg viewBox="0 0 48 48" aria-hidden="true" class="punch-back-icon">
          <circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" stroke-width="2.6" />
          <path d="M15 25l6 6 12-13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <p class="punch-back-title">集满 {{ SLOT_SIZE }} 天</p>
        <p class="punch-back-sub">连续奖励按规则发放，明天开始新一张卡</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.punch-card {
  padding: 16px;
  color: var(--text-primary);
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  perspective: 900px;
}

.punch-card__inner {
  position: relative;
  transition: transform 0.8s var(--ease-out);
  transform-style: preserve-3d;
}

.punch-card.is-full .punch-card__inner {
  transform: rotateY(180deg);
}

.punch-card__face {
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.punch-card__back {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  transform: rotateY(180deg);
  background: var(--bg-elevated);
  border-radius: var(--radius-md);
}

.punch-back-icon {
  width: 48px;
  height: 48px;
  color: var(--status-success);
}

.punch-back-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.punch-back-sub {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
}

.punch-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.punch-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.punch-sub {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.punch-hint {
  margin: 6px 0 0;
  color: var(--text-tertiary);
  font-size: 12px;
}

.punch-count {
  color: var(--brand-600);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.punch-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  padding: 4px 0 2px;
}

.punch-slot {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  color: var(--text-tertiary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: 50%;
  transition: color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), background 0.2s var(--ease-out);
}

.punch-slot__ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  color: var(--border-default, var(--border-subtle));
  opacity: 0.9;
}

.punch-slot__day {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.punch-slot.is-inked {
  color: var(--brand-600);
  background: color-mix(in srgb, var(--brand-500) 12%, var(--bg-container));
  border-color: color-mix(in srgb, var(--brand-500) 55%, transparent);
}

.punch-slot.is-inked .punch-slot__ring {
  color: color-mix(in srgb, var(--brand-500) 62%, transparent);
  opacity: 1;
}

.punch-slot.is-today {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-500) 22%, transparent);
}

.punch-fly {
  position: absolute;
  top: 0;
  left: 0;
  width: 44px;
  height: 44px;
  color: var(--brand-600);
  pointer-events: none;
  opacity: 0;
  filter: drop-shadow(0 8px 10px color-mix(in srgb, var(--brand-600) 35%, transparent));
}

.punch-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
}

.punch-bar {
  flex: 1;
  height: 8px;
  overflow: hidden;
  background: var(--bg-elevated);
  border-radius: 999px;
}

.punch-bar > i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--brand-500), var(--brand-600));
  transition: width 0.45s var(--ease-out);
}

.punch-gain {
  margin: 8px 0 0;
  color: var(--status-success);
  font-size: 12px;
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .punch-card__inner,
  .punch-bar > i,
  .punch-slot {
    transition: none;
  }
}
</style>
