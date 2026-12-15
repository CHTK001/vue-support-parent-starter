<script setup lang="ts">
/**
 * 产品级「系统配置」—— Settings Console（信息架构重设计）
 *
 *  IA：
 *   常驻模块导航栏（左）  +  顶部（全局搜索 / 就绪度）  +  主区（模块英雄区 + 分区 Bento）
 *
 *  与「配置管理」(/manage/setting) 的区别：
 *   - 本页面向业务，仅 default/smtp/sms/config/userAgreement/sso，过滤 startup-*；
 *   - 配置按语义分区（品牌/文案/登录方式…），而非一张扁平表；
 *   - 每个模块有英雄区 + 紧凑实时预览；支持全局搜索、就绪度概览；
 *   - 分区内拖拽 = 交换两条配置的 sort 值并批量更新。
 */
import { buildWatermarkTile, WATERMARK_IMAGE_READY_EVENT, message, refreshHttpCodecSetting } from "@repo/core";
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from "vue";
import {
  Cellphone,
  Connection,
  Document,
  Rank,
  EditPen,
  Brush,
  Lock,
  Files,
  DataLine,
  SwitchButton,
  Link,
  Tools,
  Search,
  CircleCheck,
  CircleClose,
} from "@element-plus/icons-vue";

import {
  pageForSetting,
  updateBatchSetting,
  checkEmailConnectivity,
  syncMessageTemplate,
} from "../api/systemApi";
import type { SysSetting } from "../api/types";
import { normType, typeLabel, validateSettingValue, isBooleanType, isBooleanTruthy, booleanText } from "../settingUtils";
import { settingLabel } from "../settingLabels";
import { codecDependencyError } from "../codecSettings";
import { listAccountsCached, type AccountKind, type SysAccountBrief } from "../api/accountApi";
import SettingValueEditor from "./components/SettingValueEditor.vue";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReInput from "@repo/ui/re-input";
import ReErrorState from "@repo/ui/re-error-state";

/* ================== 模块元信息 ================== */

interface ModuleMeta {
  name: string;
  desc: string;
  icon: unknown;
  envelope?: boolean;
}
const MODULE_ORDER = ["default", "smtp", "sms", "config", "userAgreement", "sso"];
const moduleMeta: Record<string, ModuleMeta> = {
  default: {
    name: "界面与登录",
    desc: "品牌名称、Logo、欢迎语、备案号及登录相关开关",
    icon: Brush,
  },
  smtp: {
    name: "邮件服务",
    desc: "SMTP 发信 / IMAP 收信，用于系统通知与验证码投递",
    icon: null,
    envelope: true,
  },
  sms: {
    name: "短信服务",
    desc: "短信通道，用于通知与短信验证码投递",
    icon: Cellphone,
  },
  config: {
    name: "连接配置",
    desc: "WebSocket / Socket 连接参数",
    icon: Connection,
  },
  userAgreement: {
    name: "用户协议",
    desc: "用户协议内容与相关条款",
    icon: Document,
  },
  sso: {
    name: "三方登录",
    desc: "GitHub / Gitee / 微信等三方登录渠道开关与自动注册选项",
    icon: Link,
  },
};

const settingIconMap: Record<string, unknown> = {
  COLOR: Brush,
  PASSWORD: Lock,
  JSON: Files,
  ARRAY: Files,
  NUMBER: DataLine,
  BOOLEAN: SwitchButton,
  STRING: EditPen,
  TEXTAREA: Document,
};
function settingIcon(row: SysSetting): unknown {
  return settingIconMap[normType(row.sysSettingValueType)] ?? Tools;
}

/* ================== 数据加载 ================== */

const allSettings = ref<SysSetting[]>([]);
const originalMap = new Map<number, string>();
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const lastLoadedAt = ref(0);

async function loadAll() {
  loading.value = true;
  try {
    const res = await pageForSetting({ page: 1, pageSize: 1000 });
    // 停用行（status=0，如随账号收口停用的历史 SMTP/短信凭据行）不参与展示
    allSettings.value = (unwrapPage(res).rows as SysSetting[]).filter(
      (s) => Number(s.sysSettingStatus) !== 0,
    );
    originalMap.clear();
    allSettings.value.forEach((s) => {
      if (s.sysSettingId != null) originalMap.set(s.sysSettingId, s.sysSettingValue ?? "");
    });
    loadError.value = "";
    lastLoadedAt.value = Date.now();
  } catch (e) {
    // 失败不得冒充空配置：无数据时走错误态，有旧数据时保留并提示可能过期。
    loadError.value = e instanceof Error && e.message ? e.message : "配置加载失败，请稍后重试";
    if (!bootstrapped.value) allSettings.value = [];
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}
function unwrapPage(res: any): { rows: Record<string, unknown>[] } {
  const maybe = res?.data as Record<string, unknown> | undefined;
  let pageObj = maybe;
  const inner = maybe?.data;
  if (
    inner &&
    typeof inner === "object" &&
    !Array.isArray(inner) &&
    Array.isArray((inner as Record<string, unknown>).data)
  ) {
    pageObj = inner as Record<string, unknown>;
  }
  const rows = (Array.isArray(pageObj?.data) ? pageObj.data : []) as Record<string, unknown>[];
  return { rows };
}

function moduleRows(group: string): SysSetting[] {
  return allSettings.value
    .filter((s) => (s.sysSettingGroup || "default") === group)
    .sort((a, b) => (a.sysSettingSort ?? 0) - (b.sysSettingSort ?? 0));
}
const modules = computed(() =>
  MODULE_ORDER.map((g) => ({ group: g, rows: moduleRows(g) })).filter((m) => m.rows.length),
);

/* ================== 模块就绪状态 ================== */

function raw(group: string, code: string): string {
  const r = allSettings.value.find(
    (x) => (x.sysSettingGroup || "default") === group && x.sysSettingCode === code,
  );
  return r?.sysSettingValue ?? "";
}
function moduleReady(group: string): boolean {
  switch (group) {
    case "smtp":
      return !!raw("smtp", "smtp.accountId");
    case "sms":
      return !!raw("sms", "sms.accountId");
    case "config":
      return !!raw("config", "socket.urls");
    case "userAgreement":
      return moduleRows("userAgreement").some((s) => (s.sysSettingValue?.length ?? 0) > 30);
    default:
      return true;
  }
}
const readyCount = computed(() => modules.value.filter((m) => moduleReady(m.group)).length);

/* ================== 当前模块 / 分区 ================== */

const activeGroup = ref<string>("default");

interface SectionDef {
  key: string;
  title: string;
  order: number;
}
/* token（code 或 name 的最后一段） → 分区 */
const SECTION_RULES: Record<string, Record<string, SectionDef>> = {
  default: {
    brandName: { key: "brand", title: "品牌形象", order: 1 },
    logoUrl: { key: "brand", title: "品牌形象", order: 1 },
    imageUrl: { key: "brand", title: "品牌形象", order: 1 },
    avatarUrl: { key: "brand", title: "品牌形象", order: 1 },
    welcome: { key: "copy", title: "文案内容", order: 2 },
    description: { key: "copy", title: "文案内容", order: 2 },
    featureTags: { key: "copy", title: "文案内容", order: 2 },
    captcha: { key: "methods", title: "登录与验证", order: 3 },
    SlidingBlockOpen: { key: "methods", title: "登录与验证", order: 3 },
    OpenSmsLogin: { key: "methods", title: "登录与验证", order: 3 },
    otp: { key: "methods", title: "登录与验证", order: 3 },
    beiAnHao: { key: "filing", title: "备案信息", order: 4 },
    enable: { key: "personal", title: "个性化", order: 5 },
  },
  smtp: {
    accountId: { key: "account", title: "发信账号", order: 1 },
  },
  sms: {
    accountId: { key: "account", title: "短信账号", order: 1 },
  },
  config: {
    enable: { key: "socket", title: "Socket 连接", order: 1 },
    urls: { key: "socket", title: "Socket 连接", order: 1 },
    context: { key: "socket", title: "Socket 连接", order: 1 },
    protocol: { key: "socket", title: "Socket 连接", order: 1 },
    CodecRequestOpen: { key: "transport-security", title: "传输安全", order: 2 },
    CodecResponseOpen: { key: "transport-security", title: "传输安全", order: 2 },
    CodecTraceOpen: { key: "transport-security", title: "传输安全", order: 2 },
    CodecSniffOpen: { key: "transport-security", title: "传输安全", order: 2 },
    CodecType: { key: "transport-security", title: "传输安全", order: 2 },
    ApiSignOpen: { key: "transport-security", title: "传输安全", order: 2 },
  },
  userAgreement: {
    title: { key: "version", title: "版本信息", order: 1 },
    label: { key: "version", title: "版本信息", order: 1 },
    headline: { key: "version", title: "版本信息", order: 1 },
    description: { key: "version", title: "版本信息", order: 1 },
    version: { key: "version", title: "版本信息", order: 1 },
    updatedAt: { key: "version", title: "版本信息", order: 1 },
    scope: { key: "clauses", title: "条款内容", order: 2 },
    account: { key: "clauses", title: "条款内容", order: 2 },
    data: { key: "clauses", title: "条款内容", order: 2 },
    feedback: { key: "clauses", title: "条款内容", order: 2 },
  },
  sso: {
    GithubAutoRegister: { key: "register", title: "注册选项", order: 2 },
  },
};
function tokenOf(row: SysSetting): string {
  return String(row.sysSettingCode || row.sysSettingName || "").split(".").pop() || "";
}
function sectionOf(row: SysSetting): SectionDef {
  const rules = SECTION_RULES[activeGroup.value];
  return (
    rules?.[tokenOf(row)] ??
    (activeGroup.value === "sso"
      ? { key: "channels", title: "三方渠道", order: 1 }
      : { key: "other", title: "其他", order: 99 })
  );
}

interface SectionView extends SectionDef {
  rows: SysSetting[];
}
const sections = computed<SectionView[]>(() => {
  const map = new Map<string, SectionView>();
  moduleRows(activeGroup.value).forEach((r) => {
    const def = sectionOf(r);
    if (!map.has(def.key)) map.set(def.key, { ...def, rows: [] });
    map.get(def.key)!.rows.push(r);
  });
  return [...map.values()].sort((a, b) => a.order - b.order);
});

/* ================== 英雄区取值（实时） ================== */

function v(code: string): string {
  const r = moduleRows(activeGroup.value).find((x) => x.sysSettingCode === code);
  return r ? r.sysSettingValue ?? "" : "";
}
function isOn(code: string): boolean {
  return v(code) === "true";
}
/**
 * 账号行（smtp.accountId / sms.accountId）对应的账号显示名。
 *
 * <p>配置值存的是账号管理的账号标识，这里把它翻译回「名称 · 用户名」，英雄区与
 * 就绪状态不再读历史 SMTP / 短信字段。账号列表不经网络实时拉取（配置页以
 * sys_setting 数据为准），取不到账号管理数据时直接显示标识本身。</p>
 */
const accountBriefs = ref<Record<string, SysAccountBrief[]>>({});
function accountKindOf(group: string): AccountKind | null {
  return group === "smtp" ? "EMAIL" : group === "sms" ? "SMS" : null;
}
function heroAccountLabel(group: string): string {
  const kind = accountKindOf(group);
  const id = raw(group, `${group}.accountId`);
  if (!kind || !id) return "";
  const brief = (accountBriefs.value[kind] ?? []).find((a) => a.accountId === id);
  if (!brief) return id;
  const parts: string[] = [];
  const name = brief.name || brief.code || brief.username || brief.accountId;
  parts.push(name);
  if (brief.username && brief.username !== name) parts.push(brief.username);
  return parts.join(" · ");
}
function heroAccountMeta(group: string): string {
  const kind = accountKindOf(group);
  const id = raw(group, `${group}.accountId`);
  if (!kind || !id) return "未配置";
  const brief = (accountBriefs.value[kind] ?? []).find((a) => a.accountId === id);
  if (!brief) return "账号标识";
  const bits: string[] = [];
  if (brief.vendor) bits.push(brief.vendor);
  if (brief.defaultAccount) bits.push("默认");
  return bits.length ? bits.join(" · ") : "来自账号管理";
}
function toLabel(x: unknown): string {
  if (x === null || x === undefined) return "";
  if (typeof x === "object") {
    const o = x as Record<string, unknown>;
    return String(o.name ?? o.label ?? o.title ?? o.value ?? o.text ?? "");
  }
  return String(x);
}
const featureTags = computed(() => {
  const r = v("login.featureTags");
  if (!r) return [];
  try {
    const p = JSON.parse(r);
    if (Array.isArray(p)) return p.map(toLabel).filter(Boolean);
  } catch {
    /* ignore */
  }
  return [];
});
const socketUrls = computed(() =>
  v("socket.urls")
    .split(/[|,\n]/g)
    .map((s) => s.trim())
    .filter(Boolean),
);
const agreementBody = computed(() => {
  const cand = moduleRows("userAgreement")
    .filter((r) => (r.sysSettingValue?.length ?? 0) > 30)
    .sort((a, b) => (b.sysSettingValue?.length ?? 0) - (a.sysSettingValue?.length ?? 0));
  return cand[0]?.sysSettingValue ?? "";
});

/* ================== 水印实时预览（config 分组） ================== */

/* 图片水印异步就绪：buildWatermarkTile 内部加载图片，onload 后派发事件刷新预览 */
const wmImageTick = ref(0);
const onWmImageReady = () => {
  wmImageTick.value++;
};
onMounted(() => window.addEventListener(WATERMARK_IMAGE_READY_EVENT, onWmImageReady));
onBeforeUnmount(() => window.removeEventListener(WATERMARK_IMAGE_READY_EVENT, onWmImageReady));

/**
 * 水印配置行取值：兼容 `WatermarkOpen` 与旧式 `config:WatermarkOpen` 两种 code。
 * 旧式行在后端只填 sysSettingName（sysSettingCode 为空，见 /v2/setting/default 实测），
 * 与 flattenSettingToConfig 的「编码为空回退名称」同口径：code 与 name 都参与匹配。
 * 行对象与编辑器同源（allSettings），编辑未保存时预览即时跟着变。
 */
function wmValue(token: string): string {
  const row = moduleRows("config").find((x) => {
    const keys = [String(x.sysSettingCode || ""), String(x.sysSettingName || "")];
    return keys.some((s) => s === token || s.endsWith(`:${token}`) || s.endsWith(`.${token}`));
  });
  return row?.sysSettingValue ?? "";
}
const watermarkPreview = computed(() => {
  if (activeGroup.value !== "config") return null;
  // 图片水印就绪事件（WATERMARK_IMAGE_READY_EVENT）会递增该计数，触发本 computed 重算
  if (wmImageTick.value < 0) return null;
  const text = wmValue("WatermarkText").trim();
  const alphaRaw = Number.parseFloat(wmValue("WatermarkAlpha"));
  const alpha = Number.isFinite(alphaRaw) ? alphaRaw : 0.25;
  const rotateRaw = Number.parseFloat(wmValue("WatermarkRotate"));
  const fontSizeRaw = Number.parseFloat(wmValue("WatermarkFontSize"));
  const gapXRaw = Number.parseFloat(wmValue("WatermarkGapX"));
  const gapYRaw = Number.parseFloat(wmValue("WatermarkGapY"));
  const imageWidthRaw = Number.parseFloat(wmValue("WatermarkImageWidth"));
  const base = {
    text: text || "ADMIN",
    color: wmValue("WatermarkColor") || "#409EFF",
    darkColor: wmValue("WatermarkDarkColor") || undefined,
    image: wmValue("WatermarkImage") || undefined,
    imageDark: wmValue("WatermarkImageDark") || undefined,
    imageWidth: Number.isFinite(imageWidthRaw) ? imageWidthRaw : 120,
    alpha,
    rotate: Number.isFinite(rotateRaw) ? rotateRaw : -20,
    fontSize: Number.isFinite(fontSizeRaw) ? fontSizeRaw : 20,
    fontFamily: wmValue("WatermarkFontFamily") || "宋体",
    gapX: Number.isFinite(gapXRaw) ? gapXRaw : 60,
    gapY: Number.isFinite(gapYRaw) ? gapYRaw : 50
  };
  // 亮色 / 暗色并列预览：同一套瓦片算法，暗色侧验证 darkColor / imageDark
  const tile = buildWatermarkTile({ ...base, dark: false });
  const tileDark = buildWatermarkTile({ ...base, dark: true });
  const hints: string[] = [];
  if (!text && !base.image) hints.push("未配置文案，按默认 ADMIN 预览");
  if (alpha === 0) hints.push("透明度为 0：正式开启后水印不可见");
  if (tile.clamped || tileDark.clamped) hints.push("部分数值超出安全范围，已按边界值钳制");
  if (tile.imagePending || tileDark.imagePending) hints.push("图片水印加载中…");
  if (base.image && !base.imageDark) hints.push("暗色主题沿用亮色图片");
  if (!base.image && !base.darkColor) hints.push("未配置暗色配色，暗色沿用亮色");
  return {
    ...tile,
    darkData: tileDark.data,
    darkW: tileDark.w,
    darkH: tileDark.h,
    enabled: wmValue("WatermarkOpen") === "true",
    hints
  };
});

/* ================== 全局搜索 ================== */

const keyword = ref("");
const SEARCH_LIMIT = 50;
const highlightedSettingId = ref<number | null>(null);

function sectionTitleOf(row: SysSetting): string {
  const group = row.sysSettingGroup || "default";
  const rules = SECTION_RULES[group];
  return rules?.[tokenOf(row)]?.title ?? moduleMeta[group]?.name ?? group;
}

interface SearchHit {
  row: SysSetting;
  fields: string[];
  sectionTitle: string;
}

const activeSearchIndex = ref(-1);

function buildSearchHit(r: SysSetting): SearchHit | null {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return null;
  if (r.sysSettingGroup && !MODULE_ORDER.includes(r.sysSettingGroup)) return null;
  const sectionTitle = sectionTitleOf(r);
  const boolText = isBooleanType(r.sysSettingValueType)
    ? `${booleanText(r.sysSettingValue)} ${isBooleanTruthy(r.sysSettingValue) ? "开启 打开 true 1" : "关闭 false 0"}`
    : "";
  const candidates: Array<[string, string]> = [
    ["中文标签", settingLabel(r)],
    ["名称", String(r.sysSettingName ?? "")],
    ["编码", String(r.sysSettingCode ?? "")],
    ["备注", String(r.sysSettingRemark ?? "")],
    ["模块", moduleMeta[r.sysSettingGroup || "default"]?.name ?? ""],
    ["分区", sectionTitle],
    ["类型", typeLabel(r.sysSettingValueType)],
    // 敏感值只索引“已设置”这一业务事实，不把原文写入搜索索引。
    ["状态", isSensitiveRow(r) ? (r.sysSettingValue ? "已设置" : "未设置") : boolText],
  ];
  const fields = candidates.filter(([, val]) => val && val.toLowerCase().includes(kw)).map(([name]) => name);
  return fields.length ? { row: r, fields, sectionTitle } : null;
}

function isSensitiveRow(r: SysSetting): boolean {
  return Number((r as unknown as Record<string, unknown>).sysSettingIsSensitive) === 1;
}

const searchAllHits = computed<SearchHit[]>(() => {
  const hits: SearchHit[] = [];
  for (const r of allSettings.value) {
    const hit = buildSearchHit(r);
    if (hit) hits.push(hit);
  }
  return hits;
});
const searchHits = computed<SearchHit[]>(() => searchAllHits.value.slice(0, SEARCH_LIMIT));
const searchResults = computed(() => searchHits.value.map((h) => h.row));
const searchTotal = computed(() => searchAllHits.value.length);
const searchTruncated = computed(() => searchTotal.value > SEARCH_LIMIT);

watch(keyword, () => {
  activeSearchIndex.value = searchHits.value.length ? 0 : -1;
});

function focusSearchHit(index: number): void {
  const hits = searchHits.value;
  if (!hits.length) return;
  activeSearchIndex.value = Math.max(0, Math.min(index, hits.length - 1));
  void nextTick(() => {
    document.querySelectorAll<HTMLButtonElement>(".search-row")[activeSearchIndex.value]?.focus();
  });
}

function onSearchKeydown(event: KeyboardEvent): void {
  if (!keyword.value) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    focusSearchHit(activeSearchIndex.value + 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    focusSearchHit(activeSearchIndex.value - 1);
  } else if (event.key === "Enter" && activeSearchIndex.value >= 0 && searchHits.value[activeSearchIndex.value]) {
    event.preventDefault();
    void jumpResult(searchHits.value[activeSearchIndex.value].row);
  } else if (event.key === "Escape") {
    keyword.value = "";
    document.querySelector<HTMLInputElement>(".console__search-input input")?.focus();
  }
}
async function jumpResult(r: SysSetting) {
  activeGroup.value = r.sysSettingGroup || "default";
  highlightedSettingId.value = r.sysSettingId ?? null;
  keyword.value = "";
  await nextTick();
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-setting-id="${r.sysSettingId}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.querySelector<HTMLElement>("input,button,[tabindex]")?.focus?.({ preventScroll: true });
  }, 60);
  window.setTimeout(() => {
    if (highlightedSettingId.value === r.sysSettingId) highlightedSettingId.value = null;
  }, 2400);
}

/* ================== 分区内拖拽（交换 sort） ================== */

const sectionEls = ref<HTMLElement[]>([]);
function setSectionEl(el: unknown, idx: number) {
  if (el instanceof HTMLElement) sectionEls.value[idx] = el;
}
let sortables: { destroy?: () => void }[] = [];

const sortAnnouncement = ref("");
let sortSaving = false;

async function swapSettingSort(a: SysSetting, b: SysSetting): Promise<boolean> {
  if (sortSaving || a.sysSettingId == null || b.sysSettingId == null) return false;
  const sa = a.sysSettingSort ?? 0;
  const sb = b.sysSettingSort ?? 0;
  a.sysSettingSort = sb;
  b.sysSettingSort = sa;
  sortSaving = true;
  try {
    await updateBatchSetting([{ ...a }, { ...b }] as SysSetting[]);
    [a, b].forEach((r) => {
      const t = allSettings.value.find((s) => s.sysSettingId === r.sysSettingId);
      if (t) t.sysSettingSort = r.sysSettingSort;
    });
    sortAnnouncement.value = `已将“${settingLabel(a)}”与“${settingLabel(b)}”交换顺序`;
    return true;
  } catch (e) {
    a.sysSettingSort = sa;
    b.sysSettingSort = sb;
    sortAnnouncement.value = `排序更新失败：“${settingLabel(a)}”已恢复原顺序`;
    message.error((e as Error)?.message ?? "排序更新失败");
    return false;
  } finally {
    sortSaving = false;
  }
}

async function moveSetting(row: SysSetting, sectionKey: string, delta: -1 | 1): Promise<void> {
  const sec = sections.value.find((s) => s.key === sectionKey);
  if (!sec) return;
  const ordered = [...sec.rows].sort((a, b) => (a.sysSettingSort ?? 0) - (b.sysSettingSort ?? 0));
  const index = ordered.findIndex((r) => r.sysSettingId === row.sysSettingId);
  const target = ordered[index + delta];
  if (index < 0 || !target) return;
  const ok = await swapSettingSort(row, target);
  if (ok) {
    sortAnnouncement.value = delta < 0
      ? `“${settingLabel(row)}”已上移`
      : `“${settingLabel(row)}”已下移`;
    await nextTick();
    document.querySelector<HTMLElement>(`[data-setting-id="${row.sysSettingId}"] .srow__drag`)?.focus();
  }
}

function onDragKeydown(event: KeyboardEvent, row: SysSetting, sectionKey: string): void {
  if (event.key === "ArrowUp") {
    event.preventDefault();
    void moveSetting(row, sectionKey, -1);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    void moveSetting(row, sectionKey, 1);
  }
}

async function initSortables() {
  destroySortables();
  await nextTick();
  const Sortable = (await import("sortablejs")).default;
  sectionEls.value.forEach((container) => {
    if (!container) return;
    sortables.push(
      Sortable.create(container, {
        handle: ".srow__drag",
        draggable: ".srow",
        animation: 160,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        forceFallback: true,
        fallbackTolerance: 3,
        fallbackOnBody: true,
        swapThreshold: 0.7,
        chosenClass: "srow--chosen",
        ghostClass: "srow--ghost",
        fallbackClass: "srow--fallback",
        onChoose: () => {
          document.body.style.userSelect = "none";
        },
        onUnchoose: () => {
          document.body.style.userSelect = "";
        },
        onEnd: async (evt: any) => {
          document.body.style.userSelect = "";
          const oi = evt.oldIndex,
            ni = evt.newIndex;
          if (typeof oi !== "number" || typeof ni !== "number" || oi === ni) {
            await nextTick();
            return;
          }
          const secKey = container.dataset.sec || "";
          const sec = sections.value.find((s) => s.key === secKey);
          if (!sec) return;
          const ordered = [...sec.rows].sort(
            (a, b) => (a.sysSettingSort ?? 0) - (b.sysSettingSort ?? 0),
          );
          const a = ordered[oi],
            b = ordered[ni];
          if (!a || !b) return;
          if (await swapSettingSort(a, b)) message.success("排序已更新");
        },
      }),
    );
  });
}
function destroySortables() {
  sortables.forEach((s) => s.destroy && s.destroy());
  sortables = [];
  sectionEls.value = [];
}
watch([activeGroup, sections], () => initSortables(), { flush: "post" });

/* ================== 就地保存 / 敏感值 / 邮件测试 ================== */

/* ================== 脏标记 / 批量保存 ================== */
const dirtyRows = computed(() =>
  allSettings.value.filter(
    (s) => s.sysSettingId != null && (s.sysSettingValue ?? "") !== (originalMap.get(s.sysSettingId) ?? ""),
  ),
);
const dirtyCount = computed(() => dirtyRows.value.length);
const dirtySummary = computed(() => {
  const names = dirtyRows.value.slice(0, 3).map((r) => settingLabel(r));
  const suffix = dirtyRows.value.length > 3 ? ` 等 ${dirtyRows.value.length} 项` : "";
  return names.length ? `将更新：${names.join("、")}${suffix}` : "";
});
const savingAll = ref(false);
/** 放弃全部未保存更改，还原为加载时原值 */
function discardAll() {
  dirtyRows.value.forEach((s) => {
    if (s.sysSettingId != null) s.sysSettingValue = originalMap.get(s.sysSettingId) ?? "";
  });
  rowErrors.value = {};
}
const rowErrors = ref<Record<number, string>>({});
function validateDirtyRows(): string {
  const errors: Record<number, string> = {};
  let first = "";
  for (const row of dirtyRows.value) {
    if (row.sysSettingId == null) continue;
    const err = validateSettingValue(row);
    if (err) {
      errors[row.sysSettingId] = err;
      if (!first) first = `${settingLabel(row)}：${err}`;
    }
  }
  rowErrors.value = errors;
  return first;
}

/** 批量保存全部脏行（updateBatch），成功后重拉以同步版本号 */
async function saveAll() {
  if (!dirtyRows.value.length || savingAll.value) return;
  const validationErr = validateDirtyRows();
  if (validationErr) {
    message.error(validationErr);
    return;
  }
  // 响应加密依赖请求加密（材料来自请求侧协商），单独打开响应开关后端不产出信封，
  // 必须在保存前显式拦截而不是静默落库假生效。判定基于保存后的全量值。
  const depErr = codecDependencyError(allSettings.value);
  if (depErr) {
    message.error(depErr);
    return;
  }
  savingAll.value = true;
  try {
    const savedCount = dirtyRows.value.length;
    const savedNames = dirtyRows.value.slice(0, 3).map((r) => settingLabel(r)).join("、");
    await updateBatchSetting(dirtyRows.value);
    await loadAll();
    const synced = await refreshHttpCodecSetting().catch(() => false);
    message.success(
      synced
        ? `已保存 ${savedCount} 项配置（${savedNames}），传输加密运行时已同步`
        : `已保存 ${savedCount} 项配置（${savedNames}），传输加密同步未完成，请稍后刷新`,
    );
  } catch (e) {
    message.error((e as Error)?.message ?? "批量保存失败");
  } finally {
    savingAll.value = false;
  }
}
function isSensitive(row: SysSetting): boolean {
  return Number((row as unknown as Record<string, unknown>).sysSettingIsSensitive) === 1;
}
const sensitiveVisible = ref(false);
const sensitiveRow = ref<SysSetting | null>(null);
const sensitiveValue = ref("");
type SensitiveAction = "keep" | "replace" | "clear";
const sensitiveAction = ref<SensitiveAction>("keep");
const sensitiveOptions = [
  { label: "保持不变", value: "keep" },
  { label: "替换新值", value: "replace" },
  { label: "明确清除", value: "clear" },
];
function openSensitive(row: SysSetting) {
  sensitiveRow.value = row;
  sensitiveValue.value = "";
  sensitiveAction.value = "keep";
  sensitiveVisible.value = true;
}
async function submitSensitive() {
  if (!sensitiveRow.value) return;
  if (sensitiveAction.value === "replace") {
    if (!sensitiveValue.value) {
      rowErrors.value[sensitiveRow.value.sysSettingId ?? -1] = "替换新值不能为空，请填写新值或选择保持不变";
      return;
    }
    sensitiveRow.value.sysSettingValue = sensitiveValue.value;
  } else if (sensitiveAction.value === "clear") {
    sensitiveRow.value.sysSettingValue = "";
  }
  // keep：不触碰原值，避免空输入误清空已设置密钥；仅写回当前行后由底部保存条统一批量保存。
  sensitiveVisible.value = false;
}

function configValueByName(name: string): string {
  const row = allSettings.value.find((r) => r.sysSettingName === name);
  return row?.sysSettingValue ?? "";
}
const transportHealth = computed(() => {
  const type = configValueByName("CodecType").trim().toLowerCase() || "aes";
  const requestOpen = isBooleanTruthy(configValueByName("CodecRequestOpen"));
  const responseOpen = isBooleanTruthy(configValueByName("CodecResponseOpen"));
  const issues: string[] = [];
  if (type !== "aes" && type !== "keylog") issues.push(`算法类型“${type}”不受支持，仅支持 aes / keylog`);
  if (type === "keylog" && !configValueByName("CodecServerPublicKey")) issues.push("keylog 缺少服务端公钥，请求加密不可用");
  if (type === "aes" && !configValueByName("CodecRequestKey")) issues.push("aes 缺少请求加密密钥");
  if (responseOpen && !requestOpen) issues.push("响应加密已开，但请求加密未开，响应不会产出信封");
  return { type, requestOpen, responseOpen, issues };
});
const transportStateText = computed(() => {
  const h = transportHealth.value;
  const material = h.type === "keylog"
    ? (configValueByName("CodecServerPublicKey") ? "公钥已就绪" : "公钥缺失")
    : (configValueByName("CodecRequestKey") ? "密钥已就绪" : "密钥缺失");
  return `${h.type} · 请求${h.requestOpen ? "开" : "关"} · 响应${h.responseOpen ? "开" : "关"} · ${material}`;
});

/* 长文本（TEXTAREA）：点击弹出大编辑框 */
const textVisible = ref(false);
const textRow = ref<SysSetting | null>(null);
const textValue = ref("");
function isTextarea(row: SysSetting): boolean {
  return normType(row.sysSettingValueType) === "TEXTAREA";
}
function openText(row: SysSetting) {
  textRow.value = row;
  textValue.value = row.sysSettingValue ?? "";
  textVisible.value = true;
}
async function submitText() {
  if (!textRow.value) return;
  // 仅写回当前行（变为脏），由底部保存条统一批量保存
  textRow.value.sysSettingValue = textValue.value;
  textVisible.value = false;
}
const emailTesting = ref(false);
async function testEmail() {
  emailTesting.value = true;
  try {
    await checkEmailConnectivity();
    message.success("邮件连接正常");
  } catch (e) {
    message.error((e as Error)?.message ?? "邮件连接失败");
  } finally {
    emailTesting.value = false;
  }
}

const syncLoading = ref(false);
async function handleSyncTemplate(channel: string) {
  syncLoading.value = true;
  try {
    const res = await syncMessageTemplate(channel);
    message.success("同步完成");
  } catch (e) {
    message.error((e as Error)?.message ?? "同步失败");
  } finally {
    syncLoading.value = false;
  }
}

onMounted(async () => {
  await loadAll();
  if (modules.value.length && !modules.value.some((m) => m.group === activeGroup.value)) {
    activeGroup.value = modules.value[0].group;
  }
  // 英雄区账号显示名：预取 EMAIL / SMS 账号，配置值里的标识翻译回可读名称
  const kinds = Array.from(new Set(MODULE_ORDER.map(accountKindOf).filter((k): k is AccountKind => !!k)));
  try {
    const loaded = await Promise.all(kinds.map(async (k) => [k, await listAccountsCached(k)] as const));
    loaded.forEach(([k, list]) => {
      accountBriefs.value[k] = list;
    });
  } catch {
    /* 账号管理不可达时英雄区回退显示标识 */
  }
});
onBeforeUnmount(destroySortables);
</script>

<template>
  <div class="system-page console" v-loading="loading">
    <!-- 顶部条 -->
    <header class="console__top">
      <div class="console__search">
        <ReInput v-model="keyword" class="console__search-input" :prefix-icon-component="Search" :auto-textarea="false" placeholder="搜索配置项，如品牌、端口、OTP…" @keydown="onSearchKeydown" />
      </div>
      <div class="console__ready" :class="{ 'is-all': readyCount === modules.length }">
        <span class="console__ready-dots">
          <i
            v-for="m in modules"
            :key="m.group"
            :class="{ 'is-on': moduleReady(m.group) }"
            :title="moduleMeta[m.group]?.name"
          />
        </span>
        <span class="console__ready-text">就绪 {{ readyCount }}/{{ modules.length }}</span>
      </div>
    </header>

    <div class="console__body">
      <!-- 常驻模块导航 -->
      <nav class="rail">
        <button
          v-for="m in modules"
          :key="m.group"
          class="rail__item"
          :class="{ 'is-active': m.group === activeGroup && !keyword }"
          @click="activeGroup = m.group; keyword = ''"
        >
          <span class="rail__icon">
            <svg
              v-if="moduleMeta[m.group]?.envelope"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
            <el-icon v-else :size="19">
              <component :is="moduleMeta[m.group]?.icon" />
            </el-icon>
          </span>
          <span class="rail__text">
            <span class="rail__name">{{ moduleMeta[m.group]?.name }}</span>
            <span class="rail__state" :class="moduleReady(m.group) ? 'is-ready' : 'is-empty'">
              {{ moduleReady(m.group) ? "已配置" : "未配置" }}
            </span>
            <span v-if="m.group === 'config'" class="rail__transport">{{ transportStateText }}</span>
          </span>
        </button>
      </nav>

      <!-- 主区 -->
      <main class="main">
        <div v-if="loadError && allSettings.length" class="console__stale" role="status">
          配置刷新失败，当前显示上次成功加载的数据（最后成功 {{ new Date(lastLoadedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }}）：{{ loadError }}
          <ReButton type="primary" plain icon="Refresh" :loading="loading" @click="loadAll">重新加载</ReButton>
        </div>
        <ReErrorState
          v-else-if="loadError && !allSettings.length"
          type="error"
          title="配置加载失败"
          :description="loadError"
          show-retry
          @retry="loadAll"
        />

        <!-- 搜索结果 -->
        <section v-else-if="keyword" class="search-view" @keydown="onSearchKeydown">
          <div class="search-view__head">
            “{{ keyword }}” 的搜索结果（共 {{ searchTotal }} 条）
            <span v-if="searchTruncated" class="search-view__truncated">仅显示前 {{ SEARCH_LIMIT }} 条，请缩小关键词范围</span>
          </div>
          <ReEmpty v-if="!searchResults.length" description="未找到匹配的配置项" />
          <button
            v-for="(hit, hitIndex) in searchHits"
            :key="hit.row.sysSettingId"
            type="button"
            class="search-row"
            :class="{ 'is-active': hitIndex === activeSearchIndex }"
            :aria-current="hitIndex === activeSearchIndex ? 'true' : undefined"
            :aria-label="`定位到配置：${settingLabel(hit.row)}`"
            @focus="activeSearchIndex = hitIndex"
            @click="jumpResult(hit.row)"
          >
            <el-icon class="search-row__icon"><component :is="settingIcon(hit.row)" /></el-icon>
            <div class="search-row__text">
              <div class="search-row__name">
                {{ settingLabel(hit.row) }}
                <code>{{ hit.row.sysSettingCode || hit.row.sysSettingName }}</code>
              </div>
              <div class="search-row__desc">
                {{ moduleMeta[hit.row.sysSettingGroup || 'default']?.name }} · {{ hit.sectionTitle }} · 命中：{{ hit.fields.join("、") }}
                <template v-if="hit.row.sysSettingRemark"> · {{ hit.row.sysSettingRemark }}</template>
              </div>
            </div>
            <el-icon class="search-row__go"><EditPen /></el-icon>
          </button>
        </section>

        <!-- 模块内容 -->
        <template v-else>
          <!-- 英雄区 -->
          <section class="hero">
            <div class="hero__info">
              <span class="hero__chip">
                <svg
                  v-if="moduleMeta[activeGroup]?.envelope"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                <el-icon v-else :size="26">
                  <component :is="moduleMeta[activeGroup]?.icon" />
                </el-icon>
              </span>
              <h1 class="hero__title">{{ moduleMeta[activeGroup]?.name }}</h1>
              <p class="hero__desc">{{ moduleMeta[activeGroup]?.desc }}</p>
              <span class="hero__state" :class="moduleReady(activeGroup) ? 'is-ready' : 'is-empty'">
                <span class="hero__dot" />
                {{ moduleReady(activeGroup) ? "已配置" : "尚未配置完成" }}
              </span>
              <span v-if="activeGroup === 'config'" class="hero__transport">
                传输加密：{{ transportStateText }}
                <span v-for="issue in transportHealth.issues" :key="issue" class="hero__transport-issue">{{ issue }}；</span>
              </span>
            </div>

            <div class="hero__preview">
              <!-- 登录迷你预览 -->
              <div v-if="activeGroup === 'default'" class="h-login">
                <div class="h-browser">
                  <span class="h-browser__dots"><i /><i /><i /></span>
                  <span class="h-browser__url">登录页</span>
                </div>
                <div class="h-login__screen">
                  <div class="h-login__initial">
                    {{ (v("login.brandName") || "系").slice(0, 1) }}
                  </div>
                  <div class="h-login__name">{{ v("login.brandName") || "后台管理系统" }}</div>
                  <div class="h-login__sub">{{ v("login.welcome") || "欢迎登录" }}</div>
                  <div v-if="featureTags.length" class="h-login__tags">
                    <i v-for="(t, i) in featureTags" :key="i">{{ t }}</i>
                  </div>
                  <div class="h-login__methods">
                    <i :class="{ on: isOn('login.captcha') }">图形</i>
                    <i :class="{ on: isOn('SlidingBlockOpen') }">滑动</i>
                    <i :class="{ on: isOn('OpenSmsLogin') }">短信</i>
                  </div>
                </div>
              </div>

              <!-- 邮件迷你预览 -->
              <div v-else-if="activeGroup === 'smtp'" class="h-mail">
                <div class="h-mail__card">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m3 7 9 6 9-6" />
                  </svg>
                  <div class="h-mail__lines">
                    <div><span>账号</span><b>{{ heroAccountLabel("smtp") || "未配置" }}</b></div>
                    <div><span>来源</span><b>{{ heroAccountMeta("smtp") }}</b></div>
                  </div>
                </div>
                <div class="h-mail__chips">
                  <i :class="{ on: !!heroAccountLabel('smtp') }">已收口到账号管理</i>
                </div>
                <div style="display: flex; gap: 8px; margin-top: 10px;">
                  <ReButton
                    type="primary"
                    plain
                    icon="Promotion"
                    :loading="emailTesting"
                    style="flex: 1"
                    @click="testEmail"
                  >发送测试邮件</ReButton>
                  <ReButton
                    type="primary"
                    plain
                    icon="Refresh"
                    :loading="syncLoading"
                    style="flex: 1"
                    @click="handleSyncTemplate('EMAIL')"
                  >同步模板</ReButton>
                </div>
              </div>

              <!-- 短信迷你手机 -->
              <div v-else-if="activeGroup === 'sms'" class="h-sms">
                <div class="h-phone">
                  <span class="h-phone__notch" />
                  <div class="h-phone__screen">
                    <div class="h-sms__bubble">
                      <b>【{{ heroAccountMeta("sms") || "短信账号" }}】</b>
                      您的验证码为 358162
                    </div>
                  </div>
                </div>
                <div class="h-sms__meta">
                  <i class="on">{{ heroAccountLabel("sms") || "未配置短信账号" }}</i>
                  <i>已收口到账号管理</i>
                </div>
                <ReButton
                  type="primary"
                  plain
                  icon="Refresh"
                  :loading="syncLoading"
                  style="width: 100%; margin-top: 10px"
                  @click="handleSyncTemplate('SMS')"
                >同步模板</ReButton>
              </div>

              <!-- 连接迷你预览 -->
              <div v-else-if="activeGroup === 'config'" class="h-conn">
                <div class="h-conn__ring" :class="{ on: isOn('socket.enable') }">
                  <el-icon :size="26"><Connection /></el-icon>
                </div>
                <div class="h-conn__status">
                  {{ isOn("socket.enable") ? "已启用" : "未启用" }}
                </div>
                <div class="h-conn__line">{{ v("socket.protocol") || "socketio" }} · {{ v("socket.context") || "/socket.io" }}</div>
                <div v-for="(u, i) in socketUrls.slice(0, 2)" :key="i" class="h-conn__url">{{ u }}</div>
              </div>

              <!-- 协议迷你预览 -->
              <div v-else class="h-doc">
                <el-icon :size="26"><Document /></el-icon>
                <div class="h-doc__title">用户协议</div>
                <div class="h-doc__body">{{ agreementBody.slice(0, 120) || "暂无正文" }}…</div>
              </div>

              <!-- 水印实时预览（config 分组）：与真实渲染同一套瓦片算法，改值即变；亮色/暗色并列 -->
              <div v-if="activeGroup === 'config' && watermarkPreview" class="h-wm">
                <div class="h-wm__screens">
                  <div
                    class="h-wm__screen"
                    :style="{
                      backgroundImage: `url(${watermarkPreview.data})`,
                      backgroundSize: `${watermarkPreview.w}px ${watermarkPreview.h}px`
                    }"
                  >
                    <span v-if="!watermarkPreview.enabled" class="h-wm__off">未启用</span>
                    <span class="h-wm__tag">亮色</span>
                  </div>
                  <div
                    class="h-wm__screen h-wm__screen--dark"
                    :style="{
                      backgroundImage: `url(${watermarkPreview.darkData})`,
                      backgroundSize: `${watermarkPreview.darkW}px ${watermarkPreview.darkH}px`
                    }"
                  >
                    <span v-if="!watermarkPreview.enabled" class="h-wm__off">未启用</span>
                    <span class="h-wm__tag">暗色</span>
                  </div>
                </div>
                <div class="h-wm__meta">
                  <i :class="{ on: watermarkPreview.enabled }">
                    {{ watermarkPreview.enabled ? "水印已启用" : "水印未启用" }}
                  </i>
                  <i v-for="hint in watermarkPreview.hints" :key="hint">{{ hint }}</i>
                </div>
              </div>
            </div>
          </section>

          <!-- 分区 Bento -->
          <div class="sort-live" aria-live="polite">{{ sortAnnouncement }}</div>
          <section class="bento">
            <div v-for="(s, i) in sections" :key="s.key" class="sec-card">
              <header class="sec-card__head">
                <span class="sec-card__title">{{ s.title }}</span>
                <span class="sec-card__count">{{ s.rows.length }}</span>
              </header>
              <div
                class="sec-card__rows"
                :data-sec="s.key"
                :ref="(el) => setSectionEl(el, i)"
              >
                <div
                  v-for="row in s.rows"
                  :key="row.sysSettingId"
                  class="srow"
                  :class="{ 'is-highlighted': highlightedSettingId === row.sysSettingId, 'has-error': !!rowErrors[row.sysSettingId ?? -1] }"
                  :data-setting-id="row.sysSettingId"
                >
                  <span
                    class="srow__drag"
                    title="拖动交换顺序；聚焦后可用 ↑ / ↓ 移动"
                    tabindex="0"
                    :aria-label="`拖动交换顺序：${settingLabel(row)}，可用方向键上下移动`"
                    @keydown="onDragKeydown($event, row, s.key)"
                  >
                    <el-icon :size="15"><Rank /></el-icon>
                  </span>
                  <span class="srow__icon">
                    <el-icon :size="16"><component :is="settingIcon(row)" /></el-icon>
                  </span>
                  <div class="srow__text">
                    <div class="srow__name">
                      {{ settingLabel(row) }}
                      <code>{{ row.sysSettingCode || row.sysSettingName }}</code>
                    </div>
                    <div class="srow__desc">{{ row.sysSettingRemark || typeLabel(row.sysSettingValueType) }}</div>
                    <div v-if="rowErrors[row.sysSettingId ?? -1]" class="srow__error" role="alert">{{ rowErrors[row.sysSettingId ?? -1] }}</div>
                  </div>
                  <div class="srow__value">
                    <div v-if="isSensitive(row)" class="srow__secret">
                      <code>{{ row.sysSettingValue ? "已设置" : "未设置" }}</code>
                      <ReButton layout="square" type="primary" icon="EditPen" tip="修改敏感配置" aria-label="修改敏感配置" @click="openSensitive(row)" />
                    </div>
                    <button v-else-if="isTextarea(row)" class="srow__longtext" @click="openText(row)">
                      <span>{{ row.sysSettingValue || "点击编辑…" }}</span>
                      <el-icon><EditPen /></el-icon>
                    </button>
                    <SettingValueEditor v-else :row="row" @dirty="rowErrors[row.sysSettingId ?? -1] = ''" />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </template>
      </main>
    </div>

    <!-- 底部统一保存条：仅有未保存更改时出现 -->
    <Transition name="foot">
      <footer v-if="dirtyCount > 0" class="console__foot">
        <span class="batch-bar__dot" />
        <span class="batch-bar__info">有 {{ dirtyCount }} 项未保存{{ dirtySummary ? `；${dirtySummary}` : "" }}</span>
        <div class="batch-bar__actions">
          <ReButton @click="discardAll">放弃更改</ReButton>
          <ReButton type="primary" :loading="savingAll" @click="saveAll">
            保存全部（{{ dirtyCount }}）
          </ReButton>
        </div>
      </footer>
    </Transition>

    <ReDialog
      v-model="sensitiveVisible"
      title="修改敏感配置"
      width="460"
      layout="modern"
      compact
      :footer-hidden="false" @ok="submitSensitive"
    >
      <div class="sensitive-editor">
        <div class="sensitive-editor__state">
          当前状态：{{ sensitiveRow?.sysSettingValue ? "已设置" : "未设置" }}
        </div>
        <el-radio-group v-model="sensitiveAction" class="sensitive-editor__actions">
          <el-radio-button v-for="o in sensitiveOptions" :key="o.value" :value="o.value" :label="o.value">{{ o.label }}</el-radio-button>
        </el-radio-group>
        <ReInput
          v-if="sensitiveAction === 'replace'"
          layout="modern"
          v-model="sensitiveValue"
          type="password"
          placeholder="请输入新值"
          show-password
        />
        <p v-else-if="sensitiveAction === 'clear'" class="sensitive-editor__hint">
          保存后该配置值将被清空；请确认确需解除或轮换该密钥。
        </p>
        <p v-else class="sensitive-editor__hint">
          保持不变不会改动已设置值；输入框留空不再等同于清除。
        </p>
      </div>
    </ReDialog>

    <ReDialog
      v-model="textVisible"
      :title="textRow ? settingLabel(textRow) : '编辑'"
      width="680"
      layout="modern"
      :footer-hidden="false" @ok="submitText"
    >
      <ReInput
        v-model="textValue"
        type="textarea"
        :rows="12"
        resize="vertical"
        :placeholder="'请输入' + (textRow ? settingLabel(textRow) : '内容')"
        class="console__text-area"
      />
    </ReDialog>

  </div>
</template>

<style scoped lang="scss">
/* ============ 底部统一保存条（仅有脏项时出现） ============ */
.console__foot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 14px;
  padding: 11px 16px;
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: 14px;
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-lighter);
}
.foot-enter-active,
.foot-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.foot-enter-from,
.foot-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
.batch-bar__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-color-warning);
  box-shadow: 0 0 0 3px var(--el-color-warning-light-9);
}
.batch-bar__info {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
.batch-bar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.console {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: 0;
}

/* ============ 顶部 ============ */
.console__top {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
  padding: 10px 10px;
  background: var(--el-bg-color);
  border-radius: 14px;
}
.console__search {
  position: relative;
  flex: 1;
  max-width: 460px;
  display: flex;
  align-items: center;
}
.console__search-input {
  width: 100%;
}
.console__ready {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}
.console__ready-dots {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.console__ready-dots i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-border-color);
  transition: background 0.2s, box-shadow 0.2s;
}
.console__ready-dots i.is-on {
  background: var(--el-color-success);
  box-shadow: 0 0 0 3px var(--el-color-success-light-9);
}
.console__ready-text {
  font-size: 12.5px;
  font-weight: 600;
}
.console__ready.is-all {
  color: var(--el-color-success);
}
.console__text-area :deep(textarea) {
  font-size: 13.5px;
  line-height: 1.8;
}

.console__body {
  display: flex;
  flex: 1;
  min-height: 0;
  gap: 16px;
}

/* ============ 模块导航 ============ */
.rail {
  flex: 0 0 208px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 15px;
  background: var(--el-bg-color);
}
.rail__item {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px;
  border: none;
  border-radius: 11px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background 0.2s;
}
.rail__item:hover {
  background: var(--el-fill-color-light);
}
.rail__item.is-active {
  background: var(--el-color-primary-light-9);
}
.rail__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 10px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
}
.rail__item.is-active .rail__icon {
  color: var(--el-color-primary);
  background: var(--el-color-white);
}
.rail__icon svg {
  width: 19px;
  height: 19px;
}
.rail__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.rail__name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.rail__state {
  font-size: 11px;
}
.rail__state.is-ready {
  color: var(--el-color-success);
}
.rail__state.is-empty {
  color: var(--el-text-color-placeholder);
}
.rail__transport {
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ============ 主区 ============ */
.main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding-right: 2px;
}

/* 英雄区 */
.hero {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 18px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 16px;
  background: linear-gradient(150deg, var(--el-color-primary-light-9), var(--el-bg-color) 65%);
}
.hero__info {
  flex: 1;
  min-width: 0;
}
.hero__chip {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 14px;
  color: var(--el-color-white);
  background: linear-gradient(140deg, var(--el-color-primary), var(--el-color-primary-light-3));
  box-shadow: 0 8px 16px var(--el-color-primary-light-7);
}
.hero__chip svg {
  width: 26px;
  height: 26px;
}
.hero__title {
  margin: 14px 0 6px;
  font-size: 21px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.hero__desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  max-width: 430px;
}
.hero__state {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 14px;
  font-size: 12px;
  padding: 4px 12px;
  border-radius: 999px;
}
.hero__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.hero__state.is-ready {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}
.hero__state.is-ready .hero__dot {
  background: var(--el-color-success);
}
.hero__state.is-empty {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}
.hero__state.is-empty .hero__dot {
  background: var(--el-text-color-placeholder);
}
.hero__transport {
  display: block;
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--el-text-color-secondary);
}
.hero__transport-issue {
  color: var(--el-color-warning);
}
.hero__preview {
  flex: 0 0 232px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

/* 登录迷你 */
.h-browser {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-bottom: none;
  border-radius: 10px 10px 0 0;
  background: var(--el-fill-color-light);
}
.h-browser__dots i {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 3px;
  border-radius: 50%;
  background: var(--el-border-color);
}
.h-browser__url {
  margin-left: auto;
  font-size: 10px;
  color: var(--el-text-color-secondary);
}
.h-login__screen {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 0 0 10px 10px;
  background: var(--el-bg-color);
}
.h-login__initial {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  font-size: 15px;
  font-weight: 700;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.h-login__name {
  margin-top: 2px;
  font-size: 13px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.h-login__sub {
  font-size: 10.5px;
  color: var(--el-text-color-secondary);
}
.h-login__tags {
  display: flex;
  gap: 4px;
  margin: 2px 0;
}
.h-login__tags i {
  font-style: normal;
  font-size: 9px;
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
}
.h-login__methods,
.h-mail__chips,
.h-sms__meta {
  display: flex;
  gap: 4px;
  margin-top: 2px;
}
.h-login__methods i,
.h-mail__chips i,
.h-sms__meta i {
  font-style: normal;
  font-size: 9.5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
}
.h-login__methods i.on,
.h-mail__chips i.on,
.h-sms__meta i.on {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-7);
  background: var(--el-color-primary-light-9);
}

/* 邮件迷你 */
.h-mail__card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 11px;
  background: var(--el-bg-color);
  color: var(--el-color-primary);
}
.h-mail__card svg {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
}
.h-mail__lines {
  flex: 1;
}
.h-mail__lines div {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--el-text-color-secondary);
  padding: 1px 0;
}
.h-mail__lines b {
  color: var(--el-text-color-primary);
  font-weight: 600;
}

/* 短信迷你手机 */
.h-phone {
  position: relative;
  width: 118px;
  height: 178px;
  margin: 0 auto;
  border: 3px solid var(--el-border-color);
  border-radius: 18px;
  background: var(--el-fill-color);
  overflow: hidden;
}
.h-phone__notch {
  position: absolute;
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  width: 34px;
  height: 6px;
  border-radius: 999px;
  background: var(--el-border-color);
  z-index: 2;
}
.h-phone__screen {
  padding: 15px 8px;
}
.h-sms__bubble {
  margin-top: 12px;
  padding: 8px;
  border-radius: 9px;
  background: var(--el-color-primary-light-9);
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}
.h-sms__bubble b {
  display: block;
  color: var(--el-color-primary);
}

/* 连接迷你 */
.h-conn {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.h-conn__ring {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 50px;
  height: 50px;
  border-radius: 50%;
  color: var(--el-text-color-placeholder);
  background: var(--el-fill-color);
}
.h-conn__ring.on {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}
.h-conn__status {
  margin-top: 7px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.h-conn__line {
  margin-top: 2px;
  font-size: 10px;
  color: var(--el-text-color-secondary);
}
.h-conn__url {
  margin-top: 5px;
  font-size: 9.5px;
  padding: 4px 7px;
  border-radius: 7px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  max-width: 100%;
}

/* 协议迷你 */
.h-doc {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  color: var(--el-color-primary);
}
.h-doc__title {
  margin: 6px 0;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.h-doc__body {
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

/* 水印迷你预览（亮色 / 暗色并列） */
.h-wm {
  margin-top: 10px;
}
.h-wm__screens {
  display: flex;
  gap: 8px;
}
.h-wm__screen {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 86px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background-color: var(--el-bg-color);
  background-repeat: repeat;
  overflow: hidden;
}
.h-wm__screen--dark {
  background-color: #1d1e1f;
}
.h-wm__tag {
  position: absolute;
  top: 5px;
  right: 7px;
  font-size: 9px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 999px;
  color: var(--el-text-color-secondary);
  background: color-mix(in srgb, var(--el-bg-color) 78%, transparent);
}
.h-wm__screen--dark .h-wm__tag {
  background: color-mix(in srgb, #1d1e1f 78%, transparent);
}
.h-wm__off {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  letter-spacing: 2px;
  color: var(--el-text-color-placeholder);
  background: color-mix(in srgb, var(--el-bg-color) 65%, transparent);
}
.h-wm__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.h-wm__meta i {
  font-style: normal;
  font-size: 9.5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
}
.h-wm__meta i.on {
  color: var(--el-color-success);
  border-color: var(--el-color-success-light-7);
  background: var(--el-color-success-light-9);
}

.sort-live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* ============ 分区 Bento ============ */
.bento {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
  gap: 15px;
  margin-top: 16px;
}
.sec-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 15px;
  background: var(--el-bg-color);
  overflow: hidden;
}
.sec-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.sec-card__title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.sec-card__count {
  font-size: 11px;
  padding: 2px 9px;
  border-radius: 999px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
}
.sec-card__rows {
  padding: 6px 10px;
}
.srow {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 7px;
  border-radius: 10px;
  transition: background 0.2s;
}
.srow:hover {
  background: var(--el-fill-color-light);
}
.srow.is-highlighted {
  background: var(--el-color-primary-light-9);
  box-shadow: inset 0 0 0 1px var(--el-color-primary-light-6);
}
.srow.has-error {
  box-shadow: inset 0 0 0 1px var(--el-color-danger-light-6);
}
.srow__error {
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--el-color-danger);
}
.sensitive-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sensitive-editor__state {
  font-size: 12.5px;
  color: var(--el-text-color-regular);
}
.sensitive-editor__actions {
  align-self: flex-start;
}
.sensitive-editor__hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--el-text-color-secondary);
}
.console__stale {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12.5px;
  line-height: 1.5;
}
.srow__drag {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 6px;
  color: var(--el-text-color-placeholder);
  cursor: grab;
}
.srow__drag:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.srow__drag:active {
  cursor: grabbing;
}
.srow__drag:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.srow__icon {
  display: flex;
  flex-shrink: 0;
  color: var(--el-color-primary);
}
.srow__text {
  flex: 1;
  min-width: 0;
}
.srow__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.srow__name code {
  margin-left: 6px;
  font-size: 10.5px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.srow__desc {
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}
.srow__value {
  flex-shrink: 0;
  min-width: 150px;
  max-width: 240px;
  display: flex;
  justify-content: flex-end;
}
.srow__secret {
  display: flex;
  align-items: center;
  gap: 7px;
}
.srow__secret code {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}
.srow__longtext {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 230px;
  max-width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--el-border-color);
  border-radius: 9px;
  background: var(--el-bg-color);
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.srow__longtext:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: 0 0 0 3px var(--el-color-primary-light-9);
}
.srow__longtext span {
  flex: 1;
  min-width: 0;
  text-align: left;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.srow__longtext .el-icon {
  flex-shrink: 0;
  color: var(--el-text-color-placeholder);
}
.srow--ghost {
  opacity: 0.4;
}
.srow--chosen,
.srow--chosen * {
  user-select: none !important;
}

/* ============ 搜索结果 ============ */
.search-view__head {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  margin-bottom: 12px;
}
.search-view__truncated {
  margin-left: 8px;
  color: var(--el-color-warning);
}
.search-row {
  width: 100%;
  font: inherit;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  background: var(--el-bg-color);
  margin-bottom: 9px;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.search-row:hover {
  border-color: var(--el-color-primary-light-6);
  box-shadow: var(--el-box-shadow-lighter);
}
.search-row__icon {
  color: var(--el-color-primary);
}
.search-row__text {
  flex: 1;
  min-width: 0;
}
.search-row__name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.search-row__name code {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.search-row__desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.search-row__go {
  color: var(--el-text-color-placeholder);
}

/* ============ 响应式 ============ */
@media (max-width: 880px) {
  .hero {
    flex-direction: column;
    align-items: stretch;
  }
  .hero__preview {
    flex: none;
    width: 100%;
    max-width: 300px;
    align-self: center;
  }
}
@media (max-width: 760px) {
  .console__body {
    flex-direction: column;
  }
  .rail {
    flex: none;
    flex-direction: row;
    overflow-x: auto;
  }
  .rail__text {
    display: none;
  }
  .bento {
    grid-template-columns: 1fr;
  }
}
@media (prefers-reduced-motion: reduce) {
  .srow,
  .rail__item,
  .search-row {
    transition-duration: 0.01ms !important;
  }
}
</style>
