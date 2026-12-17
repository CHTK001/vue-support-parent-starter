<script setup lang="ts">
/**
 * 用户签到页面
 *
 * <p>展示签到统计、月度日历、经验等级、积分流水与周期排行榜。
 * 每个数据区独立维护 loading/失败/重试，互不阻塞；切月、翻页、切榜单周期
 * 用请求序号隔离，旧响应不覆盖新状态。日期一律按本地时区生成（不用 UTC 切片）。
 * 经验等级开启时由等级卡片承担签到动作，关闭或不可用时回退到动作卡片。</p>
 */
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import { useSocketService, message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import { idempotentKey, useIdempotentAction } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReSegmented from "@repo/ui/re-segmented";
import ReSkeleton from "@repo/ui/re-skeleton";
import { checkToday, doSignIn, getCalendar, getLevelState, getPointsPage, getRank, getStats } from "../api/signinApi";
import ReSignInStatCard from "../components/ReSignInStatCard.vue";
import ReSignInCalendar from "../components/ReSignInCalendar.vue";
import ReSignInActionCard from "../components/ReSignInActionCard.vue";
import ReSignInLevelCard from "../components/ReSignInLevelCard.vue";
import ReSignInPunchCard from "../components/ReSignInPunchCard.vue";
import type {
  SignInDay,
  SignInLevelState,
  SignInPointsPage,
  SignInRankItem,
  SignInResult,
  SignInStats,
} from "../api/types";

const { t } = useI18n();
const userStore = useUserStore();
const userId = computed(() =>
  userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId,
);
const userName = computed(() => userStore.nickname || userStore.userInfo?.nickname || userStore.username || "");
const avatar = computed(() => userStore.avatar || userStore.userInfo?.avatar || "");

/** 本地日期字符串（避免 UTC 切片在凌晨与服务器日期不一致） */
function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function localMonthStr(d: Date = new Date()): string {
  return localDateStr(d).slice(0, 7);
}

const stats = ref<Partial<SignInStats>>({});
const statsLoading = ref(false);
const statsFailed = ref(false);
const bootstrapped = ref(false);
const levelLoadFailed = ref(false);
const signed = ref(false);

/** 前端幂等：连点 / 路由重挂载在浏览器侧拦下，后端 IdempotentFlow 再做权威兜底 */
const { run: runSignInIdempotent, pending: signing } = useIdempotentAction({
  key: () => idempotentKey("signin", userId.value, localDateStr()),
  ttl: 5000,
  store: "session",
  action: () => doSignIn(userId.value as string | number),
});
const calendarDays = ref<(SignInDay | null)[]>([]);
const calendarMonth = ref(localMonthStr());
const calendarLoading = ref(false);
const calendarFailed = ref(false);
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
/** 请求序号：切月/翻页/切周期后旧响应丢弃 */
let calendarSeq = 0;
let pointsSeq = 0;
let rankSeq = 0;
let statsSeq = 0;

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
  const seq = ++calendarSeq;
  calendarLoading.value = true;
  calendarFailed.value = false;
  try {
    const res = await getCalendar(userId.value, month);
    if (seq !== calendarSeq) return;
    buildCalendar((res?.data ?? []) as SignInDay[], month);
  } catch {
    if (seq !== calendarSeq) return;
    calendarFailed.value = true;
    // 翻月失败时保留已加载月份，只提示不清空，避免用户误以为该月无签到。
    calendarMonth.value = currentMonth.value || month;
    message.warning("月份加载失败，已保留当前月份");
  } finally {
    if (seq === calendarSeq) calendarLoading.value = false;
  }
}

async function loadPointsPage(page = pointsPageNo.value) {
  if (!userId.value) return;
  const seq = ++pointsSeq;
  pointsLoading.value = true;
  pointsFailed.value = false;
  try {
    const res = await getPointsPage(userId.value, page, pointsPageSize);
    if (seq !== pointsSeq) return;
    pointsPage.value = (res?.data ?? null) as SignInPointsPage | null;
    pointsPageNo.value = res?.data?.page ?? page;
  } catch {
    if (seq === pointsSeq) pointsFailed.value = true;
  } finally {
    if (seq === pointsSeq) pointsLoading.value = false;
  }
}

async function loadRank() {
  const seq = ++rankSeq;
  rankLoading.value = true;
  rankFailed.value = false;
  try {
    const res = await getRank(rankPeriod.value, 20);
    if (seq !== rankSeq) return;
    rankRows.value = (res?.data ?? []) as SignInRankItem[];
  } catch {
    if (seq === rankSeq) rankFailed.value = true;
  } finally {
    if (seq === rankSeq) rankLoading.value = false;
  }
}

async function loadStatsAndToday() {
  if (!userId.value) return;
  const seq = ++statsSeq;
  statsLoading.value = true;
  statsFailed.value = false;
  try {
    const [statsRes, todayRes] = await Promise.allSettled([
      getStats(userId.value),
      checkToday(userId.value),
    ]);
    if (seq !== statsSeq) return;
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
    statsFailed.value = failed;
  } finally {
    if (seq === statsSeq) statsLoading.value = false;
  }
}

async function loadLevel() {
  if (!userId.value) return;
  try {
    const res = await getLevelState(userId.value);
    levelState.value = (res?.data ?? null) as SignInLevelState | null;
    levelLoadFailed.value = false;
  } catch {
    // 等级接口故障与管理员关闭 XP 是两种状态：保留普通签到动作，同时明确提示可重试。
    levelLoadFailed.value = true;
  }
}

async function loadData() {
  if (!userId.value) return;
  await Promise.allSettled([loadStatsAndToday(), loadCalendar(), loadLevel()]);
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
  const today = localDateStr();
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
  try {
    const { value: res, replayed } = await runSignInIdempotent();
    if (replayed) {
      message.info("请勿重复签到");
      return;
    }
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
  }
}

let unsub: (() => void) | null = null;
let socketSeq = 0;

function bindSocket() {
  const service = useSocketService();
  if (!service) return;
  unsub = service.subscribe("signin", "done", (msg) => {
    const payload = msg.data as Record<string, unknown> | undefined;
    if (!payload) return;
    // 只处理本人的签到推送，避免多标签/跨用户串话误标已签到
    const payloadUserId = Number(payload.userId ?? (payload.result as Record<string, unknown> | undefined)?.userId ?? 0);
    if (payloadUserId && userId.value && payloadUserId !== Number(userId.value)) return;
    const result = payload.result as SignInResult | undefined;
    if (result && !result.alreadySigned) {
      const seq = ++socketSeq;
      applySignInResult(result);
      message.success(`签到成功！获得 ${result.todayPoints} 积分`);
      void refreshWithLevelFeedback(result.todayPoints ?? 0).then(() => {
        if (seq !== socketSeq) return;
      });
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
  <div class="system-page">
    <div class="system-page__header">
      <div>
        <p class="system-page__title">{{ t("pageCommands.signin.title") }}</p>
        <p class="system-page__subtitle">{{ t("pageCommands.signin.subtitle") }}</p>
      </div>
      <div class="system-page__actions">
        <ReButton icon="Refresh" :loading="!bootstrapped" @click="loadStatsAndToday">刷新</ReButton>
      </div>
    </div>

    <ReSkeleton v-if="!bootstrapped" :rows="5" animated />
    <template v-else>
      <!-- 统计区（独立失败/重试，不拖住日历与等级） -->
      <ReSkeleton v-if="statsLoading && !Object.keys(stats).length" :rows="2" animated />
      <ReErrorState
        v-else-if="statsFailed && !Object.keys(stats).length"
        size="compact"
        title="签到统计加载失败"
        description="网络或服务暂时不可用，日历与等级不受影响。请重试。"
        retry-text="重试"
        @retry="loadStatsAndToday"
      />
      <div v-else class="signin-stats">
        <ReSignInStatCard :title="t('pageCommands.signin.totalDays')" :value="stats.totalDays ?? 0" emoji="📅" />
        <ReSignInStatCard :title="t('pageCommands.signin.currentStreak')" :value="stats.currentStreak ?? 0" emoji="🔥" />
        <ReSignInStatCard :title="t('pageCommands.signin.maxStreak')" :value="stats.maxStreak ?? 0" emoji="🏆" />
        <ReSignInStatCard :title="t('pageCommands.signin.totalPoints')" :value="stats.totalPoints ?? 0" emoji="⭐" />
      </div>

      <div v-if="lastPointsBreakdown?.length" class="signin-breakdown" role="status" aria-live="polite">
        <span class="signin-breakdown__title">本次获得</span>
        <span v-for="item in lastPointsBreakdown" :key="`${item.ruleType}-${item.description}`">
          {{ item.description || item.ruleType }} +{{ item.points }}
        </span>
      </div>

      <div class="signin-workbench">
          <div class="signin-calendar-wrap">
            <ReSkeleton v-if="calendarLoading && !calendarDays.length" :rows="6" animated />
            <ReErrorState
              v-else-if="calendarFailed && !calendarDays.length"
              size="compact"
              title="日历加载失败"
              description="签到与等级不受影响，可重试本月日历。"
              retry-text="重试日历"
              @retry="loadCalendar"
            />
            <template v-else>
              <ReSignInCalendar
                :days="calendarDays"
                :current-month="currentMonth"
                :signed="signed"
                @prev-month="shiftCalendarMonth(-1)"
                @next-month="shiftCalendarMonth(1)"
              />
              <p v-if="calendarFailed" class="signin-inline-warn">本月日历加载失败，已保留上次月份，可重试。</p>
            </template>
          </div>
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
              @retry="loadLevel"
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
          <!-- 集章式签到卡：与等级卡同一动作的两个外观（章位数据来自后端连续天数，不本地累加） -->
          <ReSignInPunchCard
            :signed="signed"
            :signing="signing"
            :current-streak="stats.currentStreak ?? 0"
            :total-days="stats.totalDays ?? 0"
            :gained-points="gainedXp"
            @sign-in="handleSignIn"
          />
        </div>

        <ReCard :padding="16" :is-flex="false" class="system-page__card signin-ledger">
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
              <ReButton size="small" :disabled="pointsLoading || pointsPageNo <= 1" @click="loadPointsPage(pointsPageNo - 1)">上一页</ReButton>
              <span>第 {{ pointsPage.page }} 页</span>
              <ReButton
                size="small"
                :disabled="pointsLoading || pointsPageNo * pointsPageSize >= pointsPage.total"
                @click="loadPointsPage(pointsPageNo + 1)"
              >
                下一页
              </ReButton>
            </div>
          </div>
          <div v-else class="page-empty">
            <span class="page-empty__icon"><ReIcon name="Tickets" :size="22" /></span>
            <span class="page-empty__title">暂无积分流水</span>
            <span class="page-empty__desc">完成签到后，每次获得的经验与余额会在这里逐条记录。</span>
          </div>
        </ReCard>

        <ReCard :padding="16" :is-flex="false" class="system-page__card signin-rank">
          <div class="signin-rank__head">
            <h2>签到排行榜</h2>
            <ReSegmented
              :model-value="String(rankPeriod)"
              :options="[
                { label: '近 7 日', value: '7' },
                { label: '近 30 日', value: '30' },
              ]"
              aria-label="排行榜周期"
              @update:model-value="(v: string | number | boolean) => { rankPeriod = Number(v) as 7 | 30; loadRank(); }"
            />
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
          <div v-else class="page-empty">
            <span class="page-empty__icon"><ReIcon name="Trophy" :size="22" /></span>
            <span class="page-empty__title">暂无榜单数据</span>
            <span class="page-empty__desc">周期内有人签到后，这里会按连续天数与本期积分排行。</span>
          </div>
        </ReCard>
      </template>
  </div>
</template>

<style scoped>
/* 页面骨架复用 pages/system 的 system-page 通用类（页头 + 卡片 + 空态）；
 * 这里只保留签到自己的栅格与流水/榜单行。
 * 卡片 flex-shrink:0：.system-page 是 height:100% 的 flex 列，多卡片时默认 shrink
 * 会把卡片压扁并裁掉内容。 */
.system-page__card {
  flex: 0 0 auto;
}
.signin-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.signin-workbench {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

@media (max-width: 1100px) {
  .signin-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .signin-workbench {
    grid-template-columns: minmax(0, 1fr);
  }
}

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

.signin-calendar-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.signin-inline-warn {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
}

.signin-ledger {
  min-width: 0;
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

.signin-ledger__total {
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

.signin-rank {
  min-width: 0;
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
.signin-rank__meta {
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
