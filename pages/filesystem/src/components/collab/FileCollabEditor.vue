<!--
  协同文档编辑器 —— office-engine 版（excel = xlsx，word = docx）。

  <p><b>为什么换成 office-engine</b>：旧实现 excel 用 Univer、word 用
  contenteditable 富文本，两套引擎各自维护「服务端不认识的私有表示」，而且
  Univer 首屏要拉公式 worker + 十余个分包，新建文档先白屏数秒。现在统一交给
  {@code @p10node/office-engine}：文档就是真实的 xlsx/docx 字节，解析与保存都在
  Web Worker 里完成，主线程不参与解压/序列化。</p>

  <p><b>快照格式</b>：见 {@code utils/collabOffice.ts}。新格式 {@code ooxml1:<base64>}
  直接装文件字节；历史快照（Univer JSON / 富文本 HTML）在打开时经
  {@code snapshotToBlob} 转成字节，用户首次保存后自动升级。</p>

  <p><b>保存策略</b>：不做实时保存。用户停手约 3s 才写一次（连续输入零请求），
  但连续输入最多 15s 一定强制写一次。调度与脏标记状态机由
  {@code composables/useCollabAutosave.ts} 统一提供（excel / word / text 共用一份），
  本组件只负责「把当前文档变成字节并写进服务端」。
  写入动作复用引擎自己的保存链路（工具栏 Save / Ctrl+S 同一条），因为它保存完
  会把引擎内部的 dirty 状态清零；直接调 {@code client.call("save")} 不会清零，
  第二次编辑就再也收不到 dirty 回调，自动保存会静默失效。</p>

  <p><b>协同同步</b>：版本号乐观锁 + SSE 推送 + 15s 轮询兜底。轮询只取版本号
  （几十字节），版本没变就结束；本地有未保存改动时静默跳过，不打断输入。</p>

  @author Buffy
  @since 2026/11/06（office-engine 迁移：2026/11/07）
-->

<template>
  <div class="fc-editor" data-testid="fc-collab-editor" :data-doc-type="collabType()">
    <div class="fc-editor-bar">
      <!-- 文件名由引擎工具栏与页面标题展示，这里不再重复，只留同步状态 -->
      <span class="fc-editor-status" :class="saveState" data-testid="fc-collab-status">{{ saveStatusText }}</span>
      <span class="fc-editor-ver">v{{ currentVersion }}</span>
      <!-- 实时协同状态：连接态 + 在线人数。引擎会把远程操作直接应用到文档，
           所以「是否同步」对用户来说是第一等信息，不能只在控制台里看。 -->
      <span
        v-if="hubState !== 'idle'"
        class="fc-editor-hub"
        :class="`hub-${hubState}`"
        :title="hubTitle"
        data-testid="fc-collab-hub"
        :data-hub-state="hubState"
        :data-hub-peers="hubPeers.length"
      >
        <i class="fc-editor-hub-dot" aria-hidden="true" />
        {{ hubText }}
      </span>
      <template v-if="!readonly">
        <ReButton
          size="small"
          :loading="saving"
          data-testid="fc-collab-save"
          @click="onSaveClick"
        >保存</ReButton>
        <ReButton size="small" text data-testid="fc-collab-refresh" @click="refreshSnapshot(false, undefined, true)">从服务器刷新</ReButton>
      </template>
      <span v-else class="fc-editor-readonly">只读</span>
    </div>
    <div class="fc-editor-body">
      <div ref="mountRef" class="fc-editor-mount" data-testid="fc-collab-mount" />
      <!-- 引擎加载态：解析 xlsx/docx 在 worker 里跑，大文件要几百毫秒到数秒，
           没有遮罩时容器是一片纯白，用户会以为白屏。 -->
      <div v-if="!ready" class="fc-editor-loading" role="status" aria-live="polite" data-testid="fc-collab-loading">
        <span class="fc-editor-spinner" aria-hidden="true" />
        <span class="fc-editor-loading-text">{{ loadingText }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import { mount, type MountedViewer } from "@p10node/office-engine/embed";
import type { CollabStatus } from "@p10node/office-engine/collab";
import {
  collabCurrentUserId,
  collabCurrentUserName,
  getFileCollab,
  getFileCollabHubState,
  getFileCollabVersion,
  registerFileCollabHubSnapshot,
  saveFileCollabSnapshotBinary,
  subscribeFileCollab,
  type CollabDocType,
  type FileCollabInfo,
} from "../../api/filestorageApi";
import { useCollabAutosave, type CollabSaveContext } from "../../composables/useCollabAutosave";
import { officeMimeOf } from "../../utils/collabOffice";
import { snapshotToOfficeBytes } from "../../utils/collabExport";
import { CollabHubTransport } from "../../utils/collabHubTransport";
import { localizeOfficeEngine, type OfficeEngineZhHandle } from "../../utils/officeEngineZh";
import ReButton from "@repo/ui/re-button";

const props = defineProps<{
  /** 协同文档号 */
  collabId: string;
  /** 展示文件名 */
  fileName: string;
  /** 文档类型：excel → xlsx，word → docx（text 不走本组件） */
  docType?: CollabDocType;
  /** 只读模式（分享 / 预览）：隐藏保存与刷新，不做轮询同步 */
  readonly?: boolean;
  /**
   * 打开方提前发起的 hub 快照序号请求（仅 office 文档）。
   *
   * <p>编辑器 chunk 往往还在下载，hub 请求可以提前并行；组件拿到时通常已就绪，
   * 避免 mount 前再等一个 RTT。为空时组件自己请求。</p>
   */
  initialHubSeq?: Promise<number> | null;
}>();

/** 初始快照（打开时的最新版本，父组件传入避免首帧空窗） */
const initialSnapshot = defineModel<string>("initialSnapshot", { default: "" });
/** 初始版本号 */
const initialVersion = defineModel<number>("initialVersion", { default: 0 });

/** 向父组件报告「引擎就绪、首帧已绘制」 */
const emit = defineEmits<{ (e: "ready"): void }>();

/** 引擎挂载点 */
const mountRef = ref<HTMLElement | null>(null);
/** mount() 返回的句柄（update / destroy） */
const viewer = shallowRef<MountedViewer | null>(null);
/** 引擎文档句柄（加载完成后由 onLoad 给出） */
const client = shallowRef<{ call: (m: string, ...a: unknown[]) => Promise<unknown> } | null>(null);

/** 引擎是否就绪（false = 显示加载遮罩） */
const ready = ref(false);
/** 加载态文案 */
const loadingText = ref("正在加载文档引擎…");

/** 当前已加载版本号（乐观锁基准） */
const currentVersion = ref(initialVersion.value);

/** 卸载标记 */
let disposed = false;
/** 正在卸载：补存不再等协同定序，也不再弹提示 */
let unmounting = false;
/** 引擎保存完成回调：点工具栏 Save 后由 onSave 把字节交回这里 */
let engineSaveResolve: ((file: Blob | null) => void) | null = null;

/**
 * 共享自动保存控制器（调度与脏标记都在这里，本组件只管「怎么变成字节」）。
 *
 * <p>参数里直接引用下面声明的 {@link save}：函数声明会提升，回调要等真正保存时
 * 才执行，所以不存在初始化顺序问题。</p>
 */
const {
  dirty,
  saving,
  state: saveState,
  statusText: saveStatusText,
  seq,
  markDirty,
  confirmSaved,
  saveNow,
  flushOnUnmount,
  reset,
  canPoll,
} = useCollabAutosave({
  save,
  isReadonly: () => props.readonly === true,
  savedText: () => `已同步 · v${currentVersion.value}`,
});

/** 引擎界面汉化句柄（工具栏 / 菜单文案由 office-engine 写死成英文） */
let zhHandle: OfficeEngineZhHandle | null = null;
/** 汉化重试定时器：引擎是异步挂载 shadow root 的，挂载完成前拿不到 */
let zhRetryTimer: number | null = null;

/**
 * 给引擎界面挂汉化（最多重试 10 次，约 2 秒）
 *
 * <p>office-engine 的工具栏与右键菜单文案写死在 bundle 里，没有 locale 开关，
 * 只能在渲染后按「整串精确匹配」翻译它的 shadow root。引擎挂载是异步的，
 * 首次可能还没有 shadow root，所以这里轮询重试。</p>
 *
 * @param attempt 第几次尝试（内部用）
 */
function applyEngineI18n(attempt = 0): void {
  if (disposed || zhHandle) return;
  const handle = localizeOfficeEngine(mountRef.value);
  if (handle) {
    zhHandle = handle;
    return;
  }
  if (attempt >= 10) return;
  zhRetryTimer = window.setTimeout(() => applyEngineI18n(attempt + 1), 200);
}

/** 释放汉化观察器 */
function disposeEngineI18n(): void {
  if (zhRetryTimer) {
    clearTimeout(zhRetryTimer);
    zhRetryTimer = null;
  }
  zhHandle?.dispose();
  zhHandle = null;
}

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | null = null;
/** 就绪兜底定时器（异常时也不能永久转圈） */
let readyFallbackTimer: ReturnType<typeof setTimeout> | null = null;
/** 保存失败时抑制引擎 onError 的通用提示（错误已由 pushBlob 明确提示过） */
let suppressEngineError = false;

/** 实时协同传输层（SSE 下行 + POST 上行；每次换文档都要新建实例） */
let transport: CollabHubTransport | null = null;
/** 观察引擎自带协同条（.de-collab-* / .de-peers）的 DOM 观察器 */
let hubObserver: MutationObserver | null = null;

/** 协同连接状态：idle = 未启用 */
const hubState = ref<CollabStatus | "idle">("idle");
/** 在线协作者（不含自己） */
const hubPeers = ref<{ name: string; color: string }[]>([]);
/** 协同状态说明（悬停提示，含失败原因） */
const hubTitle = ref("");

/**
 * 协同状态文案。
 *
 * <p>只读用户也挂协同层（要看在线成员和实时内容），所以文案不区分角色；
 * error 时把具体原因放进 title，页面标题区不放长句。</p>
 */
const hubText = ref("");

/** 同步状态文案与提示 */
function renderHubState(): void {
  const peers = hubPeers.value.length;
  switch (hubState.value) {
    case "connecting":
      hubText.value = "协同连接中…";
      break;
    case "syncing":
      hubText.value = "协同同步中…";
      break;
    case "live":
      hubText.value = peers > 0 ? `协同在线 · ${peers} 人` : "协同在线";
      break;
    case "offline":
      hubText.value = "协同离线 · 改动待同步";
      break;
    case "error":
      hubText.value = "协同异常";
      break;
    default:
      hubText.value = "";
      break;
  }
}

/** 协同类型（父组件未显式传时按文件名猜，兼容旧调用方） */
function collabType(): CollabDocType {
  if (props.docType) return props.docType;
  return /\.docx?$/i.test(props.fileName) ? "word" : "excel";
}

/**
 * 观察引擎自带的协同状态条与成员头像。
 *
 * <p>引擎已经在自己的工具栏里渲染 {@code .de-collab-status} 与 {@code .de-peers}，
 * 并且持有真正的 {@code CollabSession}。如果这里再调一次 {@code startCollab}，
 * 就会开出第二条会话、把同一批操作投递两遍。所以状态只从 DOM 读，不复制会话。</p>
 */
function observeHub(): void {
  const host = mountRef.value;
  if (!host || hubObserver) return;
  const scan = () => scanHubDom();
  hubObserver = new MutationObserver(scan);
  hubObserver.observe(host, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "title"],
  });
  scan();
}

/** 断开协同 DOM 观察器 */
function stopHubObserver(): void {
  hubObserver?.disconnect();
  hubObserver = null;
}

/** 把引擎协同条映射到页面状态（连接态 + 在线人数） */
function scanHubDom(): void {
  const host = mountRef.value;
  if (!host) return;
  const statusEl = host.querySelector<HTMLElement>(".de-collab-status");
  if (!statusEl) {
    return;
  }
  const matched = /de-collab-(connecting|syncing|live|offline|error)/.exec(statusEl.className);
  const next = (matched?.[1] as CollabStatus | undefined) ?? "live";
  const peers: { name: string; color: string }[] = [];
  host.querySelectorAll<HTMLElement>(".de-peers .de-peer").forEach((el) => {
    if (el.classList.contains("de-peer-more")) {
      // 「+N」不是人，是溢出标记：把 N 折算成占位人数
      const more = Number.parseInt((el.textContent ?? "").replace(/[^\d]/g, ""), 10);
      for (let i = 0; i < (Number.isFinite(more) ? more : 0); i += 1) {
        peers.push({ name: "", color: "" });
      }
      return;
    }
    peers.push({ name: el.title ?? "", color: el.style.background ?? "" });
  });
  const changed =
    hubState.value !== next ||
    hubPeers.value.length !== peers.length ||
    hubPeers.value.some((p, i) => p.name !== peers[i]?.name);
  if (!changed) return;
  hubState.value = next;
  hubPeers.value = peers;
  hubTitle.value = statusEl.title ?? "";
  renderHubState();
}

/**
 * 等待本地改动全部定序（保存快照前必须为 0，否则文件内容会超前于 seq）。
 *
 * @param timeoutMs 最长等待时间
 * @returns 是否已清空
 */
async function waitHubIdle(timeoutMs = 4000): Promise<boolean> {
  const t = transport;
  if (!t) return true;
  const deadline = Date.now() + timeoutMs;
  while (t.pending > 0) {
    if (disposed || Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
}

/** 保存请求串行链：引擎 save 回调与卸载补存可能同时到达，并发提交会互相踩版本 */
let pushChain: Promise<void> = Promise.resolve();

/**
 * 把引擎当前内容写进协同服务（版本乐观锁）。
 *
 * <p>所有保存请求排队执行：后到的等前一条落定再提交，避免两条请求拿着同一个
 * {@code currentVersion} 并发提交而互相拒绝。失败向上抛，由自动保存控制器转
 * conflict 并暂停重试。</p>
 *
 * @param file    引擎产出的文件字节
 * @param unmount 是否卸载补存（不等协同定序、不弹提示）
 */
async function pushBlob(file: Blob, unmount = false): Promise<void> {
  const next = pushChain.then(() => writeBlob(file, unmount));
  // 链本身不能因为一次失败就断掉：后续保存还得继续
  pushChain = next.catch(() => undefined);
  await next;
}

/**
 * 真正写一次协同快照。
 *
 * @param file    引擎产出的文件字节
 * @param unmount 是否卸载补存
 */
async function writeBlob(file: Blob, unmount: boolean): Promise<void> {
  // 快照点的 seq 必须与文件内容对齐：先等本地批次全部定序，再取 lastSeq。
  // 超时也继续保存，但只写文件、不登记 hub 快照，避免把「文档内容对应的 seq」
  // 指到一个文件里并不包含的位置。卸载时不能再等（引擎与连接马上销毁）。
  const t = transport;
  const settled = unmount ? t != null && t.pending === 0 : await waitHubIdle();
  const hubSeq = settled && t ? t.lastSeq : 0;
  const hubCtx = settled && t ? t.context() : [];
  try {
    // 直接上传文件字节：`ooxml1:` 前缀由服务端补齐，省掉 JS 侧一次 Base64
    // （大文档能少约 33% 的报文与一份等量字符串内存）
    const updated = await saveFileCollabSnapshotBinary(
      props.collabId,
      await file.arrayBuffer(),
      currentVersion.value,
      undefined,
      hubSeq,
    );
    currentVersion.value = updated.version;
    if (hubSeq > 0) {
      // ctx 单独 POST：条目数组塞进 URL 会撞网关长度上限
      try {
        await registerFileCollabHubSnapshot(props.collabId, hubSeq, hubCtx);
      } catch {
        // 上下文登记失败不影响文件本身：新加入者会从更早的 base 重放，
        // 属于「多算一次」而不是丢内容，下一次保存会自动纠正。
      }
    }
  } catch (e) {
    // 不吞错：控制器收到后转 conflict，避免「保存失败却显示已同步」
    reportSaveFailure(e);
    throw e;
  }
}

/**
 * 保存失败：提示一次，再把错误抛给自动保存控制器。
 *
 * <p>同时抑制引擎 onError 的通用提示（错误已在这里说明），卸载补存则静默放弃。</p>
 *
 * @param e 失败原因
 */
function reportSaveFailure(e: unknown): void {
  if (unmounting) return;
  suppressEngineError = true;
  // 工具栏 Save / Ctrl+S 不经过自动保存控制器：引擎已把自身 dirty 清零，
  // 这里必须把控制器状态也置为 conflict，否则状态条会错误地停在「已同步」。
  saveState.value = "conflict";
  ElMessage.warning(e instanceof Error ? e.message : "保存失败（可能与他人冲突）");
}

/**
 * 触发引擎自己的保存链路（与用户点工具栏 Save / Ctrl+S 完全同一条路径）。
 *
 * <p>为什么不直接 {@code client.call("save")}：那条路不会清掉引擎内部的 dirty
 * 状态，React 侧的 {@code onDirtyChange} 只在值变化时回调，于是第二次编辑就再也
 * 收不到通知 —— 自动保存看起来在跑，实际一次都没写。</p>
 *
 * @returns 是否成功点到保存按钮
 */
function triggerEngineSave(): boolean {
  const root = mountRef.value?.querySelector(".de-root");
  if (!root) return false;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button.de-mode"));
  const saveBtn = buttons.find((b) => {
    const title = (b.getAttribute("title") ?? "").toLowerCase();
    const text = (b.textContent ?? "").trim().toLowerCase();
    return title.startsWith("save") || text === "save" || text.startsWith("saving");
  });
  if (!saveBtn || saveBtn.disabled) return false;
  saveBtn.click();
  return true;
}

/**
 * 等待引擎回填文件字节的超时（毫秒）。
 *
 * <p>点工具栏 Save 后字节要等 worker 序列化完才回来，大文档可能要数秒；这段时间
 * 控制器处于 saving 态，不会并发发起第二次保存，所以给足预算，超时按「未写入」处理。</p>
 */
const ENGINE_SAVE_TIMEOUT_MS = 15000;

/**
 * 走引擎自己的保存链路取回文件字节。
 *
 * <p>为什么不直接 {@code client.call("save")}：见 {@link triggerEngineSave}。</p>
 *
 * @param timeoutMs 等待引擎回填的最长时间
 * @returns 引擎产出的文件；按钮不可用或引擎无响应时为 null
 */
function saveThroughEngine(timeoutMs = ENGINE_SAVE_TIMEOUT_MS): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => {
    let settled = false;
    const finish = (file: Blob | null): void => {
      if (settled) return;
      settled = true;
      engineSaveResolve = null;
      resolve(file);
    };
    // 先挂回填再点按钮：引擎同步回填时也不会丢
    engineSaveResolve = finish;
    if (!triggerEngineSave()) {
      finish(null);
      return;
    }
    window.setTimeout(() => finish(null), timeoutMs);
  });
}

/**
 * 共享自动保存控制器要求的一次保存（编辑器无关契约）。
 *
 * <p>卸载补存不再等协同定序（引擎与连接马上销毁）；非卸载时先等本地批次定序，
 * 未定序就返回 {@code false} 让控制器补排，绝不把「文件内容超前于 seq」写进服务端。</p>
 *
 * @param _ctx 保存上下文（序号 / 是否自动触发），本编辑器无需区分
 * @returns 未真正写入时返回 false
 */
async function save(_ctx: CollabSaveContext): Promise<void | boolean> {
  // 卸载补存：DOM 已在拆，点不到工具栏 Save，只能直接问 worker 要字节
  if (unmounting) {
    const c = client.value;
    if (!c) return false;
    return pushBlob((await c.call("save")) as Blob, true);
  }
  // 协同层还有未定序的本地改动时先等它们落地：写进文件的字节里包含的操作
  // 必须都已经有 seq，否则新加入者会把它们再应用一遍。
  if (!(await waitHubIdle())) return false;
  // 优先走引擎保存链路：它保存完会把 dirty 清零
  const produced = await saveThroughEngine();
  if (produced) {
    await pushBlob(produced);
    return;
  }
  // 兜底（工具栏不可用）：直接问 worker 要字节
  const c = client.value;
  if (!c) return false;
  const file = (await c.call("save")) as Blob;
  if (!file) return false;
  await pushBlob(file);
}

/** 用户点「保存」：走控制器（有只读/重复保存门禁，失败已由 {@link reportSaveFailure} 提示） */
function onSaveClick(): void {
  void saveNow(false).catch(() => undefined);
}

/**
 * 从服务器拉最新内容并重放。
 *
 * @param silent       静默模式（轮询/SSE 触发时不打扰用户）
 * @param knownVersion 已知的最新版本（SSE 推送里带了版本号，省掉一次版本探针）
 * @param force        用户主动点「从服务器刷新」：本地未保存改动按放弃处理
 */
async function refreshSnapshot(silent = false, knownVersion?: number, force = false): Promise<void> {
  try {
    const version = knownVersion ?? (await getFileCollabVersion(props.collabId)).version;
    if (version === currentVersion.value) {
      if (!silent && force) ElMessage.info("当前已是最新版本");
      return;
    }
    if (dirty.value && !force) {
      if (!silent) {
        ElMessage.warning("本地有未保存改动，为避免覆盖他人内容请先保存或放弃本地改动");
      }
      return;
    }
    const latest: FileCollabInfo = await getFileCollab(props.collabId);
    if (latest.version === currentVersion.value) return;
    const bytes = await snapshotToOfficeBytes(collabType(), latest.snapshot ?? "");
    const fileName = latest.fileName || props.fileName;
    const src = new File([bytes as unknown as BlobPart], fileName, {
      type: officeMimeOf(collabType()),
    });
    // 换 src 会重建引擎会话，旧 transport 也随之作废：引擎的 collabKey 里带了
    // transport 身份，复用同一个实例会把新旧两段日志接到一起。
    let base = 0;
    try {
      base = (await getFileCollabHubState(props.collabId)).snapshotSeq ?? 0;
    } catch {
      base = 0;
    }
    const previous = transport;
    const nextTransport = new CollabHubTransport(props.collabId);
    transport = nextTransport;
    previous?.close();
    // update 会整树重渲染 DocViewer，src 换了就等于换文档
    client.value = null;
    viewer.value?.update({
      src,
      name: fileName,
      collab: {
        transport: nextTransport,
        room: props.collabId,
        user: { id: collabCurrentUserId(), name: collabCurrentUserName() },
        base,
      },
    });
    currentVersion.value = latest.version;
    // 拉到新内容 = 本地基线整体换掉，脏标记与序号一起归零
    reset();
    if (!silent) ElMessage.success(`已刷新到他人保存的版本 v${latest.version}`);
  } catch (e) {
    if (!silent) ElMessage.error(e instanceof Error ? e.message : "刷新快照失败");
  }
}

/** SSE 变更订阅的取消函数（卸载时调用） */
let unsubscribe: (() => void) | null = null;

/** 启动 office-engine 并把初始快照作为文档打开 */
async function initEngine(): Promise<void> {
  const host = mountRef.value;
  if (!host) return;
  const type = collabType();
  try {
    loadingText.value = type === "word" ? "正在解析 Word 文档…" : "正在解析 Excel 工作簿…";
    // 协同基线：文档文件里已经包含到哪一批操作。必须在 mount() 之前定值——
    // 它参与引擎的 collabKey，首帧之后再改会导致会话重建。
    // 打开方若已提前发起 hub 请求则直接复用；否则这里自己发。
    // 先拿到 promise 再准备字节：base64 解码 / 旧格式转换期间把网络 RTT 盖掉。
    const hubPromise = (props.initialHubSeq ?? getFileCollabHubState(props.collabId)
      .then((state) => state.snapshotSeq ?? 0))
      .then((seq) => seq ?? 0)
      .catch(() => 0);
    const bytes = await snapshotToOfficeBytes(type, initialSnapshot.value ?? "");
    const base = await hubPromise;
    if (disposed) return;
    const fileName = props.fileName || (type === "word" ? "document.docx" : "workbook.xlsx");
    const src = new File([bytes as unknown as BlobPart], fileName, { type: officeMimeOf(type) });

    transport = new CollabHubTransport(props.collabId);
    const hubTransport = transport;
    viewer.value = mount(host, {
      src,
      name: fileName,
      // 编辑能力全部交给协同层控制：只读时连 Edit 开关都不给
      editable: !props.readonly,
      allowEdit: !props.readonly,
      allowSave: !props.readonly,
      allowDownload: false,
      fileMenu: false,
      allowOpen: false,
      theme: "light",
      // 实时协同：只读用户也挂（要看在线成员与最新内容），由引擎的门控决定能否编辑
      collab: {
        transport: hubTransport,
        room: props.collabId,
        user: { id: collabCurrentUserId(), name: collabCurrentUserName() },
        base,
      },
      onLoad: (c) => {
        client.value = c as unknown as typeof client.value;
        if (readyFallbackTimer) {
          clearTimeout(readyFallbackTimer);
          readyFallbackTimer = null;
        }
        ready.value = true;
        observeHub();
        emit("ready");
        // 引擎挂载完成，shadow root 就位，挂上界面汉化
        applyEngineI18n();
      },
      onError: (err) => {
        // 引擎自身会渲染错误面板；这里只撤遮罩，避免永远转圈
        ready.value = true;
        emit("ready");
        if (suppressEngineError) {
          suppressEngineError = false;
          return;
        }
        ElMessage.error(`文档打开失败：${err.message}`);
      },
      onDirtyChange: (dirty) => {
        if (props.readonly) return;
        if (dirty) {
          markDirty();
          return;
        }
        // 引擎保存完成只代表字节已产出；真正清脏要等网络写入成功（见 onSave）。
        // 这里提前 confirm 会在写入失败时把状态条错误地留在「已同步」。
      },
      onSave: async (file) => {
        // 由 saveThroughEngine 触发的保存：把字节交回调用方，由它统一走 pushBlob，
        // 避免同一次保存提交两遍。用户直接点引擎工具栏 Save 时没有等待者，
        // 说明是引擎主动保存（含 Ctrl+S），就地写入服务端。
        const resolve = engineSaveResolve;
        if (resolve) {
          engineSaveResolve = null;
          resolve(file);
          return;
        }
        // 工具栏保存：引擎产出字节时的编辑序号，写成功才确认覆盖到这里；
        // 写入期间的新编辑 seq 更大，confirmSaved 会保持脏并补排一次。
        const covered = seq.value;
        try {
          await pushBlob(file);
          confirmSaved(covered);
        } catch {
          // 状态已由 reportSaveFailure 置为 conflict；这里吞掉 rejection，
          // 避免引擎把同一次失败再报成未处理异常。
        }
      },
    });
  } catch (e) {
    ready.value = true;
    emit("ready");
    ElMessage.error(`文档引擎初始化失败：${(e as Error)?.message ?? e}`);
  }
}

onMounted(async () => {
  await initEngine();
  // 容器缺失 / 初始化异常时也要撤掉遮罩，不能把用户永远锁在加载态
  if (!ready.value) {
    readyFallbackTimer = setTimeout(() => {
      readyFallbackTimer = null;
      if (!ready.value) {
        ready.value = true;
        emit("ready");
      }
    }, 8000);
  }
  if (props.readonly) return;
  // 主通道：SSE 变更推送 —— 别人一保存就立刻知道，不用等轮询
  unsubscribe = subscribeFileCollab(props.collabId, (change) => {
    if (disposed || change.version <= currentVersion.value) return;
    // 版本回退没有对应的实时操作帧（服务端直接换了整份内容），
    // 即使协同在线也必须重拉，否则会继续显示回退前的旧内容。
    if (change.kind === "restore") {
      ElMessage.warning("文档已被回退到历史版本，正在重新加载…");
      void refreshSnapshot(false, change.version, true);
      return;
    }
    if (hubState.value === "live") {
      currentVersion.value = change.version;
      return;
    }
    void refreshSnapshot(true, change.version);
  });
  // 兜底通道（SSE 断连时保同步）：15s 一次，只问版本号
  pollTimer = setInterval(() => {
    if (disposed || !canPoll(document.visibilityState === "visible")) {
      return;
    }
    if (hubState.value === "live") return;
    void refreshSnapshot(true);
  }, 15000);
});

onBeforeUnmount(async () => {
  disposed = true;
  disposeEngineI18n();
  stopHubObserver();
  if (pollTimer) clearInterval(pollTimer);
  if (readyFallbackTimer) {
    clearTimeout(readyFallbackTimer);
    readyFallbackTimer = null;
  }
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  const v = viewer.value;
  // 卸载前把未落盘的改动补一次：flushOnUnmount 会停掉所有定时器后直接跑一次保存
  // （不等协同定序、失败静默），viewer/client/transport 必须等它写完再销毁。
  // 加超时兜底，别让路由切换卡在一个坏掉的文档上。
  unmounting = true;
  try {
    await Promise.race([
      flushOnUnmount(),
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]);
  } finally {
    viewer.value = null;
    client.value = null;
    v?.destroy();
    transport?.close();
    transport = null;
  }
});
</script>

<style scoped>
.fc-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 480px;
  overflow: hidden;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter, #e8ebf0));
  background: var(--el-bg-color, #fff);
}
.fc-editor-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-lighter, #e8ebf0));
  flex-wrap: wrap;
  flex: none;
}
.fc-editor-status {
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--brand-500, #409eff);
  color: #fff;
  white-space: nowrap;
}
.fc-editor-status.saving {
  background: var(--metric-cpu, #409eff);
}
.fc-editor-status.dirty {
  background: var(--status-warning, #e6a23c);
}
.fc-editor-status.conflict {
  background: var(--status-error, #f56c6c);
}
.fc-editor-hub {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter, #e8ebf0);
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
  white-space: nowrap;
}
.fc-editor-hub-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-info, #909399);
}
.fc-editor-hub.hub-live {
  border-color: var(--el-color-success-light-5, #b3e19d);
  color: var(--el-color-success, #67c23a);
}
.fc-editor-hub.hub-live .fc-editor-hub-dot {
  background: var(--el-color-success, #67c23a);
}
.fc-editor-hub.hub-connecting .fc-editor-hub-dot,
.fc-editor-hub.hub-syncing .fc-editor-hub-dot {
  background: var(--el-color-warning, #e6a23c);
  animation: fc-editor-pulse 1.2s ease-in-out infinite;
}
.fc-editor-hub.hub-offline {
  border-color: var(--el-color-warning-light-5, #f3d19e);
  color: var(--el-color-warning, #e6a23c);
}
.fc-editor-hub.hub-offline .fc-editor-hub-dot {
  background: var(--el-color-warning, #e6a23c);
}
.fc-editor-hub.hub-error {
  border-color: var(--el-color-danger-light-5, #fab6b6);
  color: var(--el-color-danger, #f56c6c);
}
.fc-editor-hub.hub-error .fc-editor-hub-dot {
  background: var(--el-color-danger, #f56c6c);
}
@keyframes fc-editor-pulse {
  50% { opacity: 0.35; }
}
.fc-editor-ver {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
  font-variant-numeric: tabular-nums;
}
.fc-editor-readonly {
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter, #e8ebf0);
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
}
.fc-editor-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}
.fc-editor-mount {
  position: absolute;
  inset: 0;
}
/* 引擎根节点自己带 height:100%，父级必须有确定高度才解析得出来 */
.fc-editor-mount :deep(.de-root) {
  height: 100%;
}
.fc-editor-loading {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: var(--el-bg-color, #fff);
  color: var(--text-secondary, var(--el-text-color-secondary, #909399));
  font-size: 13px;
}
.fc-editor-spinner {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 3px solid var(--el-border-color-lighter, #e8ebf0);
  border-top-color: var(--brand-500, #409eff);
  animation: fc-editor-spin 0.8s linear infinite;
}
@keyframes fc-editor-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .fc-editor-spinner { animation-duration: 2s; }
}
</style>
