<script setup lang="ts">
/**
 * 监听端口 / 连接分区 —— 「连接」页形态的 TCP/UDP 连接表。
 *
 * <p>设计意图：这张表回答的是「这台机器上此刻有哪些套接字」。与端口台账不同，
 * 连接表把监听行（LISTEN / UDP 的 UNCONN）和已建立的会话放在同一张表里，
 * 按协议 → 本地端口排序，本地/远程地址成对出现，扫一眼就能看出「谁在听、谁连谁」。
 * 地址过长一律省略并给出完整 title，窄屏横向滚动而不是隐藏列，保证表头与行始终对齐。</p>
 *
 * <p>字段来自后端归一后的端口/连接行（{@code NetProcessInfo} /
 * {@code NetworkConnectionInfo}）：protocol|proto|type、local|localAddr|localAddress、
 * localPort|port、remote|remoteAddr|remoteAddress、remotePort、state、pid、process。
 * 各采集通道命名不一致，这里统一做一次兼容读取，取不到就是「—」，不编造值。</p>
 *
 * <p>本组件不持有业务数据、不发请求：rows 与 error / loading 由父级传入，
 * 快捷筛选与排序都只作用于当前页，翻页与检索仍走外壳的 search / commit / page。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, ref, watch } from "vue";
import { message } from "@repo/core";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import { numOf, stateTone } from "../../utils/hostProfileUi";
import { fetchHighlightRules, type HighlightRule } from "../../api/hostProfile";
import { highlightStyleOf, highlightRulesVersion } from "../../utils/hostHighlight";
import { copyText, useRowContextMenu } from "./useRowContextMenu";
import ProfileSectionShell from "./ProfileSectionShell.vue";
import ProfileSortHead from "./ProfileSortHead.vue";
import ProfilePopout from "./ProfilePopout.vue";
import type { StripItem } from "./types";
import ReButtonGroup, { type ReButtonGroupOption } from "@repo/ui/re-button-group";
import ReButton from "@repo/ui/re-button";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
  paged?: boolean;
  page?: number;
  pageSize?: number;
  total?: number;
  truncated?: boolean;
  busyKey?: string;
  /** 目标主机 id：用于加载该主机的进程高亮规则（连接行按归属进程名着色） */
  hostId?: number;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
  paged: true,
  page: 1,
  pageSize: 10,
  total: 0,
  truncated: false,
  busyKey: "",
  hostId: undefined as number | undefined,
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "page", delta: number): void;
  (e: "refresh"): void;
  (e: "close", row: Record<string, any>): void;
}>();

/* ==================== 行右键菜单 ==================== */

const { menu: portMenu, open: openPortMenu, close: closePortMenu } = useRowContextMenu<PortView>();

/** 菜单项：与进程页同一套结构；「结束占用进程」沿用既有 close 事件（页面接确认框） */
const portMenuItems = computed<ReContextMenuItem[]>(() => {
  const row = portMenu.row;
  const pid = row?.pid ?? 0;
  const busyNow = !!row && props.busyKey === `netproc-${row.pid}-${row.localPort}`;
  return [
    {
      label: "结束占用进程",
      icon: "SwitchButton",
      danger: true,
      disabled: !row || pid <= 0 || busyNow,
      hint: pid > 0 ? `PID ${pid}` : "该连接没有归属进程",
      command: "close",
    },
    { separator: true },
    {
      label: "复制",
      icon: "CopyDocument",
      disabled: !row,
      children: [
        { label: "本地地址", command: "copy-local", disabled: !row?.localText },
        { label: "远程地址", command: "copy-remote", disabled: !row?.remoteText },
        { label: "PID", command: "copy-pid", disabled: pid <= 0 },
        { label: "进程名", command: "copy-process", disabled: !row?.process },
      ],
    },
    { label: "查看进程详情", icon: "Document", disabled: pid <= 0, hint: "按 PID 到「进程」页检索", title: "打开「进程」页签，在搜索框输入该 PID 即可定位到占用进程", command: "inspect" },
    { separator: true },
    { label: "刷新", icon: "Refresh", command: "refresh" },
  ];
});

/** 菜单命令分发 */
function onPortMenuSelect(command: string): void {
  const target = portMenu.row;
  closePortMenu();
  if (!target) return;
  switch (command) {
    case "close":
      emit("close", target.raw);
      return;
    case "copy-local":
      void copyAndToast(target.localText, "本地地址");
      return;
    case "copy-remote":
      void copyAndToast(target.remoteText, "远程地址");
      return;
    case "copy-pid":
      void copyAndToast(String(target.pid), "PID");
      return;
    case "copy-process":
      void copyAndToast(target.process, "进程名");
      return;
    case "inspect":
      // 没有跨页签跳转协议，复制 PID 让用户直接去「进程」页签检索
      void copyAndToast(String(target.pid), "PID（可粘贴到进程页搜索）");
      return;
    case "refresh":
      emit("refresh");
      return;
  }
}

async function copyAndToast(text: string, label: string): Promise<void> {
  const ok = await copyText(text);
  if (ok) message.success(`${label}已复制`);
  else message.warning(`${label}为空或复制失败`);
}

/**
 * 进程高亮规则（主机级 + 全局合并）。
 *
 * <p>连接行没有命令行与属主用户，只用归属进程名参与 `name` 字段匹配；
 * 规则里按 cmdline / user 匹配的条目对连接表自然不命中，不做降级猜测。</p>
 */
const highlightRules = ref<HighlightRule[]>([]);

async function loadHighlightRules(): Promise<void> {
  if (props.hostId == null) {
    highlightRules.value = [];
    return;
  }
  try {
    highlightRules.value = await fetchHighlightRules(props.hostId);
  } catch {
    highlightRules.value = [];
  }
}

watch(() => props.hostId, () => { void loadHighlightRules(); }, { immediate: true });
// 规则编辑器保存后自增版本号：不换主机也要重新拉一次，否则连接行着色要等刷新
watch(highlightRulesVersion, () => { void loadHighlightRules(); });

/**
 * 连接行的内联高亮样式：按归属进程名匹配规则。
 *
 * @param p 连接视图行
 * @returns 可直接绑到 `:style` 的对象
 */
function rowHighlightStyle(p: PortView): Record<string, string> {
  return highlightStyleOf(highlightRules.value, { name: p.process });
}

/** 连接视图行 */
interface PortView {
  raw: Record<string, any>;
  key: string;
  /** 协议（大写），来自 protocol / proto / type */
  proto: string;
  /** 协议族：tcp / udp / other，决定色点与快捷筛选 */
  protoFamily: "tcp" | "udp" | "other";
  /** 本地 IP（不带端口） */
  localAddr: string;
  localPort: number;
  /** 本地展示文本 `IP:端口`；两者都没有时为空串，由模板统一渲染「—」 */
  localText: string;
  /** 远程 IP（不带端口）；未建立连接时为空 */
  remoteAddr: string;
  remotePort: number;
  /** 远程展示文本 `IP:端口`；无远程地址时为空串，由模板统一渲染「—」 */
  remoteText: string;
  /** 状态原值（大写）：LISTEN / ESTABLISHED / UNCONN … */
  stateRaw: string;
  /** 状态中文标签（未知状态回落原值） */
  stateLabel: string;
  /** 状态胶囊色调类：t-ok / t-warn / t-bad / t-mute */
  stateToneClass: string;
  /** 占用进程号，未知为 0 */
  pid: number;
  /** 占用进程名，未知为空串 */
  process: string;
}

/** 通配地址：监听态的本端/对端在这些取值上都代表「任意地址」 */
const WILDCARD = new Set(["", "*", "0.0.0.0", "::", "[::]", "0:0:0:0:0:0:0:0"]);

/**
 * 把 `地址:端口` 展示串拆成地址与端口。
 *
 * <p>按最后一个冒号切分：`[::]:8080`、`10.0.0.1:443` 与纯地址都能正确还原；
 * 端口段不是数字时按「整串都是地址」处理，宁可显示完整串也不截断地址。</p>
 */
function splitAddr(text: string): { addr: string; port: number } {
  const s = String(text ?? "").trim();
  if (!s) return { addr: "", port: 0 };
  const i = s.lastIndexOf(":");
  if (i <= 0) return { addr: s, port: 0 };
  const port = numOf(s.slice(i + 1));
  return port > 0 ? { addr: s.slice(0, i), port } : { addr: s, port: 0 };
}

/** 本地地址：优先拆分字段，老数据只给 local / localAddress 展示串时按冒号还原 */
function localOf(raw: Record<string, any>): { addr: string; port: number } {
  const addr = String(raw.localAddr ?? "").trim();
  const port = numOf(raw.localPort) || numOf(raw.port);
  if (addr || port > 0) return { addr, port };
  const merged = String(raw.localAddress ?? raw.local ?? "").trim();
  return merged ? splitAddr(merged) : { addr: "", port: 0 };
}

/** 远程地址：未连接时后端给 0.0.0.0:0 / 空串，一律按「没有远程地址」处理 */
function remoteOf(raw: Record<string, any>): { addr: string; port: number } {
  const addr = String(raw.remoteAddr ?? "").trim();
  const port = numOf(raw.remotePort);
  if ((addr && !WILDCARD.has(addr)) || port > 0) return { addr, port };
  const merged = String(raw.remoteAddress ?? raw.remote ?? "").trim();
  if (!merged) return { addr: "", port: 0 };
  const parsed = splitAddr(merged);
  return parsed.port > 0 || !WILDCARD.has(parsed.addr) ? parsed : { addr: "", port: 0 };
}

/** 连接状态中文标签；未收录的状态原样返回，让排障时仍能看到真实取值 */
const STATE_LABELS: Record<string, string> = {
  LISTEN: "监听",
  LISTENING: "监听",
  ESTABLISHED: "已建立",
  UNCONN: "未连接",
  NONE: "无连接",
  BOUND: "已绑定",
  TIME_WAIT: "等待关闭",
  CLOSE_WAIT: "关闭等待",
  FIN_WAIT_1: "关闭中",
  FIN_WAIT_2: "关闭中",
  LAST_ACK: "最后确认",
  CLOSING: "正在关闭",
  SYN_SENT: "同步发送",
  SYN_RECV: "同步接收",
  SYN_RECEIVED: "同步接收",
  CLOSED: "已关闭",
  DELETE_TCB: "已回收",
};

function stateLabelOf(state: string): string {
  return state ? STATE_LABELS[state] ?? state : "—";
}

/** 状态色调：复用分区统一的 stateTone 口径，避免同一状态在各分区颜色不一致 */
function statePillClass(state: string): string {
  const tone = stateTone(state);
  if (tone === "ok") return "t-ok";
  if (tone === "bad") return "t-bad";
  if (tone === "warn") return "t-warn";
  return "t-mute";
}

const view = computed<PortView[]>(() =>
  props.rows.map((raw, index) => {
    const proto =
      String(raw.protocol ?? raw.proto ?? raw.type ?? "OTHER")
        .trim()
        .toUpperCase() || "OTHER";
    const protoFamily: PortView["protoFamily"] = proto.startsWith("TCP")
      ? "tcp"
      : proto.startsWith("UDP")
        ? "udp"
        : "other";
    const local = localOf(raw);
    const remote = remoteOf(raw);
    const localText = local.port > 0 ? `${local.addr || "*"}:${local.port}` : local.addr;
    const remoteText = remote.port > 0 ? `${remote.addr || "*"}:${remote.port}` : remote.addr;
    const stateRaw = String(raw.state ?? "").trim().toUpperCase();
    return {
      raw,
      key: `${proto}-${localText}-${remoteText}-${stateRaw}-${raw.pid}-${index}`,
      proto,
      protoFamily,
      localAddr: local.addr,
      localPort: local.port,
      localText,
      remoteAddr: remote.addr,
      remotePort: remote.port,
      remoteText,
      stateRaw,
      stateLabel: stateLabelOf(stateRaw),
      stateToneClass: statePillClass(stateRaw),
      pid: numOf(raw.pid),
      process: String(raw.process ?? raw.name ?? "").trim(),
    };
  }),
);

/** 协议的固定顺序：TCP 在前、UDP 在后，未知协议沉底 */
const PROTO_ORDER = ["TCP", "TCP4", "TCP6", "UDP", "UDP4", "UDP6"];

/** 协议名 → 排序权重 */
function protoRank(proto: string): number {
  const i = PROTO_ORDER.indexOf(proto);
  return i === -1 ? 99 : i;
}

/* ==================== 快捷筛选：状态 / 协议 ==================== */

/**
 * 当前快捷筛选值：all / established / listen / tcp / udp。
 *
 * <p>选项按当前页真实存在的值生成（没有 UDP 行就不出现「UDP」），
 * 数据变化后若当前值已不存在，自动回到「全部」，不会留下一张空表。</p>
 */
const quickFilter = ref<string>("all");

const quickOptions = computed<ReButtonGroupOption[]>(() => {
  const rows = view.value;
  const established = rows.filter((p) => p.stateRaw.includes("ESTABLISHED")).length;
  const listen = rows.filter((p) => p.stateRaw.includes("LISTEN") || p.stateRaw === "UNCONN").length;
  const tcp = rows.filter((p) => p.protoFamily === "tcp").length;
  const udp = rows.filter((p) => p.protoFamily === "udp").length;
  const options: ReButtonGroupOption[] = [
    { value: "all", label: "全部", count: rows.length },
  ];
  if (established) options.push({ value: "established", label: "已建立", count: established, tone: "ok" });
  if (listen) options.push({ value: "listen", label: "监听", count: listen });
  if (tcp) options.push({ value: "tcp", label: "TCP", count: tcp });
  if (udp) options.push({ value: "udp", label: "UDP", count: udp });
  return options;
});

watch(quickOptions, (options) => {
  if (!options.some((option) => option.value === quickFilter.value)) quickFilter.value = "all";
});

/** 按快捷筛选过滤当前页 */
const filtered = computed<PortView[]>(() => {
  switch (quickFilter.value) {
    case "established":
      return view.value.filter((p) => p.stateRaw.includes("ESTABLISHED"));
    case "listen":
      return view.value.filter((p) => p.stateRaw.includes("LISTEN") || p.stateRaw === "UNCONN");
    case "tcp":
      return view.value.filter((p) => p.protoFamily === "tcp");
    case "udp":
      return view.value.filter((p) => p.protoFamily === "udp");
    default:
      return view.value;
  }
});

/* ==================== 列排序 ==================== */

/** 可排序列：地址列按 IP 数值 + 端口比较，PID 按数值比较 */
type SortKey = "proto" | "local" | "remote" | "state" | "pid" | "process";

const sortKey = ref<SortKey | "">("");
const sortDir = ref<"asc" | "desc">("asc");

/** 点同一列切换升 / 降序，点另一列从升序重新开始 */
function toggleSort(key: SortKey): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === "asc" ? "desc" : "asc";
    return;
  }
  sortKey.value = key;
  sortDir.value = "asc";
}

/** IPv4 按四段数值比较，IPv6 / 主机名退化为字典序 */
function ipParts(addr: string): number[] | null {
  const s = addr.replace(/^\[|\]$/g, "");
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return null;
  return s.split(".").map(Number);
}

function cmpAddr(a: string, b: string): number {
  const pa = ipParts(a);
  const pb = ipParts(b);
  if (pa && pb) {
    for (let i = 0; i < 4; i++) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  }
  return a.localeCompare(b);
}

/** 空值判定：无论升序还是降序，没有值的行都沉底 */
function isBlank(key: SortKey, p: PortView): boolean {
  if (key === "remote") return !p.remoteText;
  if (key === "process") return !p.process;
  if (key === "pid") return p.pid <= 0;
  return false;
}

function compareBy(key: SortKey, a: PortView, b: PortView): number {
  switch (key) {
    case "proto":
      return protoRank(a.proto) - protoRank(b.proto) || a.proto.localeCompare(b.proto);
    case "local":
      return cmpAddr(a.localAddr, b.localAddr) || a.localPort - b.localPort;
    case "remote":
      return cmpAddr(a.remoteAddr, b.remoteAddr) || a.remotePort - b.remotePort;
    case "state":
      return a.stateRaw.localeCompare(b.stateRaw);
    case "pid":
      return a.pid - b.pid;
    case "process":
      return a.process.localeCompare(b.process);
    default:
      return 0;
  }
}

/** 主列表：未点列头时保持「协议 → 本地端口」升序，与旧版首屏顺序一致 */
const sortedView = computed<PortView[]>(() => {
  const items = [...filtered.value];
  const key = sortKey.value;
  if (!key) {
    items.sort((a, b) => protoRank(a.proto) - protoRank(b.proto) || a.localPort - b.localPort);
    return items;
  }
  const dir = sortDir.value === "asc" ? 1 : -1;
  items.sort((a, b) => {
    const ba = isBlank(key, a);
    const bb = isBlank(key, b);
    if (ba !== bb) return ba ? 1 : -1;
    return compareBy(key, a, b) * dir;
  });
  return items;
});

/* ==================== 聚合条 / 放大查看 ==================== */

/** 聚合条：连接总数、本页监听、本页已建立、本页 UDP */
const strip = computed<StripItem[]>(() => {
  const rows = view.value;
  const total = props.paged ? props.total : rows.length;
  const listen = rows.filter((p) => p.stateRaw.includes("LISTEN") || p.stateRaw === "UNCONN").length;
  const established = rows.filter((p) => p.stateRaw.includes("ESTABLISHED")).length;
  const udp = rows.filter((p) => p.protoFamily === "udp").length;
  return [
    { label: "连接总数", value: `${total} 个` },
    { label: "本页监听", value: `${listen} 个` },
    { label: "本页已建立", value: `${established} 个` },
    { label: "本页 UDP", value: `${udp} 个` },
  ];
});

/** 放大查看弹窗：与主列表共用同一份 rows、快捷筛选与排序状态 */
const popoutOpen = ref(false);

/* ==================== 状态呈现：失败 / 首载骨架 ==================== */

/**
 * 失败标题。
 *
 * <p>「读不到」不等于「程序坏了」：没有 root、目标机缺 ss 都是可照做的动作建议；
 * 后端按约定用「没有权限 / 缺少命令」开头，这里换标题，其余一律按查询失败呈现。
 * 与「合法空结果」（rows 为空且 error 为空）严格区分，不把通道不支持说成"没有连接"。</p>
 */
const errorTitle = computed(() => {
  const text = String(props.error ?? "").trim();
  if (text.startsWith("没有权限")) return "权限不足";
  if (text.startsWith("缺少命令")) return "缺少系统命令";
  return "查询失败";
});

/** 失败色调：权限 / 缺命令属于「可照做」的提示，其余按硬失败呈现 */
const errorTone = computed(() => {
  const text = String(props.error ?? "").trim();
  return text.startsWith("没有权限") || text.startsWith("缺少命令") ? "warn" : "error";
});

/** 失败说明：原因原样呈现，截断交给外层换行 */
const errorText = computed(() => String(props.error ?? "").trim());

/** 首载中（还没有任何可渲染行）——展示骨架而不是空态 */
const bootLoading = computed(() => props.loading && !view.value.length);

/**
 * 交给外壳的「是否有内容」。
 *
 * <p>骨架与失败块也要占用内容区，否则外壳会抢先渲染「该主机没有连接数据」，
 * 把「还在读」和「读失败了」都说成没有连接。真正的空态只在三者都不成立时由外壳给出。</p>
 */
const shellHasRows = computed(() => view.value.length > 0 || bootLoading.value || !!errorText.value);

/** 首载骨架行数 */
const SKELETON_ROWS = 6;
/** 骨架行每列的占位条宽度（与真实列宽比例对应，避免一屏等宽方块看着像错误） */
const SKELETON_WIDTHS = ["52%", "92%", "88%", "62%", "36%", "78%", "100%"];
</script>

<template>
  <ProfileSectionShell
    :strip="strip"
    :keyword="keyword"
    keyword-placeholder="地址 / 端口 / 状态 / 进程名"
    :loading="loading"
    :error="''"
    :has-rows="shellHasRows"
    empty-text="该主机没有连接数据"
    unit="个连接"
    :paged="paged"
    :page="page"
    :page-size="pageSize"
    :total="total"
    :truncated="truncated"
    @search="(kw: string) => emit('search', kw)"
    @commit="(kw: string) => emit('commit', kw)"
    @page="(d: number) => emit('page', d)"
    @refresh="emit('refresh')"
  >
    <template #before-content>
      <!-- 失败：显示原因就地重试；与「合法空结果」严格区分（error 为空才算没有连接） -->
      <div v-if="errorText" class="conn-error" :class="{ 'is-warn': errorTone === 'warn' }" role="alert">
        <span class="conn-error__main">
          <b class="conn-error__title"><ReIcon name="Warning" :size="16" />{{ errorTitle }}</b>
          <span class="conn-error__text">{{ errorText }}</span>
        </span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重试"
          aria-label="重试"
          :loading="loading"
          @click="emit('refresh')"
        />
      </div>
    </template>

    <template #tools>
      <ReButtonGroup
        v-model="quickFilter"
        :options="quickOptions"
        ariaLabel="连接快捷筛选"
        density="compact"
      />
      <ProfilePopout
        v-model="popoutOpen"
        title="连接 · 放大查看"
        width="1180px"
        tip="放大查看连接表"
        :disabled="!view.length"
      >
        <div class="conn-pop">
          <div class="conn-pop__bar">
            <ReButtonGroup
              v-model="quickFilter"
              :options="quickOptions"
              ariaLabel="放大视图连接筛选"
              density="compact"
            />
            <span class="conn-pop__note">共 {{ sortedView.length }} 条 · 与主列表同一份数据与筛选</span>
          </div>
          <div class="conn-scroll">
            <div class="conn-list">
              <div class="conn-row conn-head">
                <ProfileSortHead label="进程" :active="sortKey === 'process'" :dir="sortDir" @sort="toggleSort('process')" />
                <ProfileSortHead label="PID" :active="sortKey === 'pid'" :dir="sortDir" align="right" @sort="toggleSort('pid')" />
                <ProfileSortHead label="协议" :active="sortKey === 'proto'" :dir="sortDir" @sort="toggleSort('proto')" />
                <ProfileSortHead label="本地地址" :active="sortKey === 'local'" :dir="sortDir" @sort="toggleSort('local')" />
                <ProfileSortHead label="本地端口" :active="sortKey === 'local'" :dir="sortDir" align="right" @sort="toggleSort('local')" />
                <ProfileSortHead label="远程地址" :active="sortKey === 'remote'" :dir="sortDir" @sort="toggleSort('remote')" />
                <ProfileSortHead label="远程端口" :active="sortKey === 'remote'" :dir="sortDir" align="right" @sort="toggleSort('remote')" />
                <ProfileSortHead label="状态" :active="sortKey === 'state'" :dir="sortDir" @sort="toggleSort('state')" />
                <ProfileSortHead label="操作" :sortable="false" align="right" />
              </div>
              <div
                v-for="p in sortedView"
                :key="`pop-${p.key}`"
                class="conn-row"
                :style="rowHighlightStyle(p)"
              >
                <span
                  class="conn-proc pf-mono pf-ellipsis"
                  :class="{ 'is-empty': !p.process }"
                  :title="p.process || '进程未采集'"
                >{{ p.process || "—" }}</span>
                <span class="conn-pid pf-mono" :class="{ 'is-empty': p.pid <= 0 }">{{ p.pid > 0 ? p.pid : "—" }}</span>
                <span class="conn-proto">
                  <i
                    class="pf-dot"
                    :style="{ '--tone': p.protoFamily === 'tcp' ? 'var(--proto-ssh)' : p.protoFamily === 'udp' ? 'var(--proto-vnc)' : 'var(--text-tertiary)' }"
                    aria-hidden="true"
                  ></i>
                  <b>{{ p.proto }}</b>
                </span>
                <span
                  class="conn-addr pf-mono pf-ellipsis"
                  :class="{ 'is-empty': !p.localAddr }"
                  :title="p.localAddr || '本地地址未采集'"
                >{{ p.localAddr || "—" }}</span>
                <span class="conn-port pf-mono" :class="{ 'is-empty': p.localPort <= 0 }">{{ p.localPort > 0 ? p.localPort : "—" }}</span>
                <span
                  class="conn-addr pf-mono pf-ellipsis"
                  :class="{ 'is-empty': !p.remoteAddr }"
                  :title="p.remoteAddr || '无远程地址'"
                >{{ p.remoteAddr || "—" }}</span>
                <span class="conn-port pf-mono conn-port--dim" :class="{ 'is-empty': p.remotePort <= 0 }">{{ p.remotePort > 0 ? p.remotePort : "—" }}</span>
                <span class="conn-state">
                  <template v-if="p.stateRaw">
                    <span :class="['pf-pill', p.stateToneClass]">{{ p.stateLabel }}</span>
                    <small v-if="p.stateLabel !== p.stateRaw" class="conn-state__raw" :title="p.stateRaw">{{ p.stateRaw }}</small>
                  </template>
                  <span v-else class="pf-dim">—</span>
                </span>
                <span class="conn-act">
                  <ReButton
                    layout="square"
                    type="danger"
                    icon="SwitchButton"
                    tip="结束占用进程"
                    :title="p.pid > 0 ? '结束占用该端口的进程' : '该连接没有归属进程，无法结束'"
                    :disabled="p.pid <= 0 || busyKey === `netproc-${p.pid}-${p.localPort}`"
                    @click="emit('close', p.raw)"
                  />
                </span>
              </div>
            </div>
          </div>
          <div v-if="!sortedView.length" class="conn-none">本页没有匹配的连接，可调整快捷筛选</div>
        </div>
      </ProfilePopout>
    </template>

    <div class="conn-scroll">
      <div class="conn-list">
        <div class="conn-row conn-head">
          <ProfileSortHead label="进程" :active="sortKey === 'process'" :dir="sortDir" @sort="toggleSort('process')" />
          <ProfileSortHead label="PID" :active="sortKey === 'pid'" :dir="sortDir" align="right" @sort="toggleSort('pid')" />
          <ProfileSortHead label="协议" :active="sortKey === 'proto'" :dir="sortDir" @sort="toggleSort('proto')" />
          <ProfileSortHead label="本地地址" :active="sortKey === 'local'" :dir="sortDir" @sort="toggleSort('local')" />
          <ProfileSortHead label="本地端口" :active="sortKey === 'local'" :dir="sortDir" align="right" @sort="toggleSort('local')" />
          <ProfileSortHead label="远程地址" :active="sortKey === 'remote'" :dir="sortDir" @sort="toggleSort('remote')" />
          <ProfileSortHead label="远程端口" :active="sortKey === 'remote'" :dir="sortDir" align="right" @sort="toggleSort('remote')" />
          <ProfileSortHead label="状态" :active="sortKey === 'state'" :dir="sortDir" @sort="toggleSort('state')" />
          <ProfileSortHead label="操作" :sortable="false" align="right" />
        </div>
        <div v-if="bootLoading" class="conn-skeleton" role="status" aria-label="正在加载连接数据">
          <span class="conn-sr">正在加载连接数据</span>
          <div
            v-for="n in SKELETON_ROWS"
            :key="`sk-${n}`"
            class="conn-row conn-row--skeleton"
            aria-hidden="true"
          >
            <span
              v-for="(w, ci) in SKELETON_WIDTHS"
              :key="ci"
              class="conn-sk"
              :style="{ width: w }"
            ></span>
          </div>
        </div>
        <div
          v-for="p in sortedView"
          :key="p.key"
          class="conn-row"
          :style="rowHighlightStyle(p)"
          @contextmenu.prevent="openPortMenu($event, p)"
        >
          <span
            class="conn-proc pf-mono pf-ellipsis"
            :class="{ 'is-empty': !p.process }"
            :title="p.process || '进程未采集'"
          >{{ p.process || "—" }}</span>
          <span class="conn-pid pf-mono" :class="{ 'is-empty': p.pid <= 0 }">{{ p.pid > 0 ? p.pid : "—" }}</span>
          <span class="conn-proto">
            <i
              class="pf-dot"
              :style="{ '--tone': p.protoFamily === 'tcp' ? 'var(--proto-ssh)' : p.protoFamily === 'udp' ? 'var(--proto-vnc)' : 'var(--text-tertiary)' }"
              aria-hidden="true"
            ></i>
            <b>{{ p.proto }}</b>
          </span>
          <span
            class="conn-addr pf-mono pf-ellipsis"
            :class="{ 'is-empty': !p.localAddr }"
            :title="p.localAddr || '本地地址未采集'"
          >{{ p.localAddr || "—" }}</span>
          <span class="conn-port pf-mono" :class="{ 'is-empty': p.localPort <= 0 }">{{ p.localPort > 0 ? p.localPort : "—" }}</span>
          <span
            class="conn-addr pf-mono pf-ellipsis"
            :class="{ 'is-empty': !p.remoteAddr }"
            :title="p.remoteAddr || '无远程地址'"
          >{{ p.remoteAddr || "—" }}</span>
          <span class="conn-port pf-mono conn-port--dim" :class="{ 'is-empty': p.remotePort <= 0 }">{{ p.remotePort > 0 ? p.remotePort : "—" }}</span>
          <span class="conn-state">
            <template v-if="p.stateRaw">
              <span :class="['pf-pill', p.stateToneClass]">{{ p.stateLabel }}</span>
              <small v-if="p.stateLabel !== p.stateRaw" class="conn-state__raw" :title="p.stateRaw">{{ p.stateRaw }}</small>
            </template>
            <span v-else class="pf-dim">—</span>
          </span>
          <span class="conn-act">
            <ReButton
              layout="square"
              type="danger"
              icon="SwitchButton"
              tip="结束占用进程"
              :title="p.pid > 0 ? '结束占用该端口的进程' : '该连接没有归属进程，无法结束'"
              :disabled="p.pid <= 0 || busyKey === `netproc-${p.pid}-${p.localPort}`"
              @click="emit('close', p.raw)"
            />
          </span>
        </div>
      </div>
      <div v-if="!bootLoading && !errorText && !sortedView.length" class="conn-none">本页没有匹配的连接，可调整快捷筛选</div>
    </div>

    <!-- 行右键菜单 -->
    <ReContextMenu
      :items="portMenuItems"
      :visible="portMenu.visible"
      :x="portMenu.x"
      :y="portMenu.y"
      title="连接"
      @select="onPortMenuSelect"
      @close="closePortMenu"
    />
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

/* 窄屏横向滚动而不是隐藏列：列宽由 --conn-cols 统一驱动，表头与行永远共用同一套 */
.conn-scroll {
  overflow-x: auto;
}
.conn-list {
  --conn-cols: minmax(180px, 1.1fr) 72px 104px minmax(130px, 0.9fr) 88px minmax(130px, 0.9fr) 88px 96px 40px;
  display: flex;
  flex-direction: column;
  min-width: 780px;
}
.conn-row {
  display: grid;
  grid-template-columns: var(--conn-cols);
  column-gap: 0;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  border-radius: 0;
  font-size: var(--font-size-small);
  color: var(--text-primary);
  transition: background var(--duration-fast) var(--ease-out);
}
.conn-port {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.conn-port.is-empty { color: var(--text-tertiary); }
.conn-port--dim { color: var(--text-tertiary); }
.conn-row:not(.conn-head) {
  border-bottom: 1px solid var(--border-subtle);
}
.conn-row:not(.conn-head):hover {
  background: var(--brand-50);
}
.conn-head {
  min-height: 34px;
  font-size: 12px;
  color: var(--text-tertiary);
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-default);
}
.conn-proto {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}
.conn-proto b {
  font-size: var(--font-size-caption);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
}
.conn-addr {
  min-width: 0;
  font-size: var(--font-size-caption);
  color: var(--text-primary);
}
.conn-addr.is-empty {
  color: var(--text-tertiary);
}
.conn-state {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}
.conn-state__raw {
  font-family: var(--font-family-mono);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  white-space: nowrap;
}
.conn-pid {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  text-align: right;
}
.conn-pid.is-empty {
  color: var(--text-tertiary);
}
.conn-proc {
  min-width: 0;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.conn-proc.is-empty {
  color: var(--text-tertiary);
}
.conn-act {
  display: flex;
  justify-content: flex-end;
}
.conn-none {
  padding: var(--space-4) var(--space-3);
  font-size: var(--font-size-small);
  text-align: center;
  color: var(--text-tertiary);
}

/* 失败：原因 + 就地重试；权限 / 缺命令降为提示色，不当成程序崩溃 */
.conn-error {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  background: var(--status-error-bg);
  font-size: var(--font-size-small);
  line-height: 1.7;
  color: var(--status-error-text);
}
.conn-error.is-warn {
  border-color: var(--sev-p2-border);
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
}
.conn-error__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}
.conn-error__title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
}
.conn-error__text {
  overflow-wrap: anywhere;
}

/* 首载骨架：表头先出，数据行独立等待，不用空态冒充「没有连接」 */
.conn-row--skeleton {
  height: 30px;
}
.conn-sk {
  height: 10px;
  border-radius: var(--radius-sm);
  background: linear-gradient(
    90deg,
    var(--bg-fill) 25%,
    var(--border-subtle) 37%,
    var(--bg-fill) 63%
  );
  background-size: 400% 100%;
  animation: conn-shimmer 1.4s ease-in-out infinite;
}
@keyframes conn-shimmer {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: 0 0;
  }
}
.conn-sr {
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

/* 放大查看：同一份数据与筛选，仅放大列宽与行高 */
.conn-pop {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.conn-pop__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.conn-pop__note {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.conn-pop .conn-list {
  --conn-cols: minmax(180px, 1.1fr) 72px 104px minmax(130px, 0.9fr) 88px minmax(130px, 0.9fr) 88px 96px 40px;
  min-width: 1000px;
}
.conn-pop .conn-row {
  height: 30px;
  padding: 0 10px;
}
.conn-skeleton {
  display: flex;
  flex-direction: column;
}
@media (prefers-reduced-motion: reduce) {
  .conn-row {
    transition: none;
  }
  .conn-sk {
    animation: none;
  }
}
</style>
