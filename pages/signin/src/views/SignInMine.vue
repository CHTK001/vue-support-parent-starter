<script setup lang="ts">
/**
 * 用户签到页面
 *
 * <p>展示签到统计、月度日历与经验等级卡片。经验等级开启时由等级卡片承担签到动作，
 * 经验等级关闭或等级服务不可用时回退到原有签到动作卡片，签到与积分链路保持不变。</p>
 */
import { computed, onMounted, onUnmounted, ref } from "vue";

import { useSocketService, message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import { checkToday, doSignIn, getCalendar, getLevelState, getPointsPage, getRank, getStats } from "../api/signinApi";
import ReSignInStatCard from "../components/ReSignInStatCard.vue";
import ReSignInCalendar from "../components/ReSignInCalendar.vue";
import ReSignInActionCard from "../components/ReSignInActionCard.vue";
import ReSignInLevelCard from "../components/ReSignInLevelCard.vue";
import type {
  SignInDay,
  SignInLevelState,
  SignInPointsPage,
  SignInRankItem,
  SignInResult,
  SignInStats,
} from "../api/types";

const userStore = useUserStore();
const userId = computed(() =>
  userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId,
);
const userName = computed(() => userStore.nickname || userStore.userInfo?.nickname || userStore.username || "");
const avatar = computed(() => userStore.avatar || userStore.userInfo?.avatar || "");

const stats = ref<Partial<SignInStats>>({});
const bootstrapped = ref(false);
const dataLoadFailed = ref(false);
const levelLoadFailed = ref(false);
const signing = ref(false);
const signed = ref(false);
const calendarDays = ref<(SignInDay | null)[]>([]);
const calendarMonth = ref(new Date().toISOString().slice(0, 7));
const currentMonth = ref("");
const levelState = ref<SignInLevelState | null>(null);
const levelUp = ref(false);
const gainedXp = ref(0);
const lastPointsBreakdown = ref<SignInResult["pointsBreakdown"]>([]);
const pointsPage = ref<SignInPointsPage | null>(null);
const pointsLoading = ref(false);
const pointsFailed = ref(false);
const pointsPageNo = ref(1);
const pointsPageSize = 20;
const rankRows = ref<SignInRankItem[]>([]);
const rankLoading = ref(false);
const rankFailed = ref(false);
const rankPeriod = ref<7 | 30>(7);

let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function buildCalendar(days: SignInDay[], yearMonth = calendarMonth.value) {
  const [yearText, monthText] = yearMonth.split("-");
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(month)) return;
  currentMonth.value = yearMonth;
  const firstDay = new Date(year, month, 1);
  const totalDays = new Date(year, month + 1, 0).getDate();
  const offset = (firstDay.getDay() + 6) % 7;
  const signedMap = new Map<string, boolean>();
  const pointsMap = new Map<string, number>();
  days.forEach((d) => {
    signedMap.set(d.date, d.signed);
    pointsMap.set(d.date, d.points ?? 0);
  });

  const cells: (SignInDay | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let day = 1; day <= totalDays; day++) {
    const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
    cells.push({ date: dateStr, signed: !!signedMap.get(dateStr), points: pointsMap.get(dateStr) ?? 0 });
  }
  calendarDays.value = cells;
}

function shiftCalendarMonth(delta: number) {
  const [yearText, monthText] = calendarMonth.value.split("-");
  const date = new Date(Number(yearText), Number(monthText) - 1 + delta, 1);
  calendarMonth.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  void loadCalendar();
}

async function loadCalendar() {
  if (!userId.value) return;
  const month = calendarMonth.value;
  try {
    const res = await getCalendar(userId.value, month);
    if (month !== calendarMonth.value) return;
    buildCalendar((res?.data ?? []) as SignInDay[], month);
  } catch {
    // 翻月失败时保留已加载月份，只提示不清空，避免用户误以为该月无签到。
    if (month === calendarMonth.value) {
      calendarMonth.value = currentMonth.value || month;
      message.warning("月份加载失败，已保留当前月份");
    }
  }
}

async function loadPointsPage(page = pointsPageNo.value) {
  if (!userId.value) return;
  pointsLoading.value = true;
  pointsFailed.value = false;
  try {
    const res = await getPointsPage(userId.value, page, pointsPageSize);
    pointsPage.value = (res?.data ?? null) as SignInPointsPage | null;
    pointsPageNo.value = res?.data?.page ?? page;
  } catch {
    pointsFailed.value = true;
  } finally {
    pointsLoading.value = false;
  }
}

async function loadRank() {
  rankLoading.value = true;
  rankFailed.value = false;
  try {
    const res = await getRank(rankPeriod.value, 20);
    rankRows.value = (res?.data ?? []) as SignInRankItem[];
  } catch {
    rankFailed.value = true;
  } finally {
    rankLoading.value = false;
  }
}

async function loadData() {
  if (!userId.value) return;
  const month = calendarMonth.value;
  const [statsRes, todayRes, calRes, levelRes] = await Promise.allSettled([
    getStats(userId.value),
    checkToday(userId.value),
    getCalendar(userId.value, month),
    getLevelState(userId.value),
  ]);
  let failed = false;
  if (statsRes.status === "fulfilled") {
    stats.value = (statsRes.value?.data ?? {}) as SignInStats;
  } else {
    failed = true;
  }
  if (todayRes.status === "fulfilled") {
    signed.value = !!todayRes.value?.data?.signed;
  } else {
    failed = true;
  }
  if (calRes.status === "fulfilled") {
    buildCalendar((calRes.value?.data ?? []) as SignInDay[], month);
  } else {
    failed = true;
  }
  if (levelRes.status === "fulfilled") {
    levelState.value = (levelRes.value?.data ?? null) as SignInLevelState | null;
    levelLoadFailed.value = false;
  } else {
    // 等级接口故障与管理员关闭 XP 是两种状态：保留普通签到动作，同时明确提示可重试。
    levelLoadFailed.value = true;
  }
  dataLoadFailed.value = failed;
  bootstrapped.value = true;
  void loadPointsPage(1);
  void loadRank();
}

/** 展示本次签到获得的经验飘字，并按时收起升级反馈 */
function flashFeedback(gained: number, leveledUp: boolean) {
  gainedXp.value = gained > 0 ? gained : 0;
  levelUp.value = leveledUp;
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
  }
  feedbackTimer = setTimeout(() => {
    gainedXp.value = 0;
    levelUp.value = false;
  }, 2400);
}

function applySignInResult(result: SignInResult) {
  signed.value = true;
  lastPointsBreakdown.value = result.pointsBreakdown ?? [];
  stats.value = {
    ...stats.value,
    totalDays: result.totalDays,
    currentStreak: result.streak,
    totalPoints: result.totalPoints,
    signedToday: true,
  };
  const today = new Date().toISOString().slice(0, 10);
  calendarDays.value = calendarDays.value.map((cell) =>
    cell?.date === today ? { ...cell, signed: true, points: result.todayPoints ?? cell.points } : cell,
  );
}

/** 重新加载数据并对比等级，返回是否升级以及最新的等级快照 */
async function refreshWithLevelFeedback(gained: number) {
  const beforeLevel = levelState.value?.enabled ? (levelState.value.level ?? 0) : 0;
  await loadData();
  const after = levelState.value;
  const leveledUp = !!after?.enabled && beforeLevel > 0 && (after.level ?? 0) > beforeLevel;
  flashFeedback(gained, leveledUp);
  return { leveledUp, after };
}

async function handleSignIn() {
  if (!userId.value || signing.value || signed.value) return;
  signing.value = true;
  try {
    const res = await doSignIn(userId.value);
    const result = res?.data as SignInResult;
    if (result?.success) {
      const beforeLevel = levelState.value?.enabled ? (levelState.value.level ?? 0) : 0;
      applySignInResult(result);
      await loadData();
      const after = levelState.value;
      const leveledUp = !!after?.enabled && (after.level ?? 0) > beforeLevel && beforeLevel > 0;
      flashFeedback(result.todayPoints ?? 0, leveledUp);
      if (leveledUp && after) {
        message.success(`签到成功！获得 ${result.todayPoints} 积分，升到 Lv.${after.level} ${after.title ?? ""}`.trim());
      } else {
        message.success(`签到成功！获得 ${result.todayPoints} 积分，连续 ${result.streak} 天`);
      }
    } else {
      message.warning(result?.msg ?? "签到失败");
      if (result?.alreadySigned) {
        signed.value = true;
        stats.value = { ...stats.value, signedToday: true };
      }
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "签到失败");
  } finally {
    signing.value = false;
  }
}

let unsub: (() => void) | null = null;

function bindSocket() {
  const service = useSocketService();
  if (!service) return;
  unsub = service.subscribe("signin", "done", (msg) => {
    const payload = msg.data as Record<string, unknown> | undefined;
    if (!payload) return;
    const result = payload.result as SignInResult | undefined;
    if (result && !result.alreadySigned) {
      applySignInResult(result);
      message.success(`签到成功！获得 ${result.todayPoints} 积分`);
      void refreshWithLevelFeedback(result.todayPoints ?? 0);
    }
  });
}

onMounted(() => {
  if (userId.value) void loadData();
  bindSocket();
});

onUnmounted(() => {
  unsub?.();
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
  }
});
</script>

<template>
  <div class="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-4 dark:from-slate-900 dark:to-slate-800 sm:p-6 lg:p-8">
    <div class="mx-auto max-w-6xl">
      <div class="mb-8">
        <h1 class="bg-gradient-to-r from-emerald-500 to-teal-600 bg-clip-text text-3xl font-bold text-transparent dark:from-emerald-400 dark:to-teal-400">
          Daily Sign-in
        </h1>
        <p class="mt-2 text-sm text-slate-500 dark:text-slate-400">Sign in every day to earn points and keep your streak</p>
      </div>

      <ReSkeleton v-if="!bootstrapped" :rows="5" animated class="mb-8" />
      <ReErrorState
        v-else-if="dataLoadFailed && !Object.keys(stats).length"
        class="mb-8"
        size="compact"
        title="签到数据加载失败"
        description="网络或服务暂时不可用，已有数据不会被清零。请重试。"
        retry-text="重试"
        @retry="loadData"
      />
      <template v-else>
        <div class="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <ReSignInStatCard title="Total Days" :value="stats.totalDays ?? 0" gradient="from-sky-400 to-blue-500" emoji="📅" shadow-class="from-sky-500/10" />
          <ReSignInStatCard title="Current Streak" :value="stats.currentStreak ?? 0" gradient="from-emerald-400 to-teal-500" emoji="🔥" shadow-class="from-emerald-500/10" />
          <ReSignInStatCard title="Max Streak" :value="stats.maxStreak ?? 0" gradient="from-amber-400 to-orange-500" emoji="🏆" shadow-class="from-amber-500/10" />
          <ReSignInStatCard title="Total Points" :value="stats.totalPoints ?? 0" gradient="from-violet-400 to-purple-500" emoji="⭐" shadow-class="from-violet-500/10" />
        </div>

        <div v-if="lastPointsBreakdown?.length" class="signin-breakdown" role="status" aria-live="polite">
          <span class="signin-breakdown__title">本次获得</span>
          <span v-for="item in lastPointsBreakdown" :key="`${item.ruleType}-${item.description}`">
            {{ item.description || item.ruleType }} +{{ item.points }}
          </span>
        </div>

        <div class="grid gap-6 lg:grid-cols-3">
          <ReSignInCalendar
            :days="calendarDays"
            :current-month="currentMonth"
            :signed="signed"
            @prev-month="shiftCalendarMonth(-1)"
            @next-month="shiftCalendarMonth(1)"
          />
          <ReSignInLevelCard
            v-if="levelState && levelState.enabled && !levelLoadFailed"
            :state="levelState"
            :signed="signed"
            :signing="signing"
            :avatar="avatar"
            :user-name="userName"
            :level-up="levelUp"
            :gained-xp="gainedXp"
            @sign-in="handleSignIn"
          />
          <div v-else-if="levelLoadFailed" class="signin-level-error">
            <ReErrorState
              size="compact"
              title="经验等级暂时不可用"
              description="签到与积分不受影响，可重试等级数据。"
              retry-text="重试等级"
              @retry="loadData"
            />
            <ReSignInActionCard
              :signed="signed"
              :signing="signing"
              :current-streak="stats.currentStreak ?? 0"
              :total-points="stats.totalPoints ?? 0"
              @sign-in="handleSignIn"
            />
          </div>
          <ReSignInActionCard
            v-else
            :signed="signed"
            :signing="signing"
            :current-streak="stats.currentStreak ?? 0"
            :total-points="stats.totalPoints ?? 0"
            @sign-in="handleSignIn"
          />
        </div>

        <section class="signin-ledger" aria-label="Points ledger">
          <div class="signin-ledger__head">
            <h2>积分流水</h2>
            <span v-if="pointsPage" class="signin-ledger__total">共 {{ pointsPage.total }} 条</span>
          </div>
          <ReSkeleton v-if="pointsLoading && !pointsPage" :rows="4" animated />
          <ReErrorState
            v-else-if="pointsFailed && !pointsPage"
            size="compact"
            title="积分流水加载失败"
            description="签到与等级不受影响，可重试流水。"
            retry-text="重试流水"
            @retry="loadPointsPage(pointsPageNo)"
          />
          <div v-else-if="pointsPage?.records?.length" class="signin-ledger__list">
            <div v-for="row in pointsPage.records" :key="row.id" class="signin-ledger__row">
              <span class="signin-ledger__date">{{ row.signDate || row.createTime || "—" }}</span>
              <span class="signin-ledger__rule">{{ row.ruleDescription || row.ruleType || "签到积分" }}</span>
              <span class="signin-ledger__points">+{{ row.points ?? 0 }}</span>
              <span class="signin-ledger__balance">余额 {{ row.balanceAfter ?? "—" }}</span>
            </div>
            <div class="signin-ledger__pager">
              <button type="button" :disabled="pointsLoading || pointsPageNo <= 1" @click="loadPointsPage(pointsPageNo - 1)">上一页</button>
              <span>第 {{ pointsPage.page }} 页</span>
              <button
                type="button"
                :disabled="pointsLoading || pointsPageNo * pointsPageSize >= pointsPage.total"
                @click="loadPointsPage(pointsPageNo + 1)"
              >
                下一页
              </button>
            </div>
          </div>
          <p v-else class="signin-ledger__empty">暂无积分流水，完成签到后会显示在这里。</p>
        </section>

        <section class="signin-rank" aria-label="Period ranking">
          <div class="signin-rank__head">
            <h2>签到排行榜</h2>
            <div class="signin-rank__period" role="group" aria-label="排行榜周期">
              <button type="button" :class="{ 'is-active': rankPeriod === 7 }" @click="rankPeriod = 7; loadRank()">近 7 日</button>
              <button type="button" :class="{ 'is-active': rankPeriod === 30 }" @click="rankPeriod = 30; loadRank()">近 30 日</button>
            </div>
          </div>
          <ReSkeleton v-if="rankLoading && !rankRows.length" :rows="4" animated />
          <ReErrorState
            v-else-if="rankFailed && !rankRows.length"
            size="compact"
            title="排行榜加载失败"
            description="签到与等级不受影响，可重试榜单。"
            retry-text="重试榜单"
            @retry="loadRank"
          />
          <div v-else-if="rankRows.length" class="signin-rank__list">
            <div
              v-for="row in rankRows"
              :key="row.userId"
              class="signin-rank__row"
              :class="{ 'is-me': row.userId === userId }"
            >
              <span class="signin-rank__no">{{ row.rank }}</span>
              <span class="signin-rank__name">{{ row.displayName || "用户信息不可用" }}</span>
              <span v-if="row.level != null" class="signin-rank__level">Lv.{{ row.level }} {{ row.levelTitle ?? "" }}</span>
              <span class="signin-rank__meta">签到 {{ row.signInDays ?? 0 }} 天 · 本期 +{{ row.periodPoints ?? 0 }} · 累计 {{ row.totalPoints ?? 0 }}</span>
            </div>
          </div>
          <p v-else class="signin-rank__empty">暂无榜单数据。</p>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.signin-breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  align-items: center;
  margin-bottom: 20px;
  padding: 10px 14px;
  color: var(--text-secondary);
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  font-size: 13px;
}

.signin-breakdown__title {
  color: var(--text-primary);
  font-weight: 700;
}

.signin-level-error {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.signin-ledger {
  margin-top: 24px;
  padding: 16px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.signin-ledger__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.signin-ledger__head h2 {
  margin: 0;
  font-size: 15px;
  color: var(--text-primary);
}

.signin-ledger__total,
.signin-ledger__empty {
  color: var(--text-secondary);
  font-size: 13px;
}

.signin-ledger__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.signin-ledger__row {
  display: grid;
  grid-template-columns: 120px 1fr 72px 110px;
  gap: 10px;
  align-items: center;
  padding: 9px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-size: 13px;
}

.signin-ledger__points {
  color: var(--status-success);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.signin-ledger__balance {
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.signin-ledger__pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: 13px;
}

.signin-ledger__pager button {
  padding: 5px 10px;
  color: var(--brand-600);
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  cursor: pointer;
}

.signin-ledger__pager button:disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
  opacity: 0.6;
}

.signin-rank {
  margin-top: 16px;
  padding: 16px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.signin-rank__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.signin-rank__head h2 {
  margin: 0;
  font-size: 15px;
  color: var(--text-primary);
}

.signin-rank__period {
  display: inline-flex;
  gap: 6px;
}

.signin-rank__period button {
  padding: 5px 10px;
  color: var(--text-secondary);
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  cursor: pointer;
}

.signin-rank__period button.is-active {
  color: var(--text-inverse);
  background: var(--brand-600);
  border-color: var(--brand-600);
}

.signin-rank__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.signin-rank__row {
  display: grid;
  grid-template-columns: 36px 1fr auto 1fr;
  gap: 10px;
  align-items: center;
  padding: 9px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-size: 13px;
}

.signin-rank__row.is-me {
  border-color: var(--brand-500);
  background: color-mix(in srgb, var(--brand-500) 8%, var(--bg-container));
}

.signin-rank__no {
  color: var(--brand-600);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.signin-rank__name {
  color: var(--text-primary);
  font-weight: 600;
}

.signin-rank__level,
.signin-rank__meta,
.signin-rank__empty {
  color: var(--text-secondary);
  font-size: 13px;
}

.signin-rank__meta {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .signin-ledger__row {
    grid-template-columns: 1fr auto;
  }

  .signin-ledger__date,
  .signin-ledger__balance {
    grid-column: 1 / -1;
    text-align: left;
  }

  .signin-rank__row {
    grid-template-columns: 32px 1fr;
  }

  .signin-rank__level,
  .signin-rank__meta {
    grid-column: 2;
  }

  .signin-rank__meta {
    text-align: left;
  }
}
</style>
