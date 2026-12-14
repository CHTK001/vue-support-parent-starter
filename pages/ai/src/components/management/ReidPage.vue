<template>
  <div class="reid-root" data-page="reid">
    <div class="reid-body">
      <!-- ==================== 左：图片舞台 ==================== -->
      <section class="reid-stage">
        <div class="reid-stage-inner">
          <!--
            分组条：分组是第一层隔离（每组一套轨迹库），观测与检索都只发生在当前分组内。
            用 allow-create 允许直接敲一个新分组名 —— 分组本身没有「建库」这个动作，
            第一次观测落进去即存在，强制先建库只会多一步无意义的操作。
          -->
          <div class="reid-group">
            <el-icon class="reid-group-icon"><Collection /></el-icon>
            <span class="reid-group-label">分组</span>
            <el-select
              v-model="groups"
              class="reid-group-select"
              placeholder="选择或输入分组"
              filterable
              multiple
              collapse-tags
              allow-create
              default-first-option
              :disabled="busy"
              @change="onGroupChange"
            >
              <ReOption v-for="g in groupOptions" :key="g" :label="g" :value="g" />
            </el-select>
            <ReSegmented v-model="modeSegment" :options="MODE_OPTIONS" aria-label="操作模式" :disabled="busy" />
            <span class="reid-group-hint">不同分组各有一套记录库，互不可见</span>
          </div>

          <!-- 空态 + 有图换图统一走 LibraryUploadSlot（点击 / 拖放 / Ctrl+V）；
               舞台预览区仍保留叠框层，换图入口在下方操作条 -->
          <LibraryUploadSlot
            v-if="!previewUrl"
            class="reid-drop"
            :class="{ 'is-disabled': !available }"
            :disabled="!available || busy"
            :icon="Picture"
            :icon-size="46"
            :text="mode === 'observe' ? '上传一帧监控画面，开始观测' : '上传一张人脸照片，检索记录'"
            :subtext="mode === 'observe'
              ? '点击选择、拖入，或 Ctrl+V 粘贴；每次观测生成一条记录，按分组与摄像头存入底库'
              : '点击选择、拖入，或 Ctrl+V 粘贴；在已观测的记录中找出最相似的人'"
            paste
            preview-class="reid-stage-preview"
            @picked="onStagePicked"
          />

          <!-- 图片 + 检测框叠加层 -->
          <div v-else class="reid-canvas" :class="{ 'is-busy': busy }">
            <div v-if="previewBroken" class="reid-preview-broken" role="status">
              <el-icon :size="28"><Warning /></el-icon>
              <span>预览加载失败，请更换图片后重试</span>
            </div>
            <img v-else :src="previewUrl" class="reid-img" alt="待观测画面" @error="previewBroken = true" @load="previewBroken = false" />

            <!--
              叠加层与图片用同一 viewBox + 同一 preserveAspectRatio，
              二者缩放/留白完全一致，检测框坐标即可直接落在原图像素上。
            -->
            <svg
              v-if="faces.length && natural.w"
              class="reid-overlay"
              :viewBox="`0 0 ${natural.w} ${natural.h}`"
              preserveAspectRatio="xMidYMid meet"
            >
              <rect
                v-for="(f, i) in faces"
                :key="i"
                class="reid-box"
                :class="{
                  'is-new': !f.matched,
                  'is-face': f.matchType === 'FACE',
                  'is-reid': f.matchType === 'REID',
                  'is-invalid': f.matchType === 'INVALID',
                }"
                :x="f.x"
                :y="f.y"
                :width="f.width"
                :height="f.height"
                rx="18"
              ><title>{{ faceTitle(f) }}</title></rect>
            </svg>

            <!-- 处理中遮罩 -->
            <div v-if="busy" class="reid-mask">
              <ReLoader loading size="lg" :fullscreen="false" />
              <span class="reid-mask-text">{{ mode === 'observe' ? '正在观测…' : '正在检索…' }}</span>
            </div>

            <!-- 角标：观测完成 -->
            <div v-else-if="observeResult" class="reid-found">
              <div class="reid-found-title">
                <el-icon><Aim /></el-icon>观测完成
              </div>
              <div class="reid-found-sub">
                检出 {{ observeResult.faceCount }} 张脸 · 命中既有轨迹 {{ observeResult.matched }} · 新建轨迹 {{ observeResult.newTracks }}
                <template v-if="observeResult.persistedCount != null">
                  · 已入库 {{ observeResult.persistedCount }}
                </template>
              </div>
              <!-- 分流统计：清晰脸走识别、模糊脸走重识别，两条路一起跑 -->
              <div class="reid-found-split">
                <span class="reid-split-item is-face">
                  <i class="reid-split-dot" />人脸识别 {{ observeResult.faceMatches ?? 0 }}
                </span>
                <span class="reid-split-item is-reid">
                  <i class="reid-split-dot" />重识别 {{ observeResult.reidMatches ?? 0 }}
                </span>
                <!-- 不合规：低于 ReID 阈值，明确提示且不落库（不是一条结果行） -->
                <span v-if="observeResult.invalidCount" class="reid-split-item is-invalid">
                  <i class="reid-split-dot" />不合规 {{ observeResult.invalidCount }}
                </span>
                <span v-if="observeResult.persistenceFailures" class="reid-split-item is-invalid">
                  <i class="reid-split-dot" />入库失败 {{ observeResult.persistenceFailures }}
                </span>
              </div>
            </div>

            <!-- 未检出人脸 -->
            <div v-else-if="done && !faces.length && !faceResults.length && !searchHits.length" class="reid-noface">
              <el-icon :size="20"><Warning /></el-icon>
              <span>未检测到人脸，请换一张正面清晰的画面</span>
            </div>
          </div>

          <!-- 观测参数（模式 = 观测时显示） -->
          <div v-if="previewUrl && mode === 'observe'" class="reid-params">
            <el-select
              v-model="cameraId"
              class="reid-param"
              filterable
              allow-create
              default-first-option
              clearable
              placeholder="摄像头（留空用配置默认）"
              title="已观测过的摄像头可直接选；留空用配置默认"
            >
              <ReOption v-for="c in cameraOptions" :key="c" :label="c" :value="c" />
            </el-select>
            <el-input v-model="sourceId" placeholder="来源帧（留空自动生成）" class="reid-param">
              <template #suffix><el-tooltip content="留空自动生成 frame-时间戳"><el-icon><Aim /></el-icon></el-tooltip></template>
            </el-input>
            <el-input-number v-model="lat" :precision="7" :controls="false" placeholder="纬度（非必填）" class="reid-param-num">
              <template #suffix><el-tooltip content="选填，范围 -90~90；留空表示不记录坐标"><span tabindex="0" aria-label="纬度范围说明"><el-icon><InfoFilled /></el-icon></span></el-tooltip></template>
            </el-input-number>
            <el-input-number v-model="lng" :precision="7" :controls="false" placeholder="经度（非必填）" class="reid-param-num">
              <template #suffix><el-tooltip content="选填，范围 -180~180；留空表示不记录坐标"><span tabindex="0" aria-label="经度范围说明"><el-icon><InfoFilled /></el-icon></span></el-tooltip></template>
            </el-input-number>
          </div>

          <!-- 操作条 -->
          <div v-if="previewUrl" class="reid-actions">
            <LibraryUploadSlot
              class="reid-change-slot"
              :disabled="!available || busy"
              :icon="FolderOpened"
              :icon-size="16"
              text="更换图片（可拖放 / 粘贴）"
              paste
              @picked="onStagePicked"
            />
            <ReButton
              v-if="mode === 'observe'"
              class="reid-btn reid-btn-brand"
              :disabled="busy || !available"
              :loading="busy"
              @click="runObserve"
            >
              <el-icon v-if="!busy"><Aim /></el-icon>观测并入库
            </ReButton>
            <ReButton
              v-else
              class="reid-btn reid-btn-brand"
              :disabled="busy || !available"
              :loading="busy"
              @click="runSearchFromButton"
            >
              <el-icon v-if="!busy"><Search /></el-icon>检索记录
            </ReButton>
          </div>
        </div>
      </section>

      <!-- ==================== 右：轨迹卡片 ==================== -->
      <aside class="reid-panel">
        <header class="reid-panel-head">
          <h2 class="reid-panel-title">人员记录</h2>
          <span class="reid-dots"><i v-for="n in 5" :key="n" /></span>
        </header>

        <!-- 分类切换 -->
        <nav class="reid-tabs" aria-label="人员记录分类" @keydown="onTabListKeydown">
          <button
            v-for="t in TABS"
            :key="t.key"
            type="button"
            role="tab"
            class="reid-tab"
            :data-tab-key="t.key"
            :class="{ 'is-active': activeTab === t.key }"
            :aria-selected="activeTab === t.key ? 'true' : 'false'"
            :tabindex="activeTab === t.key ? 0 : -1"
            :title="t.hint"
            @click="switchTab(t.key)"
          >
            {{ t.label }}
          </button>
          <button
            type="button"
            class="reid-tab reid-tab-export"
            :disabled="!cards.length"
            title="导出当前列表为 CSV（命中含相似度/分流类型，记录含轨迹信息）"
            @click="exportCsv"
          >
            导出 CSV
          </button>
        </nav>

        <!-- 记录筛选：两页签常驻；命中页签展示说明但不改变命中结果口径 -->
        <div class="reid-filters">
          <el-input v-if="activeTab === 'all'" v-model="recordKeyword" placeholder="按姓名 / 摄像头 / 记录名筛选" clearable class="reid-filter-keyword">
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
          <span v-else class="reid-filter-hit-hint">命中页签只显示本次检索结果；切回「全部」可按关键词筛选底库记录</span>
          <ReSegmented v-model="crossFilter" :options="MODE_FILTER_OPTIONS" aria-label="跨镜筛选" />
        </div>

        <!-- 首载骨架：与真实卡片同盒形，不拿「0 条」冒充还没拉到 -->
        <div v-if="!obsBootstrapped && obsLoading" class="reid-grid reid-skeleton-grid" aria-busy="true">
          <div v-for="i in 4" :key="'sk' + i" class="reid-card reid-skeleton-card">
            <div class="reid-skeleton sk-line" />
            <div class="reid-skeleton sk-line sk-short" />
            <div class="reid-skeleton sk-line" />
          </div>
        </div>

        <!-- 加载失败：亮重试并保留上次成功数据，不伪装成空库 -->
        <div v-else-if="obsError && !observations.length" class="reid-blank">
          <el-icon :size="30" class="reid-blank-icon"><Warning /></el-icon>
          <p class="reid-blank-title">人员记录加载失败</p>
          <p class="reid-blank-desc">{{ obsError }}</p>
          <ReButton type="primary" :loading="obsLoading" @click="loadObservations">重新加载</ReButton>
        </div>

        <!-- 卡片列表 -->
        <div v-else-if="cards.length" class="reid-grid">
          <article
            v-for="c in cards"
            :key="`${c.faceIndex ?? 0}-${c.id}`"
            class="reid-card"
            :class="{ 'is-cross': c.crossCamera, 'is-invalid': c.matchType === 'INVALID' }"
          >
            <div class="reid-card-body">
              <img
                v-if="c.thumbnail"
                class="reid-card-thumb"
                :src="thumbnailSrc(c.thumbnail)"
                :alt="c.faceName || c.name || c.id"
                loading="lazy"
              />
              <div class="reid-card-main">
                <div class="reid-card-head">
                  <!-- 逐脸检索的结果标出「属于第几张脸」：一张脸一行，多脸不会混成一条 -->
                  <span v-if="c.faceIndex" class="reid-card-face">第 {{ c.faceIndex }} 张脸</span>
                  <span class="reid-card-id">{{ c.id }}</span>
                  <!-- 分流类型标注：清晰脸走人脸识别（给出姓名），模糊脸走重识别（给出轨迹） -->
                  <ReTag
                    v-if="c.matchType"
                    :type="c.matchType === 'FACE' ? 'success' : c.matchType === 'INVALID' ? 'warning' : 'info'"
                    size="small"
                    class="reid-card-type"
                  >
                    {{ c.matchType === "FACE" ? "人脸识别" : c.matchType === "INVALID" ? "不合规" : "重识别" }}
                  </ReTag>
                  <ReTag v-if="c.crossCamera" type="warning" size="small">跨镜</ReTag>
                  <!-- 分组标注：卡片列表是按分组拉回来的，标出来用户才知道「这条属于哪一组」 -->
                  <ReTag v-if="c.group" size="small" effect="plain" class="reid-card-group">{{ c.group }}</ReTag>
                </div>
                <!-- 不合规 / 未命中：明确交代这张脸为什么没有结果，而不是让它凭空消失 -->
                <p v-if="c.reason" class="reid-card-reason">{{ c.reason }}</p>
                <!-- 名字：人脸识别命中的姓名，否则是底库这条观测的记录名 -->
                <p v-if="c.faceName || c.name" class="reid-card-name">
                  <el-icon><User /></el-icon>
                  <b>{{ c.faceName || c.name }}</b>
                </p>
                <p class="reid-card-cams" :title="c.cameraIds.join(' → ')">{{ c.cameraIds.join(' → ') }}</p>
                <p class="reid-card-meta">
                  <b class="reid-card-count">{{ c.observations }}</b> 次观测
                  <span class="reid-card-sep">|</span>
                  <span>{{ formatTime(c.lastSeen) }}</span>
                </p>
                <p v-if="c.similarity != null" class="reid-card-score">相似度 {{ (c.similarity * 100).toFixed(1) }}%</p>
                <p v-else-if="c.lat != null && c.lng != null" class="reid-card-geo">{{ c.lat }}, {{ c.lng }}</p>
              </div>
            </div>
          </article>
        </div>

        <!-- 空态 -->
        <div v-else-if="obsBootstrapped && !obsError" class="reid-blank">
          <el-icon :size="34" class="reid-blank-icon"><Aim /></el-icon>
          <p class="reid-blank-title">{{ blankTitle }}</p>
          <p class="reid-blank-desc">{{ blankDesc }}</p>
        </div>

        <p class="reid-panel-hint">
          已选分组 <b>{{ groupTags }}</b>（检索范围） · 共 <b>{{ observations.length }}</b> 条记录
        </p>

        <ReButton v-if="observations.length" link type="danger" class="reid-clear" :disabled="busy" @click="clearObservations">
          清空全部记录
        </ReButton>

        <!-- 当前模型（只读，取自系统设置） -->
        <p class="reid-model">
          <el-icon><Setting /></el-icon>
          <span>检测模型 <b>{{ detectorModel || '未配置' }}</b></span>
          <span class="reid-dot">·</span>
          <span>特征模型 <b>{{ featureModel || '未配置' }}</b></span>
        </p>

        <!-- 模型未配齐 → 本页不可用 -->
        <div v-if="!available" class="reid-gate">
          <el-icon><Warning /></el-icon>
          <div>
            <p class="reid-gate-title">{{ statusError ? '人脸重识别状态未知' : '人脸重识别未启用' }}</p>
            <p class="reid-gate-desc" v-if="statusError">
              能力状态接口读取失败（/v2/reid/stats 异常），无法确认检测/特征模型是否可用。请查看服务端日志后刷新重试，不要按「未配置」去改模型。
            </p>
            <p class="reid-gate-desc" v-else>
              还需配置人脸检测模型与人脸特征模型。请到「系统设置 → 人脸重识别配置」中选择模型，保存后立即生效。
            </p>
            <ReButton link type="primary" @click="gotoSettings">前往配置</ReButton>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { message } from "@repo/core";
import { downloadCsv, fileTimestamp, formatPercent } from "@repo/utils";
import { useRouter } from "vue-router";
import { Aim, Collection, FolderOpened, InfoFilled, Picture, Search, Setting, User, Warning } from "@element-plus/icons-vue";
import ReLoader from "@repo/ui/re-loader";
import { apiService } from "@/services/ApiService";
import { DEFAULT_GROUP, useLibraryGroups } from "@/composables/useLibraryGroups";
import type { ReidFaceBox, ReidFaceResult, ReidHit, ReidLibraryItem, ReidObserveResult } from "@/services/modules/reid.api";
import { ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReSegmented from "@repo/ui/re-segmented";
import LibraryUploadSlot from "../library/LibraryUploadSlot.vue";

/**
 * 人脸重识别页面。
 *
 * <p><b>视觉骨架与人脸识别页一致</b>：左侧图片舞台（图上叠检测框）+ 右侧常驻卡片栏。
 * 差别只在语义 —— 人脸页右侧是「相似面孔」，这里是「人员记录」。</p>
 *
 * <p>两种操作模式（观测 / 以图搜人）共用同一个舞台，由右侧卡片栏底部的按钮切换：
 * 这样上传区、叠加层、操作条都只有一套实现，不会出现两份长得不一样的布局。</p>
 *
 * <p><b>本页只做事：观测（落底库）、检索、看人员。</b>
 * 观测落库的一条记录就是一个人；<b>不做跨帧轨迹汇聚</b> ——
 * 每一次观测都是独立存在的，下次打开页面、换个分组、供他人查看，数据都在
 * 底库里，不再依赖那条按 track_id 聚合成一条轨迹的链表。</p>
 *
 * <p><b>配置不在这里。</b>模型与归并参数统一在「系统设置 → 人脸重识别配置」。
 * 本页只做事：观测（落底库）、检索、看人员。</p>
 */

/** 操作模式：观测 / 检索。 */
type Mode = "observe" | "search";

/** 模式分段选项：上提到舞台顶部，两段语义一眼可见。 */
const MODE_OPTIONS = [
  { label: "观测画面", value: "observe" },
  { label: "以图搜人", value: "search" },
];

/** 卡片分类。 */
const TABS = [
  { key: "all", label: "全部", hint: "当前分组下的全部记录" },
  { key: "hit", label: "命中", hint: "只看本次检索命中的记录" },
];

const router = useRouter();

/** 当前模式。 */
const mode = ref<Mode>("observe");

/** 模式分段控件的双向绑定值（与 mode 同源，避免控件先变、结果后清的半拍错位）。 */
const modeSegment = computed({
  get: () => mode.value,
  set: (v: string | number | boolean) => setMode(v === "search" ? "search" : "observe"),
});

/** 当前分类。 */
const activeTab = ref("all");

/** 图片预览地址。 */
const previewUrl = ref("");
/** 预览图加载失败：blob 失效/解码失败时舞台不再空白误判为未检出。 */
const previewBroken = ref(false);

/** 图片原始尺寸（叠框 viewBox 用）。 */
const natural = ref({ w: 0, h: 0 });

/** 观测结果。 */
const observeResult = ref<ReidObserveResult | null>(null);

/** 本帧检测框。 */
const faces = ref<ReidFaceBox[]>([]);

/** 以图搜人命中。 */
const searchHits = ref<ReidHit[]>([]);

/** 以图搜人的逐脸结果（一张脸一行，多脸即多行；含不合规的提示）。 */
const faceResults = ref<ReidFaceResult[]>([]);

/** 底库观测记录（人员）列表。 */
const observations = ref<ReidLibraryItem[]>([]);

/** 记录加载状态：首载骨架与失败重试靠它区分「还没来」与「确实为空」。 */
const obsLoading = ref(false);
const obsError = ref("");
/** 是否至少成功拉过一次（失败后保留上次真值，不拿 0 条冒充空库）。 */
const obsBootstrapped = ref(false);

/** 记录区筛选：关键词（姓名/摄像头/记录名）+ 跨镜（仅命中轨迹有意义）。 */
const recordKeyword = ref("");
const recordCrossOnly = ref(false);
const MODE_FILTER_OPTIONS = [
  { label: "全部记录", value: false },
  { label: "仅跨镜", value: true },
];
const crossFilter = computed({
  get: () => recordCrossOnly.value,
  set: (v: string | number | boolean) => { recordCrossOnly.value = v === true; },
});

/** 摄像头历史联想：从已加载记录里去重，输入时下拉提示已用过的摄像头。 */
const cameraOptions = computed(() => {
  const set = new Set<string>();
  for (const o of observations.value) {
    const c = String(o.cameraId ?? "").trim();
    if (c) set.add(c);
  }
  return [...set].sort();
});

/** 经纬度校验：留空合法，填了必须在合法范围。 */
function geoInvalid(): boolean {
  const la = lat.value;
  const ln = lng.value;
  if (la != null && (la < -90 || la > 90)) return true;
  if (ln != null && (ln < -180 || ln > 180)) return true;
  return false;
}

/**
 * 当前分组。
 *
 * <p>分组是第一层隔离：观测落库、轨迹列表、检索范围、清空都只作用于它。
 * 默认 default 与后端「不带分组」的语义一致（历史数据也归属 default）。</p>
 */
const { group, groups, groupOptions, loadGroups, rememberGroups, setGroups, joinGroups } = useLibraryGroups("reid");

/**
 * 当前检索范围（多选分组）的展示名。
 *
 * <p>必须在这里就拼成字符串：直接渲染数组，插值会把数组原样 JSON 化，
 * 页面上出现的是 {@code [ "default", "reid-ui" ]} 而不是「default、reid-ui」。</p>
 */
const groupTags = computed(() => {
  const list = groups.value.filter((g) => String(g ?? '').trim() !== '');
  return (list.length ? list : [DEFAULT_GROUP]).join('、');
});

/** 摄像头 / 来源帧 / 经纬度。 */
const cameraId = ref("");
const sourceId = ref("");
const lat = ref<number | null>(null);
const lng = ref<number | null>(null);

/** 能力是否就绪。 */
const available = ref(false);

/**
 * 能力状态接口是否失败（/v2/reid/stats）。
 *
 * <p>与「模型没配」必须分开：接口挂了时 `available` 也会是 false，
 * 但让运维去看设置里选模型是错方向。</p>
 */
const statusError = ref(false);

/** 模型标识（只读展示）。 */
const detectorModel = ref("");
const featureModel = ref("");

/** 处理中。 */
const busy = ref(false);

/** 是否已执行过一次操作（区分「没做过」与「做了没脸」）。 */
const done = ref(false);

/** 上次选择的文件。 */
const lastFile = ref<File | Blob | null>(null);

/** 右侧卡片的行：底库观测记录与检索命中项共享骨架（每行必有 `id`）。 */
type ReidCard = {
  /** 行标识：观测记录用记录 ID，命中项用轨迹 ID。 */
  id: string;
  /** 记录名（记录没起名的兜底）。 */
  name?: string | null;
  /** 关联人脸姓名（人脸识别命中时非空）。 */
  faceName?: string | null;
  /** 摄像头集合（多摄像头 = 跨镜子轨迹；人员行只有单车道摄像头）。 */
  cameraIds: string[];
  /** 观测次数（人员行为 1 次）。 */
  observations: number;
  /** 是否跨摄像头（人员行没有）。 */
  crossCamera: boolean;
  /** 最后一次出现时间（毫秒） */
  lastSeen: number;
  /** 最后观测的纬度（非必填） */
  lat: string | number | null;
  /** 最后观测的经度（非必填） */
  lng: string | number | null;
  /** 相似度（人员行没有）。 */
  similarity: number | null;
  /** 分流类型（人员行没有）。 */
  matchType: "FACE" | "REID" | "INVALID" | null;
  /** 该结果属于第几张脸（逐脸检索时；人员行没有）。 */
  faceIndex?: number | null;
  /** 不合规的提示文案（其余为空）。 */
  reason?: string | null;
  /** 裁剪脸缩略图（base64 或 data URL；命中轨迹 thumbnail / 记录行 thumbnail）。 */
  thumbnail?: string | null;
  /** 所属分组 */
  group: string;
};

/** 右侧卡片数据：检索命中时用逐脸结果，否则用底库观测记录。 */
const cards = computed<ReidCard[]>(() => {
  if (activeTab.value === "hit") {
    // 逐脸结果：每张脸都要有一行交代去路 —— 命中就给命中项，
    // 不合规就给提示，认不出人也给出「该脸未命中」，不把没有结果的脸藏掉。
    const out: ReidCard[] = [];
    for (const face of faceResults.value) {
      const faceLabel = `第 ${face.index} 张脸`;
      if (face.decision === "INVALID") {
        out.push({
          id: faceLabel,
          name: null,
          faceName: null,
          cameraIds: [],
          observations: 0,
          crossCamera: false,
          lastSeen: 0,
          lat: null,
          lng: null,
          similarity: null,
          matchType: "INVALID",
          faceIndex: face.index,
          reason: face.reason ?? "图片不合规：人脸质量低于 ReID 阈值",
          group: group.value,
        });
        continue;
      }
      if (!face.hits.length) {
        out.push({
          id: faceLabel,
          name: null,
          faceName: null,
          cameraIds: [],
          observations: 0,
          crossCamera: false,
          lastSeen: 0,
          lat: null,
          lng: null,
          similarity: null,
          matchType: face.decision,
          faceIndex: face.index,
          // decision 为 null 表示后端没给结论，不能说成「未命中」——
          // 那是「跑完了没查到」，两者对用户的意义完全不同。
          reason: face.decision ? "该脸未命中底库记录" : "该脸未返回分流结论（接口未给出 decision）",
          group: group.value,
        });
        continue;
      }
      for (const h of face.hits) {
        out.push({
          id: h.trackId,
          name: null,
          faceName: h.faceName ?? h.track?.faceName ?? null,
          cameraIds: h.track?.cameraIds ?? [],
          observations: h.track?.observations ?? 0,
          crossCamera: h.track?.crossCamera ?? false,
          lastSeen: h.track?.lastSeen ?? 0,
          lat: h.track?.lat ?? null,
          lng: h.track?.lng ?? null,
          similarity: h.similarity,
          // 分流类型与姓名：FACE = 人脸识别认出了是谁，REID = 模糊脸只知轨迹
          matchType: h.matchType ?? face.decision,
          faceIndex: face.index,
          reason: null,
          thumbnail: h.track?.thumbnail ?? null,
          group: h.track?.group ?? group.value,
        });
      }
    }
    if (out.length) {
      return out;
    }
    // 逐脸结果为空时（旧后端或接口回落）仍按铺平的命中项展示
    return searchHits.value.map((h) => ({
      id: h.trackId,
      name: null as string | null,
      faceName: h.faceName ?? h.track?.faceName ?? null,
      cameraIds: h.track?.cameraIds ?? [],
      observations: h.track?.observations ?? 0,
      crossCamera: h.track?.crossCamera ?? false,
      lastSeen: h.track?.lastSeen ?? 0,
      lat: h.track?.lat ?? null,
      lng: h.track?.lng ?? null,
      similarity: h.similarity as number | null,
      matchType: h.matchType ?? null,
      thumbnail: h.track?.thumbnail ?? null,
      group: h.track?.group ?? group.value,
    }));
  }
  // 人员记录：每一条观测就是底库里的一个人，不做跨帧轨迹汇聚
  const all = observations.value.map((o) => ({
    id: o.id,
    name: o.name ?? o.faceName ?? null,
    faceName: o.faceName ?? null,
    cameraIds: o.cameraId ? [o.cameraId] : [],
    observations: 1,
    crossCamera: false,
    lastSeen: toEpoch(o.createTime),
    lat: o.lat ?? null,
    lng: o.lng ?? null,
    similarity: null as number | null,
    matchType: null,
    thumbnail: o.thumbnail ?? null,
    group: o.group ?? group.value,
  }));
  const k = recordKeyword.value.trim().toLowerCase();
  return all.filter((c) => {
    if (recordCrossOnly.value && !c.crossCamera) return false;
    if (!k) return true;
    const hay = `${c.id} ${c.name ?? ""} ${c.faceName ?? ""} ${c.cameraIds.join(" ")}`.toLowerCase();
    return hay.includes(k);
  });
});

/** 空态标题。 */
const blankTitle = computed(() => {
  if (activeTab.value === "hit") return "还没有检索结果";
  if (recordKeyword.value.trim() || recordCrossOnly.value) return "没有符合筛选的记录";
  if (!observations.value.length) return "暂无观测记录";
  return "暂无观测记录";
});

/** 空态说明。 */
const blankDesc = computed(() => {
  if (activeTab.value === "hit") {
    return "上传一张人脸照片后点「检索记录」，命中的记录会出现在这里";
  }
  if (recordKeyword.value.trim() || recordCrossOnly.value) {
    return "清空关键词或切回「全部记录」即可看到全部分组记录";
  }
  return "上传一帧监控画面并观测后，人员记录会自动落库";
});

/**
 * 导出当前右栏列表为 CSV。
 *
 * <p>检索命中导出逐脸命中明细（相似度/分流类型/归属脸），观测记录导出底库台账。
 * 后端没有导出接口，纯浏览器侧生成；带 BOM 保证 Excel 打开中文不乱码。</p>
 */
function exportCsv(): void {
  const rows = cards.value;
  if (!rows.length) {
    message.warning("当前列表没有可导出的数据");
    return;
  }
  downloadCsv(`reid-${activeTab.value === "hit" ? "hits" : "records"}-${fileTimestamp()}.csv`, [
    [
      "记录/轨迹ID",
      "人脸姓名",
      "分流类型",
      "相似度",
      "第几张脸",
      "摄像头",
      "观测次数",
      "跨摄像头",
      "最后出现时间",
      "纬度",
      "经度",
      "分组",
      "备注",
    ],
    ...rows.map((c) => [
      c.id,
      c.faceName || c.name || "",
      c.matchType ?? "",
      c.similarity != null ? formatPercent(c.similarity) : "",
      c.faceIndex ?? "",
      c.cameraIds.join(" / "),
      c.observations,
      c.crossCamera ? "是" : "否",
      c.lastSeen ? new Date(c.lastSeen).toLocaleString("zh-CN") : "",
      c.lat ?? "",
      c.lng ?? "",
      c.group,
      c.reason ?? "",
    ]),
  ]);
  message.success(`已导出 ${rows.length} 条`);
}

/**
 * 时间格式化：日期 + 时分秒，跨天轨迹不再只剩 HH:mm:ss 误导。
 *
 * @param ts 毫秒时间戳
 * @returns YYYY-MM-DD HH:mm:ss
 */
function formatTime(ts: number): string {
  if (!ts) return "-";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 底库观测时间转毫秒时间戳。
 *
 * <p>后端送回的是 {@code LocalDateTime} 字符串（如 {@code 2026-10-31T15:30:00}），
 * 卡片.line 统一按毫秒时间戳展示，否则类型悬空不好管。</p>
 *
 * @param value 后端返回的时间字符串
 * @returns 毫秒时间戳；无法解析时返回 0
 */
function toEpoch(value?: string | number | null): number {
  if (typeof value === 'number') return value;
  if (value == null) return 0;
  const d = new Date(String(value).replace('T', ' '));
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

/**
 * 缩略图地址收敛：后端 thumbnail 可能是裸 base64 或 data URL，统一成 data URL 供 img.src。
 *
 * @param raw 后端 thumbnail 原值
 * @returns 可直接给 img.src 的地址；空返回空串
 */
function thumbnailSrc(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  return s.startsWith("data:") || s.startsWith("http") || s.startsWith("blob:") ? s : `data:image/jpeg;base64,${s}`;
}

/**
 * 检测框的悬浮说明：标出这张脸走了哪条路。
 *
 * <p>清晰人脸走人脸识别（能给出姓名），模糊人脸走重识别（只知轨迹）——
 * 框的颜色与这条说明对应，用户不必猜每个框的含义。</p>
 *
 * @param f 人脸框
 * @returns 说明文本
 */
function faceTitle(f: ReidFaceBox): string {
  const kind = f.matchType === "FACE" ? "人脸识别"
    : f.matchType === "REID" ? "重识别"
    : f.matchType === "INVALID" ? "不合规" : "待分流";
  const name = f.faceName ? ` · ${f.faceName}` : "";
  const conf = typeof f.confidence === "number" ? ` · 置信度 ${(f.confidence * 100).toFixed(0)}%` : "";
  const reason = f.reason ? ` · ${f.reason}` : "";
  return `${kind}${name}${conf}${reason}`;
}

/**
 * 上传槽统一出口：点击 / 拖放 / Ctrl+V 粘贴都汇到这里。
 *
 * <p>能力未就绪时由模板 disabled 挡住，这里再兜一道，避免未来新入口绕过。</p>
 *
 * @param files 上传槽交来的文件
 */
function onStagePicked(files: File[]) {
  const file = files[0];
  if (!file) return;
  if (!available.value) {
    message.warning("人脸重识别未启用：请先在「系统设置 → 人脸重识别配置」中选好检测与特征模型");
    return;
  }
  setStageFile(file);
}

/** 选图后的收尾：清上帧结果、建预览、取原图尺寸（叠框几何依赖它）。 */
function setStageFile(file: File) {
  lastFile.value = file;
  previewBroken.value = false;
  faces.value = [];
  faceResults.value = [];
  observeResult.value = null;
  searchHits.value = [];
  done.value = false;
  const url = URL.createObjectURL(file);
  // 换图前回收上一张的 blob URL：连续换 N 次会留 N 个引用，大图场景是实打实的内存占用
  if (previewUrl.value.startsWith("blob:")) {
    URL.revokeObjectURL(previewUrl.value);
  }
  previewUrl.value = url;
  // 取原图尺寸：叠框 viewBox 必须与原图一致，否则框会错位
  const img = new Image();
  img.onload = () => {
    natural.value = { w: img.naturalWidth, h: img.naturalHeight };
  };
  img.src = url;
}

/** 切换模式：两段控件与面板底部入口共用，语义（清结果/切页签）只此一份。 */
function setMode(next: Mode) {
  if (mode.value === next) return;
  mode.value = next;
  // 模式语义不同：观测结果与检索命中不能混在同一张舞台上
  observeResult.value = null;
  searchHits.value = [];
  faceResults.value = [];
  faces.value = [];
  done.value = false;
  if (next === "search") {
    activeTab.value = "hit";
  }
}

/**
 * 切换卡片分类。
 *
 * @param key 分类键
 */
function switchTab(key: string) {
  activeTab.value = key;
}

/** 页签键盘：左右方向键在「全部/命中」间移动，Home/End 到首尾；Enter/空格沿用按钮原生激活。 */
function onTabListKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  if (!target?.classList.contains("reid-tab") || target.classList.contains("reid-tab-export")) return;
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const current = TABS.findIndex((t) => t.key === activeTab.value);
  let next = current;
  if (event.key === "ArrowLeft") next = Math.max(0, current - 1);
  if (event.key === "ArrowRight") next = Math.min(TABS.length - 1, current + 1);
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = TABS.length - 1;
  const tab = TABS[next];
  if (!tab) return;
  switchTab(tab.key);
  requestAnimationFrame(() => {
    const btn = document.querySelector<HTMLButtonElement>(`.reid-tab[data-tab-key="${tab.key}"]`);
    btn?.focus();
  });
}

/**
 * 切换分组（多选检索范围）。
 *
 * <p>多选选择器把完整的组名列表写入 {@link groups} 并调用 {@link setGroups}
 * （让 {@link group} 与第一组分选同步），这里只做副作用：手输的新分组进选项，
 * 换组 = 换了一整套轨迹库，把上一组的观测结果与命中留在屏幕上会与卡片自相矛盾，
 * 所以清空。</p>
 *
 * @param selected 选中的分组（多选时为列表，单值时为字符串，不传则沿用当前列表）
 */
async function onGroupChange(selected?: string | string[]) {
  const current = Array.isArray(selected) ? selected : (typeof selected === 'string' ? [selected] : groups.value);
  setGroups(current);
  // 已选组全部进选项（手输的新分组尤其要进，否则下次打开下拉又选不到它）
  rememberGroups(current);
  // 换组 = 换了一整套记录库
  searchHits.value = [];
  faceResults.value = [];
  observeResult.value = null;
  faces.value = [];
  // done 是「这张图做过一次操作」，换组清空的是结果而不是操作历史；
  // 不复位会让「未检测到人脸」的空态在换组后误报（图明明有脸）
  done.value = false;
  await loadObservations();
}

/** 观测并入库。 */
async function runObserve() {
  if (!lastFile.value) {
    message.warning("请先选择图片");
    return;
  }
  if (geoInvalid()) {
    message.warning("经纬度超出合法范围（纬度 -90~90、经度 -180~180），请清空或改正后再观测");
    return;
  }
  busy.value = true;
  done.value = true;
  try {
    const result = await apiService.observeReid(
      lastFile.value,
      cameraId.value || undefined,
      sourceId.value || undefined,
      undefined,
      lat.value,
      lng.value,
      group.value,
    );
    observeResult.value = result;
    // 原样保留后端给的框（含 score / matchType / faceName）：只把可空的 trackId 归一成 null，
    // 叠加层要按 matchType 分「人脸识别 / 重识别 / 未命中」三种框样式
    faces.value = (result.faces ?? []).map((f) => ({ ...f, trackId: f.trackId ?? null }));
    if (result.persistenceFailures) {
      message.warning(`观测完成，但有 ${result.persistenceFailures} 条记录未入库`);
    } else if (result.persistedCount != null) {
      message.success(`观测并入库完成：${result.persistedCount} 条`);
    } else {
      message.success(`观测完成：检出 ${result.faceCount} 张脸`);
    }
    // 右侧回到「观测记录」：本次入库的行必须在右栏可见。
    // 不复位页签时，此前检索过的 hit 档会继续显示上一张图的逐脸结果，
    // 与本帧刚写入的轨迹自相矛盾。
    activeTab.value = "all";
    await loadObservations();
  } catch (e) {
    message.error(`观测失败：${(e as Error)?.message ?? e}`);
  } finally {
    busy.value = false;
  }
}

/**
 * 以图搜人（按钮入口）。
 *
 * <p>单独包一层：{@code @click} 会把 MouseEvent 传给处理函数，
 * 而 runSearch 的参数是图片 —— 事件对象会被误当图片用。</p>
 */
async function runSearchFromButton() {
  if (!lastFile.value) {
    message.warning("请先选择图片");
    return;
  }
  busy.value = true;
  done.value = true;
  try {
    // 逐脸检索：一张脸一行结果，多脸就是多行（不合并、不取最大脸）。
    // 后端收逗号分隔的多分组，这边直接把选中的分组集合扔过去。
    const results = await apiService.searchReidFaces(lastFile.value, undefined, undefined, groups.value);
    faceResults.value = results;
    // 检索成功即离开「观测」语境：不清掉这枚角标，左侧会同时挂
    // 「观测完成 · 检出 N 张脸」与右侧的逐脸检索结果，两套数字必然对不上
    observeResult.value = null;
    // 左侧叠加层按每张脸的检测框与分流结论画框（不合规也要能看到是哪张脸）
    faces.value = results.map((f) => ({
      ...f.box,
      trackId: f.box?.trackId ?? null,
      confidence: f.confidence,
      matchType: f.decision,
      reason: f.reason ?? null,
    }));
    // 旧结果视图（命中条数/卡片）由逐脸结果铺平，避免两套口径并存
    searchHits.value = results.flatMap((f) => f.hits);
    activeTab.value = "hit";
    const invalid = results.filter((f) => f.decision === "INVALID").length;
    if (searchHits.value.length) {
      message.success(`检出 ${results.length} 张脸，命中 ${searchHits.value.length} 条记录${invalid ? `，${invalid} 张不合规` : ""}`);
    } else if (invalid) {
      message.warning(`检出 ${results.length} 张脸，其中 ${invalid} 张不合规：人脸质量低于 ReID 阈值`);
    } else {
      message.info("没有命中任何记录（可能还没有观测记录，或相似度未达阈值）");
    }
  } catch (e) {
    message.error(`检索失败：${(e as Error)?.message ?? e}`);
  } finally {
    busy.value = false;
  }
}

/** 加载选定分组的全部底库观测记录（多分组联合检索时合并） */
async function loadObservations() {
  const selected = joinGroups() === ''
    ? [DEFAULT_GROUP]
    : groups.value
  obsLoading.value = true;
  obsError.value = "";
  try {
    // 单组时直接拉，多选时逐组拉再按记录 ID 合并，避免跨组记录重复入池
    const lists = selected.length === 1
      ? [await apiService.listReidLibrary({ group: selected[0] })]
      : await Promise.all(selected.map((g) => apiService.listReidLibrary({ group: g })))
    const map = new Map<string, ReidLibraryItem>()
    for (const list of lists) {
      for (const item of list) {
        if (!map.has(item.id)) map.set(item.id, item)
      }
    }
    observations.value = [...map.values()]
    obsBootstrapped.value = true;
    // 记录里带回的分组名一并并进下拉：后端 groups 接口没列到的历史分组（或接口不可用）
    // 也不该在下拉里缺席
    rememberGroups(observations.value.map((item) => item.group));
  } catch (e) {
    // 失败要亮重试并保留上次真值：catch 后不清空 observations、不置 bootstrapped，
    // 否则「加载失败」会被渲染成「0 条记录」的假空态。
    obsError.value = (e as Error)?.message ?? String(e ?? "网络异常或服务暂不可用");
    if (!obsBootstrapped.value) obsBootstrapped.value = true;
    message.error(`加载记录失败：${obsError.value}`);
  } finally {
    obsLoading.value = false;
  }
}

/** 清空选定分组的全部观测记录（多选时一组一组清，绝不越界别的组） */
async function clearObservations() {
  const selected = joinGroups() === ''
    ? [DEFAULT_GROUP]
    : groups.value
  const label = selected.length === 1
    ? `所有记录`
    : `选定分组的 ${selected.length} 个记录库`
  // 二次确认单独 try：用户取消是正常路径，网络失败不能被当成「取消」静默吞掉
  try {
    await message.confirm(`确认要清空${label}吗？此动作不可恢复。`, '清空操作', '清空', '取消', 'warning')
  } catch {
    // 用户取消，不做任何事
    return
  }
  try {
    const results = await Promise.all(selected.map((g) => apiService.clearReidTracks(g)))
    const total = results.reduce((n, c) => n + (c ?? 0), 0)
    message.success(`已清空 ${label} 共 ${total} 条记录`)
    searchHits.value = [];
    faceResults.value = [];
    observeResult.value = null;
    faces.value = [];
    done.value = false;
    await loadObservations();
  } catch (e) {
    // 确认已点过「清空」：失败必须明确回报，否则用户会以为库已经清了
    message.error(`清空失败：${(e as Error)?.message ?? e}`);
  }
}

/** 跳到设置中心的「人脸重识别配置」。 */
function gotoSettings() {
  router.push({ name: "SystemSettings", params: { tab: "reid-config" } });
}

/** 初始化。 */
onMounted(async () => {
  // 先把分组选项拉回来：下拉要能列出账号下已有的分组，而不是只有 default
  await loadGroups();
  try {
    const stats = await apiService.getReidStats();
    available.value = stats.available;
    statusError.value = false;
    // 摘要形如 face-reid{detector=scrfd, feature=arc-face, ...}，取出模型名作只读展示
    const cfg = stats.config ?? "";
    const feature = /feature=([^,}\s]+)/.exec(cfg);
    featureModel.value = feature && feature[1] !== "null" ? feature[1] : "";
    const detector = /detector=([^,}\s]+)/.exec(cfg);
    detectorModel.value = detector && detector[1] !== "null" ? detector[1] : "";
  } catch {
    available.value = false;
    statusError.value = true;
  }
  // 摘要字符串里的模型名是按 `,` 切分的键值对，模型标识一旦含空格/逗号就会被截断。
  // 以设置接口的合并视图为准（同一个 settingReader 口径），失败时才退回摘要解析。
  try {
    const response = await apiService.fetchMergedGroupSettings("face");
    const items = Array.isArray(response?.data) ? response.data : (Array.isArray(response) ? response : []);
    const byField = new Map<string, string>();
    for (const item of items) {
      if (!item?.field) continue;
      byField.set(String(item.field), String(item.value ?? ""));
    }
    const detector = byField.get("detector_model") ?? "";
    const feature = byField.get("feature_model") ?? "";
    if (detector) detectorModel.value = detector;
    if (feature) featureModel.value = feature;
  } catch {
    // 设置接口不可用（权限/网络）时保留摘要解析的结果，不影响主流程
  }
  await loadObservations();
});

onUnmounted(() => {
  // 页面销毁时回收最后一张预览图的 blob URL
  if (previewUrl.value.startsWith("blob:")) {
    URL.revokeObjectURL(previewUrl.value);
  }
});
</script>

<style scoped>
/* ============================================================================
   与人脸识别页（FaceSearchPage）同一套骨架：
   - 左侧舞台 flex:1、右侧面板固定 400px、整体 24px 内边距
   - 身份色只用 koi 令牌（--brand-* / --status-* / --bg-* / --text-*），
     不再页面私设橙青 hex；明暗两套由 tokens.css 自动跟随
   - 卡片与容器不加投影，层次由 1px 边框 + 留白表达
   ============================================================================ */
.reid-root {
  --reid-brand: var(--brand-500);
  --reid-brand-2: var(--brand-400);
  --reid-accent: var(--brand-500);
  --reid-accent-2: var(--brand-600);
  --reid-warning: var(--status-warning);

  --reid-bg: var(--bg-container);
  --reid-card: var(--bg-container);
  --reid-text: var(--text-primary);
  --reid-muted: var(--text-secondary);
  --reid-border: var(--border-default);
  --reid-hover: var(--bg-hover);
  --reid-radius: var(--el-radius-lg, 12px);
  /* 小件（卡片/角标）与 FaceSearchPage 的 --fs-radius-sm 同档：
     那边两张半径令牌都取 lg，这里保持一致，避免卡片比人脸页更「方」 */
  --reid-radius-sm: var(--el-radius-lg, 12px);
  /* 悬浮层投影：与人脸页 .fs-found 同口径，从正文色派生，深色下自动变暗 */
  --reid-shadow: 0 10px 30px -10px color-mix(in srgb, var(--text-primary) 22%, transparent);

  position: relative;
  height: 100%;
  overflow: hidden;
  background: var(--reid-bg);
  color: var(--reid-text);
}

.reid-body {
  position: relative;
  display: flex;
  gap: 24px;
  height: 100%;
  padding: 24px;
  box-sizing: border-box;
}

/* ---------------- 分组条 ---------------- */
/*
 * 分组是「当前工作库」的选择器，不属于任何一次观测的参数，
 * 因此独立成条常驻在舞台顶部（不随 mode/previewUrl 显隐）。
 */
.reid-group {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--reid-border);
  border-radius: var(--reid-radius);
  background: var(--reid-card);
}

.reid-group-icon {
  color: var(--reid-accent);
}

.reid-group-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--reid-muted);
}

.reid-group-select {
  width: 200px;
  flex: 0 0 200px;
}

.reid-group-hint {
  font-size: 12px;
  color: var(--reid-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---------------- 左侧舞台 ---------------- */
.reid-stage {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.reid-stage-inner {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.reid-drop {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  box-sizing: border-box;
  cursor: pointer;
  text-align: center;
  outline: none;
  border: 2px dashed var(--reid-border);
  border-radius: var(--reid-radius);
  background: var(--reid-card);
  transition:
    border-color var(--el-transition-duration-fast, 0.2s) ease,
    background-color var(--el-transition-duration-fast, 0.2s) ease;
}

/* 空态拖放区是 div + @click：补键盘焦点环（与人脸页 .fs-drop 同一条） */
.reid-drop:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.reid-drop:hover {
  border-color: var(--reid-accent);
  background: var(--reid-hover);
}

/* 能力未就绪：视觉上不给出「可点」的暗示，hover 也不再高亮 */
.reid-drop.is-disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.reid-drop.is-disabled:hover {
  border-color: var(--reid-border);
  background: var(--reid-card);
}

.reid-drop-icon {
  color: var(--reid-accent);
}

.reid-drop-title {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 600;
}

.reid-drop-desc {
  margin: 0;
  font-size: 13px;
  color: var(--reid-muted);
}

.reid-drop-btn {
  margin-top: 10px;
}

.reid-canvas {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  border-radius: var(--reid-radius);
  overflow: hidden;
  background: var(--reid-card);
  border: 1px solid var(--reid-border);
}

.reid-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.reid-preview-broken {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--reid-muted);
  font-size: 13px;
  text-align: center;
  padding: 24px;
  box-sizing: border-box;
}

.reid-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.reid-box {
  fill: none;
  stroke: var(--reid-accent);
  stroke-width: 4;
  stroke-dasharray: 14 10;
  filter: drop-shadow(0 0 6px var(--reid-accent));
}

/* 新建轨迹的框用主橙实线：一眼区分「这是新出现的人」 */
.reid-box.is-new {
  stroke: var(--reid-brand);
  stroke-dasharray: none;
  filter: drop-shadow(0 0 6px var(--reid-brand));
}

/*
 * 分流着色：清晰脸走人脸识别（青绿实线），模糊脸走重识别（灰蓝虚线）。
 * 两者与「新建/既有」是两个正交维度，因此都用独立类名，后写的规则优先。
 */
.reid-box.is-face {
  stroke: var(--status-success);
  stroke-dasharray: none;
  filter: drop-shadow(0 0 6px var(--status-success));
}

.reid-box.is-reid {
  stroke: var(--text-tertiary);
  stroke-dasharray: 8 12;
  filter: drop-shadow(0 0 6px var(--text-tertiary));
}

/* 不合规（低于 ReID 阈值）：红色点线 —— 明确「这张脸不是一条结果，也没落库」 */
.reid-box.is-invalid {
  stroke: var(--status-error);
  stroke-dasharray: 4 10;
  filter: drop-shadow(0 0 6px var(--status-error));
}

.reid-mask {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: color-mix(in srgb, var(--reid-card) 72%, transparent);
  color: var(--reid-muted);
  font-size: 14px;
}

.reid-mask-text {
  font-size: 14px;
  color: var(--reid-muted);
}

.reid-found {
  position: absolute;
  top: 18px;
  right: 18px;
  padding: 12px 18px;
  border-radius: var(--reid-radius-sm);
  background: var(--reid-card);
  box-shadow: var(--reid-shadow);
  text-align: center;
}

.reid-found-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 700;
  color: var(--reid-brand);
}

.reid-found-sub {
  margin-top: 4px;
  font-size: 13px;
  color: var(--reid-accent);
}

/* 分流统计条：两个小圆点 + 数量，颜色与图上检测框一一对应 */
.reid-found-split {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
  font-weight: 600;
}

.reid-split-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.reid-split-item.is-face {
  color: var(--status-success);
}

.reid-split-item.is-reid {
  color: var(--text-tertiary);
}

.reid-split-item.is-invalid {
  color: var(--status-error);
}

.reid-split-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentcolor;
}

.reid-noface {
  position: absolute;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: var(--el-radius-full, 9999px);
  background: var(--reid-card);
  border: 1px solid var(--reid-border);
  color: var(--reid-muted);
  font-size: 13px;
  white-space: nowrap;
}

.reid-params {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.reid-param {
  flex: 1 1 160px;
  min-width: 140px;
}

.reid-param-num {
  flex: 0 0 150px;
  width: 150px;
}

.reid-actions {
  display: flex;
  gap: 14px;
  justify-content: center;
}

.reid-btn {
  height: 46px;
  padding: 0 30px;
  border-radius: var(--el-radius-full, 9999px);
  font-size: 15px;
  font-weight: 600;
  border: none;
  color: var(--el-color-white);
}

.reid-btn-ghost {
  background: var(--reid-card);
  color: var(--reid-brand);
  border: 2px solid var(--reid-brand);
}

.reid-btn-brand {
  background: linear-gradient(135deg, var(--reid-brand-2), var(--reid-brand));
}

.reid-btn-accent {
  background: linear-gradient(135deg, var(--reid-accent-2), var(--reid-accent));
}

.reid-btn:disabled {
  opacity: 0.5;
}

/* ---------------- 右侧面板 ---------------- */
.reid-panel {
  width: 400px;
  flex: 0 0 400px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 22px;
  box-sizing: border-box;
  border-radius: var(--reid-radius);
  background: var(--reid-card);
  border: 1px solid var(--reid-border);
  overflow-y: auto;
}

.reid-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.reid-panel-title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}

.reid-dots {
  display: flex;
  gap: 4px;
}

.reid-dots i {
  width: 5px;
  height: 5px;
  border-radius: var(--el-radius-full, 9999px);
  background: var(--reid-accent);
}

.reid-tabs {
  display: flex;
  gap: 6px;
  padding: 5px;
  border-radius: var(--el-radius-full, 9999px);
  background: var(--reid-hover);
}

.reid-tab {
  flex: 1 1 0;
  height: 34px;
  border: none;
  border-radius: var(--el-radius-full, 9999px);
  background: transparent;
  color: var(--reid-muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  outline: none;
  transition:
    background-color var(--el-transition-duration-fast, 0.2s) ease,
    color var(--el-transition-duration-fast, 0.2s) ease;
}

.reid-tab:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

/* 选中项从凹槽里「抬起」：两个页签与凹槽几乎同色，只靠文字色分不清 */
.reid-tab.is-active {
  background: var(--reid-card);
  color: var(--reid-brand);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--el-text-color-primary) 12%, transparent);
}

/* 导出按钮：贴 tabs 凹槽右缘，不参与页签等分撑宽 */
.reid-tab-export {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 500;
}

.reid-tab-export:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/*
 * 结果网格：人脸页用两列是因为它的卡片是「方图头像」的正方形；
 * 重识别的卡片装的是摄像头链路 + 观测次数 + 经纬度这类文本行，
 * 400px 面板切成两列会断成 180px 宽，链路直接折行。
 * 因此这里保持单列，只把卡片本身的圆角/内边距/悬停对齐人脸页。
 */
.reid-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.reid-card {
  padding: 10px;
  border-radius: var(--reid-radius-sm);
  border: 1px solid var(--reid-border);
  background: var(--reid-card);
  outline: none;
  /* 渲染级虚拟化：检索命中多时（topK 由后端定），视口外的卡片跳过布局与绘制 */
  content-visibility: auto;
  contain-intrinsic-size: auto 132px;
  transition:
    transform var(--el-transition-duration-fast, 0.2s) ease,
    box-shadow var(--el-transition-duration-fast, 0.2s) ease,
    border-color var(--el-transition-duration-fast, 0.2s) ease;
}

/* 卡片是纯展示（无点击语义）：悬停只给轻投影，不再假装可点 */
.reid-card:hover {
  box-shadow: var(--reid-shadow);
}

.reid-card-body {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.reid-card-thumb {
  flex: 0 0 56px;
  width: 56px;
  height: 68px;
  object-fit: cover;
  border-radius: var(--reid-radius-sm);
  border: 1px solid var(--reid-border);
  background: var(--reid-hover);
}

.reid-card-main {
  flex: 1 1 auto;
  min-width: 0;
}

/* 跨镜轨迹用主橙描边：扫一眼就能挑出「跨摄像头出现过的人」 */
.reid-card.is-cross {
  border-color: var(--reid-brand);
}

.reid-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.reid-card-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  font-weight: 600;
  color: var(--reid-muted);
}

/* 「第 N 张脸」：逐脸结果的归属标记，与记录 ID 区分开 */
.reid-card-face {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-hover);
  color: var(--reid-brand);
  font-size: 11px;
  font-weight: 700;
}

/* 不合规 / 未命中：整张卡片降权，并把原因写清楚 */
.reid-card.is-invalid {
  border-style: dashed;
  border-color: var(--reid-warning);
}

.reid-card-reason {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--reid-warning);
}

/* 分流类型标签：人脸识别（绿）/ 重识别（灰蓝） */
.reid-card-type {
  font-weight: 600;
}

/* 分组标签：纯描边，避免与「分流类型/跨镜」两个实心标签抢注意力 */
.reid-card-group {
  margin-left: auto;
  color: var(--reid-muted);
}

/* 认出的姓名：人脸识别命中时展示，回答「这个人是谁」。
   与人脸页 .fs-card-name 同一口径：主体名用主橙（身份色），不抢相似度/属性的位置 */
.reid-card-name {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 6px 0 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--reid-brand);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reid-card-cams {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--reid-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reid-card-meta {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--reid-muted);
}

.reid-card-count {
  color: var(--reid-text);
  font-size: 13px;
}

.reid-card-sep {
  margin: 0 6px;
}

.reid-card-score {
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--reid-brand);
}

.reid-card-geo {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--reid-muted);
}

.reid-blank {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 30px 12px;
  text-align: center;
}

.reid-blank-icon {
  color: var(--reid-border);
}

.reid-blank-title {
  margin: 4px 0 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--reid-text);
}

.reid-blank-desc {
  margin: 0;
  font-size: 12px;
  color: var(--reid-muted);
  line-height: 1.7;
}

/* 记录筛选条：关键词占满，跨镜分段靠右 */
.reid-filters {
  display: flex;
  gap: 8px;
  align-items: center;
}

.reid-filter-keyword {
  flex: 1 1 auto;
  min-width: 0;
}

.reid-filter-hit-hint {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--reid-muted);
}

/* 首载骨架：与真实卡片同盒形（独立类名，不冒充真卡） */
.reid-skeleton-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 92px;
}

.reid-skeleton {
  border-radius: 6px;
  background: var(--reid-hover);
}

.reid-skeleton.sk-line {
  height: 14px;
  width: 100%;
}

.reid-skeleton.sk-short {
  width: 55%;
}

/* 换图槽：操作条里的紧凑入口（本身就是上传槽，不再叠一层按钮） */
.reid-change-slot {
  flex: 0 0 auto;
}

.reid-panel-hint {
  margin: 0;
  font-size: 12px;
  color: var(--reid-muted);
  text-align: center;
}

.reid-clear {
  align-self: center;
  font-size: 12px;
}

.reid-model {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  color: var(--reid-muted);
  flex-wrap: wrap;
}

.reid-dot {
  opacity: 0.6;
}

/* 模型未配齐的门禁提示：与人脸页 .fs-gate 同一套语言（图标 + 标题 + 说明 +
   跳转入口），配色取告警语义色而非品牌色 —— 这里是「缺配置」，不是检测标记。 */
.reid-gate {
  margin-top: 12px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  text-align: left;
  border: 1px solid var(--status-warning);
  border-radius: var(--reid-radius);
  background: var(--bg-hover);
  color: var(--text-primary);
}

.reid-gate > .el-icon {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--status-warning);
}

.reid-gate-title {
  margin: 0 0 2px;
  font-size: 12px;
  font-weight: 600;
}

.reid-gate-desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--reid-muted);
}

/* 窄屏：面板收窄 + 分组条换行，分段控件不被挤没 */
@media (max-width: 1100px) {
  .reid-body {
    gap: 14px;
    padding: 14px;
  }

  .reid-panel {
    width: 340px;
    flex-basis: 340px;
  }

  .reid-group {
    flex-wrap: wrap;
  }

  .reid-group-hint {
    display: none;
  }
}
</style>
