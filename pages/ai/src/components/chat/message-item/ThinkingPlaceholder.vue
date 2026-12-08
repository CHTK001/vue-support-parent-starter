<template>
  <!--
    AI 答复「首字还没回来」时的占位行。

    为什么需要它：`create` 帧一到，AI 气泡就建出来了，但正文要等第一个 token，
    这段时间（本机实测 5～50s）气泡里是**整块空白**，看起来像卡死。
    这里用「星芒 + 流光状态词 + 三点」表达正在思考；首字到了由正文顶替
    （由父组件 v-if 控制）。

    为什么文案会自己换：等待时间可能很长，同一句盯久了也像卡住。
    每 intervalMs 换一句，且保证不与上一句相同（见 utils/thinkingPhrases.ts）。

    等待增强（解决「像卡死」的三个感知来源）：
    ① 没有推进感 —— 三点持续跳动，表达「还在走」而不承诺进度；
    ② 不知道等了多久 —— 3 秒后显示已等待时长（表宽数字，刻意弱化）；
    ③ 等太久还在抖机灵 —— 超过 20s 文案自动切到「安抚档」（见 pickThinkingPhraseForElapsed）。

    无障碍：轮换的文字/秒数/三点对读屏器 aria-hidden（否则每几秒播报一次很吵），
    另外给一句固定的 sr-only 文案，读屏器只会听到一次「AI 正在思考」。
  -->
  <div class="thinking-ph" role="status">
    <div class="thinking-ph__row" :title="phrase">
      <!-- 星芒 + 流光状态词：与思考行、会话初始化同一套状态语言 -->
      <ThinkingLine class="thinking-ph__line" :active-text="phrase" :done="false" aria-hidden="true" />
      <!-- 三点：表达「仍在推进」，不承诺进度 -->
      <span class="thinking-ph__dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <!-- 已等待时长：3 秒前不显示（一闪而过的「1s」反而毛躁） -->
      <span v-if="elapsed >= 3" class="thinking-ph__clock" aria-hidden="true">{{ clockText }}</span>
      <!--
        长等待出口：超过 20s（安抚档门槛，见 utils/thinkingPhrases.ts）且父级
        允许时，占位行右侧补一颗低调「停止生成」。等 20s 以上用户只有干等和
        猜两个选项，停止入口在输入框里、视线外；这里把它递到眼前。
        只在长等待出现，不喧宾夺主；点击后由父级调用既有 abort 链路。
      -->
      <button
        v-if="showStop && elapsed >= stopAfterSec"
        type="button"
        class="thinking-ph__stop"
        :title="t('chat.input.stopGenerating')"
        @click="emit('stop')">
        {{ t('chat.input.stopGenerating') }}
      </button>
    </div>
    <span class="sr-only">AI 正在思考</span>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiService } from '@/services/ApiService'
import ThinkingLine from './ThinkingLine.vue'
import {
  getThinkingPhrases,
  pickThinkingPhrase,
  pickThinkingPhraseForElapsed,
  setCustomThinkingPhrases,
} from '@/utils/thinkingPhrases'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  /** 指定文案列表；不传则用会话管理里配置的列表（未配置时是内置默认） */
  phrases?: string[]
  /** 轮换间隔（毫秒） */
  intervalMs?: number
  /**
   * 是否允许显示长等待「停止生成」出口（默认关闭）。
   * 由父级按「该轮次真的可以被中止」决定：普通轮次 true，流式发起的
   * 子任务轮（不存在独立的 abort 语义）由父级传 false。
   */
  showStop?: boolean
  /** 长等待多久（秒）后出现「停止生成」出口；默认 20s（与安抚档门槛一致） */
  stopAfterSec?: number
}>(), {
  showStop: false,
  stopAfterSec: 20,
})

/** 出口按钮是否会被点击 —— 供父级监听的 stop 事件 */
const emit = defineEmits<{
  stop: []
}>()

/** 当前显示的一句 */
const phrase = ref(pickThinkingPhrase(props.phrases))
/** 已等待秒数（驱动秒数显示与长等待文案分档） */
const elapsed = ref(0)

/**
 * 取下一句：外部传入列表 > 会话管理配置 > 内置默认（按等待时长分档）。
 * 统一入口，避免轮换与配置就位两处逻辑漂移。
 */
function nextPhrase(): void {
  if (props.phrases && props.phrases.length > 0) {
    phrase.value = pickThinkingPhrase(props.phrases, phrase.value)
  } else {
    phrase.value = pickThinkingPhraseForElapsed(elapsed.value, phrase.value)
  }
}

/** 秒数展示：60s 内「12s」，超过后「1:23」，表宽数字不跳动 */
const clockText = computed(() => {
  const s = elapsed.value
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

/**
 * 一次性把「会话管理 → 会话配置」里配的占位文案拉进内存。
 *
 * <p>为什么组件自己拉：用户可能直接进会话页、根本没打开过设置页；只在设置页里灌数据的话，
 * 他自己配的文案要等下次进设置才生效。模块级 Promise 保证一个页面生命周期只请求一次，
 * 多个占位实例共享同一次请求。</p>
 *
 * <p>取不到不报错：这是纯装饰文案，拿不到就用内置默认，不值得打扰用户。</p>
 */
let phrasesLoaded: Promise<void> | null = null

function ensurePhrasesLoaded(): Promise<void> {
  if (!phrasesLoaded) {
    phrasesLoaded = apiService
      .fetchMergedGroupSettings('session')
      .then((response: any) => {
        // merged 响应是双层信封，与 SessionConfigSettings.pickField 同源口径
        const first = response?.data ?? response
        const items = Array.isArray(first) ? first : Array.isArray(first?.data) ? first.data : []
        const item = items.find((it: any) => it?.field === 'thinking_placeholder_phrases')
        setCustomThinkingPhrases(item?.value ?? item?.defaultValue)
      })
      .catch(() => {
        /* 拿不到就用内置默认文案 */
      })
  }
  return phrasesLoaded
}

let timer: ReturnType<typeof setInterval> | null = null
let clockTimer: ReturnType<typeof setInterval> | null = null
/** 秒表起点（单调时钟）：后台标签页被节流/休眠后恢复，秒数仍对得上真实等待时长 */
let clockStart = 0

/** 按单调时钟差值校准秒数：暂停期间不丢真实等待时长 */
function syncElapsed(): void {
  elapsed.value = Math.floor((performance.now() - clockStart) / 1000)
}

function stopTimers(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  if (clockTimer) {
    clearInterval(clockTimer)
    clockTimer = null
  }
}

function startTimers(): void {
  if (timer && clockTimer) return
  const gap = props.intervalMs && props.intervalMs > 0 ? props.intervalMs : 4500
  timer = setInterval(() => {
    nextPhrase()
  }, gap)

  // 秒表：1s 一跳，只改数字，不触发文案重排。
  // 用单调时钟差值而非累计 +1：浏览器会把后台标签页的 setInterval 节流到更低频
  // （深度休眠甚至分钟级），累计计数会越走越慢、与真实等待时长脱节；差值不受节流影响。
  clockTimer = setInterval(syncElapsed, 1000)
}

/**
 * 页面隐藏时暂停两个计时器：后台标签页里换文案、走秒都无人看，
 * setInterval 照跑纯耗电（浏览器节流只是降频，不是停）。
 * 秒表起点不动，回到前台先按差值校准一次，秒数自动对齐真实等待时长。
 */
function handleVisibilityChange(): void {
  if (document.hidden) {
    stopTimers()
  } else {
    syncElapsed()
    startTimers()
  }
}

onMounted(() => {
  clockStart = performance.now()
  startTimers()
  document.addEventListener('visibilitychange', handleVisibilityChange)

  // 配置到位后换一句（配置为空则保持内置默认，界面上不会闪）
  void ensurePhrasesLoaded().then(() => {
    nextPhrase()
  })
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  stopTimers()
})
</script>

<style scoped>
/*
  与「工作中」状态行同族的低调样式：13px、灰字、不抢正文的视线。
  不加背景/边框 —— 它本来就是一个临时占位，加容器反而像一条真消息。
*/
.thinking-ph {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 22px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 20px;
  user-select: none;
}

.thinking-ph__row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
  min-height: 22px;
}

.thinking-ph__line {
  min-width: 0;
  flex: none;
}

/* 三点：与触发选择器/会话初始化同一套点动效（错峰起伏，不是集体闪） */
.thinking-ph__dots {
  display: inline-flex;
  flex: none;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--bg-fill);
}

.thinking-ph__dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-tertiary);
  animation: thinking-ph-bounce 1.1s ease-in-out infinite;
}

.thinking-ph__dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.thinking-ph__dots i:nth-child(3) {
  animation-delay: 0.3s;
}

/* 已等待秒数：刻意弱化（小一号、半透明），在场但不催促；表宽数字不抖动 */
.thinking-ph__clock {
  flex: 0 0 auto;
  font-size: 12px;
  line-height: 18px;
  color: var(--text-tertiary);
  opacity: 0.75;
  font-variant-numeric: tabular-nums;
}

/*
  长等待「停止生成」出口：与占位同族的小号文字按钮（12px、无边框背景）。
  只在等 20s 以上才出现，位置在秒数右侧，视线从「等」自然过渡到「可以停」。
*/
.thinking-ph__stop {
  flex: 0 0 auto;
  padding: 0 6px;
  height: 20px;
  line-height: 20px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.15s ease, opacity 0.15s ease;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}

.thinking-ph__stop:hover {
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
  opacity: 1;
}

.thinking-ph__stop:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

@keyframes thinking-ph-bounce {
  0%,
  60%,
  100% {
    transform: none;
    opacity: 0.45;
  }

  30% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .thinking-ph__dots i {
    animation: none;
    opacity: 0.7;
  }
}
</style>
