<script setup lang="ts">
/**
 * 隧道 / 反向隧道工作台 —— 表格 + 新增弹框
 *
 * <p>正向隧道 = 把本地端口转发到远端（{@code ssh -L}）；反向隧道 = 把远端端口
 * 转发回本地（{@code ssh -R}），常用于「外网机器连不回内网」的救场。</p>
 *
 * <p>用户要求：两端都用<b>表格</b>展示，新增走顶部「新增」按钮 + 弹框表单，
 * 而不是把表单永久摊在页面上 —— 隧道是「建好就在后台跑」的东西，
 * 日常动作是看列表和启停，不是一直改参数。</p>
 *
 * <p>表格列：隧道名称 / 方向 / 协议 / 转发路径 / 中转主机 / 状态 / 速率 / 操作。
 * 除「操作」外全部可按列排序（点同列切升降序，点别列重来；空值沉底）。</p>
 *
 * <p>数据走后端真实接口（{@code /ms/server/host/{id}/tunnel}）：列表 / 建立 /
 * 启停 / 删除全量真连；建立与启停依赖受控主机的 SSH 登录身份。
 * 「生成 ssh 命令」在弹框里，按当前填的参数算出可粘到本地终端的命令。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { message } from "@repo/core";
import ReDialog from "@repo/ui/re-dialog";
import TunnelRoute from './TunnelRoute.vue';
import { createTunnel, delTunnel, generateSshCommand, listTunnels, updateTunnelState } from "../../api";

const props = defineProps<{
  /** 当前上下文主机 id（隧道接口路径参数；0 表示无上下文 → 空态） */
  hostId: number;
  /** 当前上下文主机名（展示用） */
  hostName: string;
  /** 渲染方向：forward 只显示正向、reverse 只显示反向、both 双向（兼容旧用法） */
  mode?: "forward" | "reverse" | "both";
}>();

const mode = computed<"forward" | "reverse" | "both">(() => props.mode ?? "both");
/** 面板自身的建立方向（both 时按正向建，弹框里可改） */
const panelDir = computed<"forward" | "reverse">(() => (mode.value === "reverse" ? "reverse" : "forward"));
/** 标题 */
const title = computed(() =>
  mode.value === "reverse" ? "反向隧道" : mode.value === "forward" ? "隧道（正向）" : "隧道 · 反向隧道");

/** 无有效主机上下文（不应调接口） */
const noHost = computed(() => !props.hostId);

/* ==================== 真实接口 ==================== */

interface Tunnel {
  id: number;
  name: string;
  dir: "forward" | "reverse";
  proto: string;
  status: "running" | "stopped" | "fail";
  /** 正向: 本地端口→目标:端口；反向: 远端端口→本地:端口 */
  from: string;
  to: string;
  via: string;
  rate?: string;
}

/** 隧道列表 */
const tunnels = ref<Tunnel[]>([]);
const loading = ref(false);
const busyKey = ref("");
const error = ref(''), keyword = ref(''), stateFilter = ref('all');
const picked = ref<number|null>(null);
let loadSequence = 0, operationSequence = 0;

/** 加载中（无主机上下文不调接口） */
async function refresh(): Promise<void> {
  const sequence = ++loadSequence, hostId = props.hostId;
  error.value = '';
  if (noHost.value) {
    tunnels.value = [];
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const rows = await listTunnels(hostId);
    if(sequence === loadSequence && hostId === props.hostId) tunnels.value = rows as Tunnel[];
  } catch (e: any) {
    if(sequence === loadSequence) error.value = "读取隧道失败: " + (e?.message ?? e);
  } finally {
    if(sequence === loadSequence) loading.value = false;
  }
}

/** 当前方向过滤后的隧道 */
const shown = computed(() =>
  mode.value === "both"
    ? tunnels.value
    : tunnels.value.filter((t) => t.dir === mode.value));

/** 当前方向隧道数（页头计数） */
const count = computed(() => shown.value.length);
const activeCount = computed(() => shown.value.filter((t) => t.status === "running").length);
const failedCount = computed(() => shown.value.filter(t => t.status === 'fail').length);
const filters = computed(() => [{key:'all',label:'全部',count:count.value},{key:'running',label:'运行中',count:activeCount.value},{key:'stopped',label:'已停止',count:shown.value.filter(t=>t.status==='stopped').length},{key:'fail',label:'连接失败',count:failedCount.value}]);
const filtered = computed(() => shown.value.filter(t => (stateFilter.value === 'all' || t.status === stateFilter.value) && [t.name,t.from,t.to,t.via,t.proto].some(value=>String(value??'').toLowerCase().includes(keyword.value.trim().toLowerCase()))));
const selected = computed(() => filtered.value.find(t=>t.id===picked.value) ?? filtered.value[0] ?? null);
watch(filtered,rows=>{if(!rows.some(t=>t.id===picked.value))picked.value=rows[0]?.id??null;},{immediate:true});

function dirLabel(d: Tunnel["dir"]): string {
  return d === "forward" ? "正向" : "反向";
}
const dirTone = (d: Tunnel["dir"]) => (d === "forward" ? "lb-info" : "lb-brand");
const statusTone = (s: Tunnel["status"]) => (s === "running" ? "lb-ok" : s === "fail" ? "lb-bad" : "lb-mute");
const statusLabel = (s: Tunnel["status"]) => (s === "running" ? "运行中" : s === "fail" ? "连接失败" : s === 'stopped' ? "已停止" : '状态未识别');

/* ==================== 排序 ==================== */

type SortKey = "name" | "dir" | "proto" | "path" | "via" | "status" | "rate";

/** 排序列（默认「名称」升序） */
const sortKey = ref<SortKey>("name");
const sortAsc = ref(true);

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "隧道名称" },
  { key: "dir", label: "方向" },
  { key: "proto", label: "协议" },
  { key: "path", label: "转发路径" },
  { key: "via", label: "中转主机" },
  { key: "status", label: "状态" },
  { key: "rate", label: "速率" },
];

/** 状态排序权重（运行中在前） */
const STATUS_WEIGHT: Record<Tunnel["status"], number> = { running: 0, stopped: 1, fail: 2 };

/** 速率单位 → 倍数（后端给的是 "1.4 MB/s" 这类带单位的字符串） */
const RATE_UNIT: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };

/**
 * 速率字符串转字节数，用于排序。
 *
 * <p>不能直接 parseFloat 比大小：那样 "320 KB/s"（0.31 MB/s）会被当成 320，
 * 排到 "1.4 MB/s" 前面。这里按单位换算成字节，单位缺失时按 B 处理。</p>
 *
 * @param rate 形如 "1.4 MB/s" / "320 KB/s"
 * @returns 每秒字节数
 */
function rateToBytes(rate: string): number {
  const m = /^([\d.]+)\s*([KMGT]?B)/i.exec(rate.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return 0;
  return n * (RATE_UNIT[m[2].toUpperCase()] ?? 1);
}

/**
 * 某行在指定列上的可比较值。
 *
 * <p>空值返回 null：不论升序降序都沉底，避免「没有速率」的隧道跑到列表最上面。</p>
 *
 * @param t   隧道行
 * @param key 列
 * @returns 可比较值；空值为 null
 */
function sortValue(t: Tunnel, key: SortKey): string | number | null {
  switch (key) {
    case "name":
      return t.name || null;
    case "dir":
      return t.dir === "forward" ? 0 : 1;
    case "proto":
      return t.proto || null;
    case "path":
      return t.from && t.to ? `${t.from} → ${t.to}` : null;
    case "via":
      return t.via || null;
    case "status":
      return STATUS_WEIGHT[t.status] ?? null;
    case "rate":
      return t.rate || null;
    default:
      return null;
  }
}

/** 排序点击：同列切向，异列从升序重来 */
function toggleSort(key: SortKey): void {
  if (sortKey.value === key) sortAsc.value = !sortAsc.value;
  else {
    sortKey.value = key;
    sortAsc.value = true;
  }
}

/** 排好序的行 */
const sorted = computed<Tunnel[]>(() => {
  const key = sortKey.value;
  const dir = sortAsc.value ? 1 : -1;
  return [...filtered.value].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
    const sa = String(va);
    const sb = String(vb);
    // 速率形如 "1.2 MB/s"：先换算成字节再比，否则 "320 KB/s" 会排到 "1.4 MB/s" 前面
    if (key === "rate") {
      const na = rateToBytes(sa);
      const nb = rateToBytes(sb);
      if (na !== nb) return (na - nb) * dir;
      return 0;
    }
    return sa.localeCompare(sb, "zh-CN") * dir;
  });
});

/* ==================== 启停 / 删除 ==================== */

/** 切换运行态（真实接口；启动失败后端会把状态标为 fail） */
async function toggleStatus(t: Tunnel): Promise<void> {
  if (noHost.value || busyKey.value) return;
  const hostId=props.hostId, sequence=++operationSequence;
  const next: "RUNNING" | "STOPPED" = t.status === "running" ? "STOPPED" : "RUNNING";
  busyKey.value = `state-${t.id}`;
  try {
    const updated = await updateTunnelState(hostId, t.id, next);
    if(hostId!==props.hostId || sequence!==operationSequence) return;
    const idx = tunnels.value.findIndex((x) => x.id === t.id);
    if (idx >= 0) tunnels.value[idx] = { ...t, ...updated };
  } catch (e: any) {
    if(hostId!==props.hostId || sequence!==operationSequence) return;
    message.error((e?.message ?? e) || "切换失败");
    void refresh();
  } finally {
    if(sequence===operationSequence) busyKey.value = "";
  }
}

/** 删除隧道（真实接口） */
async function removeTunnel(t: Tunnel): Promise<void> {
  if (noHost.value || busyKey.value) return;
  const hostId=props.hostId;
  try { await message.confirm(`确定删除隧道「${t.name || `#${t.id}`}」？${t.status==='running'?'正在转发的连接将被中断。':''}`, '删除隧道'); } catch { return; }
  if(hostId!==props.hostId || busyKey.value) return;
  const sequence=++operationSequence;
  busyKey.value = `del-${t.id}`;
  try {
    await delTunnel(hostId, t.id);
    if(hostId!==props.hostId || sequence!==operationSequence) return;
    tunnels.value = tunnels.value.filter((x) => x.id !== t.id);
    message.success(`已删除 ${t.name || `#${t.id}`}`);
  } catch (e: any) {
    if(sequence===operationSequence) message.error((e?.message ?? e) || "删除失败");
  } finally {
    if(sequence===operationSequence) busyKey.value = "";
  }
}

/* ==================== 新增弹框 ==================== */

const createVisible = ref(false);

/** 监听地址有明确缺省值，业务端点由用户填写。 */
function defaultsFor(dir: "forward" | "reverse") {
  return dir === "forward"
    ? {
        listen: "127.0.0.1",
        port: "",
        targetHost: "",
        targetPort: "",
        backHost: "",
        backPort: "",
      }
    : {
        listen: "0.0.0.0",
        port: "",
        targetHost: "",
        targetPort: "",
        backHost: "",
        backPort: "",
      };
}

const form = ref({
  name: "",
  dir: "forward" as "forward" | "reverse",
  listen: "127.0.0.1",
  port: "",
  targetHost: "",
  targetPort: "",
  backHost: "",
  backPort: "",
  identity: "",
});

/** 表单方向切换 → 套用该方向的默认监听/端口（避免正向的值漏到反向里） */
watch(
  () => form.value.dir,
  (dir) => {
    const d = defaultsFor(dir);
    form.value.listen = d.listen;
    form.value.port = d.port;
  },
);

/** 打开新增弹框（方向跟随当前面板） */
function openCreate(): void {
  const dir = panelDir.value;
  const d = defaultsFor(dir);
  form.value = { name: "", dir, identity: "", ...d };
  sshCommand.value = null;
  commandError.value = "";
  createVisible.value = true;
}

/** 端口合法性（建立与生成命令共用） */
function portError(raw: string): string | undefined {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0 || n > 65535) return `无效的端口：${raw || '未填写'}`;
  return undefined;
}

/** 生成并缓存 ssh 命令（ssh -L / ssh -R），用于在本地终端验证同一条隧道 */
const sshCommand = ref<string | null>(null);
const commandError = ref("");
const draftFrom = computed(()=>form.value.listen && form.value.port ? `${form.value.listen}:${form.value.port}` : '');
const draftTo = computed(()=>{const host=form.value.dir==='forward'?form.value.targetHost:form.value.backHost, port=form.value.dir==='forward'?form.value.targetPort:form.value.backPort;return host&&port?`${host}:${port}`:'';});
let commandSequence=0;
watch(form,()=>{commandSequence++;sshCommand.value=null;commandError.value='';if(busyKey.value==='cmd')busyKey.value='';},{deep:true,flush:'sync'});
function formError():string|undefined {
  if(!form.value.name.trim())return '请填写隧道名称';
  if(!form.value.listen.trim())return '请填写监听地址';
  const endpoint=form.value.dir==='forward'?form.value.targetHost:form.value.backHost;
  if(!endpoint.trim())return form.value.dir==='forward'?'请填写目标主机':'请填写回流主机';
  return portError(form.value.port)||portError(form.value.dir==='forward'?form.value.targetPort:form.value.backPort);
}

async function onGenerateCommand(): Promise<void> {
  if (noHost.value || busyKey.value) return;
  const invalid = formError();
  if (invalid) { commandError.value = invalid; return; }
  const hostId=props.hostId, sequence=++commandSequence;
  busyKey.value = "cmd";
  commandError.value = "";
  sshCommand.value = null;
  try {
    const { command } = await generateSshCommand(hostId, { ...form.value });
    if(sequence===commandSequence && hostId===props.hostId)sshCommand.value = command;
  } catch (e: any) {
    if(sequence===commandSequence)commandError.value = (e?.message ?? e) || "生成命令失败";
  } finally {
    if(sequence===commandSequence && busyKey.value==='cmd')busyKey.value = "";
  }
}

/** 复制命令行到剪贴板，粘贴到本地终端即可拉起隧道 */
async function copyCommand(): Promise<void> {
  const cmd = sshCommand.value;
  if (!cmd) return;
  try {
    await navigator.clipboard.writeText(cmd);
    message.success("命令已复制，粘贴到本地终端即可拉起隧道");
  } catch {
    message.warning("复制失败，请手动全选复制");
  }
}

/** 建立隧道（真实接口，dir 取表单选择） */
async function submitCreate(): Promise<void> {
  if (noHost.value || busyKey.value) return;
  const invalid=formError();
  if(invalid){commandError.value=invalid;return;}
  const hostId=props.hostId, sequence=++operationSequence;
  busyKey.value = "create";
  try {
    const dir = form.value.dir;
    const payload = dir === "forward"
      ? {
          name: form.value.name.trim(),
          dir,
          listen: form.value.listen,
          port: form.value.port,
          targetHost: form.value.targetHost,
          targetPort: form.value.targetPort,
          identity: form.value.identity,
        }
      : {
          name: form.value.name.trim(),
          dir,
          listen: form.value.listen,
          port: form.value.port,
          backHost: form.value.backHost,
          backPort: form.value.backPort,
          identity: form.value.identity,
        };
    const created = await createTunnel(hostId, payload);
    if(hostId!==props.hostId || sequence!==operationSequence)return;
    tunnels.value = [...tunnels.value, created as Tunnel];
    createVisible.value = false;
    message.success(`隧道已建立 · ${statusLabel((created as Tunnel).status)}`);
  } catch (e: any) {
    if(sequence===operationSequence)commandError.value=(e?.message ?? e)||'建立失败';
  } finally {
    if(sequence===operationSequence)busyKey.value = "";
  }
}

watch(()=>props.hostId,()=>{operationSequence++;commandSequence++;tunnels.value=[];picked.value=null;keyword.value='';stateFilter.value='all';busyKey.value='';createVisible.value=false;void refresh();},{immediate:true});
onBeforeUnmount(()=>{loadSequence++;operationSequence++;commandSequence++;});
</script>

<template>
  <div class="tu">
    <div class="tu-head">
      <div class="tu-filters" role="group" aria-label="隧道状态"><button v-for="filter in filters" :key="filter.key" type="button" :class="statusTone(filter.key as Tunnel['status'])" :aria-pressed="stateFilter===filter.key" @click="stateFilter=filter.key">{{ filter.label }}<b>{{ filter.count }}</b></button></div>
      <label class="tu-search"><ReIcon name="Search" :size="15" /><input v-model="keyword" type="search" aria-label="查找隧道" placeholder="名称 / 端点 / 中转主机" /></label>
      <ReButton layout="square" icon="RefreshRight" tip="刷新隧道" aria-label="刷新隧道" :loading="loading" :disabled="!!busyKey" @click="refresh" />
      <ReButton type="primary" icon="Plus" :disabled="noHost || !!busyKey" @click="openCreate">新增隧道</ReButton>
    </div>
    <div v-if="error" class="tu-error" role="status"><ReIcon name="WarningFilled" :size="17" /><span>{{ error }}{{ tunnels.length ? '，下方保留上次读取的记录' : '' }}</span><button type="button" :disabled="loading" @click="refresh">重试</button></div>
    <div class="tu-workspace">
    <section class="lb-pane tu-pane">
      <div class="tu-list-caption"><ReIcon name="Connection" :size="16" /><strong>{{ title }}</strong><span>{{ hostName || '未绑定主机' }}</span><small>{{ sorted.length }} / {{ count }} 条</small></div>
      <div class="tu-table" v-loading="loading">
        <!-- 表头 -->
        <div class="tu-row tu-row--head">
          <button
            v-for="c in COLUMNS"
            :key="c.key"
            type="button"
            class="tu-th"
            :class="[`is-${c.key}`, { 'is-sorted': sortKey === c.key }]"
            :title="`按${c.label}排序`"
            :aria-label="`按${c.label}排序`"
            @click="toggleSort(c.key)"
          >
            <span>{{ c.label }}</span>
            <ReIcon
              v-if="sortKey === c.key"
              :name="sortAsc ? 'Top' : 'Bottom'"
              :size="10"
              class="tu-th__arrow"
            />
          </button>
          <div class="tu-th is-ops">操作</div>
        </div>

        <!-- 空态 -->
        <div v-if="!sorted.length && !loading" class="lb-empty">
          <span class="tu-empty-icon"><ReIcon :name="error ? 'Warning' : 'Connection'" :size="30" /></span>
          <b>{{ noHost?'尚未绑定主机':error?'暂未获得隧道记录':count?'没有匹配的隧道':'还没有保存的隧道' }}</b>
          <span>{{ noHost?'选择主机后管理其 SSH 转发':error?'可检查主机连接后重新读取':count?'调整状态筛选或搜索关键字':'填写监听入口和目标服务，建立后可从清单启动转发' }}</span>
          <ReButton v-if="!count && !noHost && !error" icon="Plus" type="primary" @click="openCreate">建立第一条隧道</ReButton>
        </div>

        <!-- 数据行 -->
        <div v-for="t in sorted" :key="t.id" class="tu-row" :class="{'is-picked':selected?.id===t.id}" @click="picked=t.id">
          <div class="tu-cell is-name">
            <i class="lb-dot" :class="statusTone(t.status)" />
            <button type="button" class="tu-name" :aria-pressed="selected?.id===t.id" @click="picked=t.id">{{ t.name || `隧道 #${t.id}` }}</button>
          </div>
          <div class="tu-cell is-dir">
            <span class="lb-pill" :class="dirTone(t.dir)">{{ dirLabel(t.dir) }}</span>
          </div>
          <div class="tu-cell is-proto">
            <span class="lb-pill lb-pill--plain">{{ t.proto || '—' }}</span>
          </div>
          <div
            class="tu-cell is-path lb-mono"
            :title="t.from && t.to ? `${t.from} → ${t.to}` : ''"
          >
            <template v-if="t.from && t.to">
              <span class="tu-path__from">{{ t.from }}</span>
              <span class="tu-path__to">
                <ReIcon name="ArrowRight" :size="9" class="tu-path__arrow" />{{ t.to }}
              </span>
            </template>
            <span v-else class="lb-dim">—</span>
          </div>
          <div class="tu-cell is-via">
            <span v-if="t.via" class="lb-mono tu-ellipsis" :title="t.via">{{ t.via }}</span>
            <span v-else class="lb-dim">—</span>
          </div>
          <div class="tu-cell is-status">
            <span class="lb-pill" :class="statusTone(t.status)">{{ statusLabel(t.status) }}</span>
          </div>
          <div class="tu-cell is-rate lb-mono">
            <span v-if="t.rate">{{ t.rate }}</span>
            <span v-else class="lb-dim">—</span>
          </div>
          <div class="tu-cell is-ops">
            <ReButton layout="square" :type="t.status==='running'?'warning':'success'" :icon="t.status==='running'?'VideoPause':'VideoPlay'" :tip="t.status==='running'?'停止隧道':'启动隧道'" :aria-label="t.status==='running'?'停止隧道':'启动隧道'" :loading="busyKey===`state-${t.id}`" :disabled="!!busyKey" @click.stop="toggleStatus(t)" />
            <ReButton layout="square" type="danger" icon="Delete" tip="删除隧道" aria-label="删除隧道" :loading="busyKey===`del-${t.id}`" :disabled="!!busyKey" @click.stop="removeTunnel(t)" />
          </div>
        </div>
      </div>
      <div class="tu-list-foot"><ReIcon name="Lock" :size="13" /><span>SSH 转发 · 状态和速率以主机返回值为准</span><b>{{ activeCount }} 运行中</b></div>
    </section>
    <aside class="tu-inspector"><div class="tu-inspector__head"><span class="tu-inspector__icon"><ReIcon name="Connection" :size="23" /></span><div><small>{{ selected ? `${dirLabel(selected.dir)}转发` : '转发方向' }}</small><h3>{{ selected?.name || title }}</h3></div><b v-if="selected" :class="statusTone(selected.status)">{{ statusLabel(selected.status) }}</b></div><div class="tu-inspector__body"><TunnelRoute :reverse="selected?.dir==='reverse' || (!selected && mode==='reverse')" :from="selected?.from" :via="selected?.via || hostName" :to="selected?.to" /><dl v-if="selected" class="tu-facts"><div><dt>协议</dt><dd>{{ selected.proto || '未返回' }}</dd></div><div><dt>当前速率</dt><dd>{{ selected.rate || '未返回' }}</dd></div><div><dt>隧道 ID</dt><dd>{{ selected.id }}</dd></div><div><dt>中转原值</dt><dd>{{ selected.via || '未返回' }}</dd></div></dl></div><div class="tu-inspector__foot"><ReIcon name="InfoFilled" :size="14" /><span>{{ selected?'从左侧清单启停或删除当前转发':'新增时可预览路径，再生成 SSH 命令核对参数' }}</span></div></aside>
    </div>
    <ReDialog
      v-model="createVisible"
      :title="form.dir === 'forward' ? '新增隧道（正向 · ssh -L）' : '新增反向隧道（ssh -R）'"
      width="880px"
      confirm-text="建立"
      ok-text="建立"
      cancel-text="取消"
      :confirm-loading="busyKey === 'create'"
      :footer-hidden="false"
      :close-on-click-modal="busyKey!=='create'"
      :close-on-press-escape="busyKey!=='create'"
      :show-close="busyKey!=='create'"
      @ok="submitCreate"
      @cancel="busyKey!=='create' && (createVisible = false)"
    >
      <div class="tu-create"><fieldset class="tu-form" :disabled="busyKey==='create'">
        <label class="tu-field">
          <span>隧道名称</span>
          <input v-model="form.name" class="tu-input" placeholder="为这条转发命名" :disabled="busyKey==='create'" />
        </label>

        <!-- both 模式下才允许在弹框里选方向 -->
        <label v-if="mode === 'both'" class="tu-field">
          <span>方向</span>
          <select v-model="form.dir" class="tu-input">
            <option value="forward">正向（本机端口 → 远端）</option>
            <option value="reverse">反向（远端端口 → 本机）</option>
          </select>
        </label>

        <div class="tu-grid2">
          <label class="tu-field">
            <span>{{ form.dir === 'forward' ? '本机监听地址' : '远端监听地址' }}</span>
            <input v-model="form.listen" class="tu-input tu-mono" />
          </label>
          <label class="tu-field">
            <span>监听端口</span>
            <input v-model="form.port" class="tu-input tu-mono" inputmode="numeric" placeholder="1–65535" />
          </label>
        </div>

        <div v-if="form.dir === 'forward'" class="tu-grid2">
          <label class="tu-field">
            <span>目标主机</span>
            <input v-model="form.targetHost" class="tu-input tu-mono" placeholder="IP 或主机名" />
          </label>
          <label class="tu-field">
            <span>目标端口</span>
            <input v-model="form.targetPort" class="tu-input tu-mono" inputmode="numeric" placeholder="目标服务端口" />
          </label>
        </div>
        <div v-else class="tu-grid2">
          <label class="tu-field">
            <span>回流主机</span>
            <input v-model="form.backHost" class="tu-input tu-mono" placeholder="本机服务地址" />
          </label>
          <label class="tu-field">
            <span>回流端口</span>
            <input v-model="form.backPort" class="tu-input tu-mono" inputmode="numeric" placeholder="本机服务端口" />
          </label>
        </div>

        <label class="tu-field">
          <span>登录身份</span>
          <input v-model="form.identity" class="tu-input" placeholder="默认凭据（可留空）" />
        </label>

        <div class="tu-note tn">
          <ReIcon name="InfoFilled" :size="11" />
          {{ form.dir === 'forward' ? '从本机监听入口，经 SSH 中转到目标服务。' : '从远端监听入口，经 SSH 回流到本机服务。' }}
        </div>

        <!-- ssh 命令：可选，用来在本地终端拉同一条隧道验证 -->
        <div class="tu-cmd-actions">
          <button
            type="button"
            class="lb-btn"
            :disabled="noHost || !!busyKey || !form.name"
            title="按上面的参数生成 ssh -L / ssh -R 命令"
            @click="onGenerateCommand"
          >
            <ReIcon name="DocumentCopy" :size="11" />
            {{ busyKey === 'cmd' ? '生成中…' : '生成 ssh 命令' }}
          </button>
          <span class="lb-dim">可选：先在本地终端验证同一条隧道</span>
        </div>
        <div v-if="commandError" class="tu-note tu-note--bad" role="status">{{ commandError }}</div>
        <div v-if="sshCommand" class="tu-cmd">
          <div class="tu-cmd__head">
            <ReIcon name="Cpu" :size="11" />用来在本地终端拉起同一条隧道的命令
            <span class="lb-spacer" />
            <button type="button" class="lb-btn" title="复制" @click="copyCommand">
              <ReIcon name="CopyDocument" :size="11" />复制
            </button>
          </div>
          <div class="tu-cmd__body">{{ sshCommand }}</div>
        </div>
      </fieldset><div class="tu-create__preview"><div class="tu-preview-label"><ReIcon name="View" :size="15" /><strong>转发路径预览</strong><small>随当前输入更新</small></div><TunnelRoute :reverse="form.dir==='reverse'" :from="draftFrom" :via="hostName" :to="draftTo" draft /></div></div>
    </ReDialog>
  </div>
</template>

<style scoped>
.tu { display:flex; flex-direction:column; height:100%; min-height:0; gap:var(--space-3); padding:var(--space-4); box-sizing:border-box; color:var(--text-primary); background:var(--bg-container); container-type:inline-size; }
.tu-head { display:flex; flex:none; align-items:center; gap:var(--space-2); flex-wrap:wrap; }.tu-head :deep(.rs-btn),.tu-cell :deep(.rs-btn) { margin:0; }.tu-filters { display:flex; gap:var(--space-1); flex-wrap:wrap; padding:3px; border-radius:var(--radius-md); background:var(--bg-elevated); }.tu-filters button { display:inline-flex; align-items:center; gap:var(--space-2); min-height:var(--control-height-sm); padding:var(--space-1) var(--space-2); border:1px solid transparent; border-radius:var(--radius-sm); background:transparent; color:var(--text-secondary); font:inherit; font-size:var(--font-size-small); cursor:pointer; }.tu-filters b { font-weight:500; color:var(--text-tertiary); }.tu-filters button[aria-pressed=true] { background:var(--bg-container); border-color:var(--brand-100); box-shadow:var(--shadow-sm); color:var(--brand-600); }.tu-search { display:flex; flex:1; align-items:center; gap:var(--space-2); min-width:160px; min-height:var(--control-height-md); padding:0 var(--space-3); margin-left:auto; border:1px solid var(--border-default); border-radius:var(--radius-md); color:var(--text-tertiary); }.tu-search input { min-width:0; width:100%; border:0; outline:0; background:transparent; color:var(--text-primary); font:inherit; font-size:var(--font-size-small); }.tu-search:focus-within { box-shadow:var(--focus-ring); border-color:var(--brand-300); }
.tu-error { display:flex; flex:none; align-items:flex-start; gap:var(--space-2); padding:var(--space-3); border:1px solid var(--sev-p2-border); border-radius:var(--radius-md); color:var(--sev-p2-text); background:var(--sev-p2-bg); font-size:var(--font-size-small); line-height:1.8; }.tu-error > span { flex:1; }.tu-error button { border:0; background:transparent; color:inherit; font:inherit; cursor:pointer; }
.tu-workspace { display:grid; grid-template-columns:minmax(0,1fr) minmax(240px,29%); flex:1; min-height:0; gap:var(--space-4); }.tu-pane,.tu-inspector { display:flex; flex-direction:column; min-height:0; min-width:0; overflow:hidden; border:1px solid var(--border-default); border-radius:var(--radius-lg); background:var(--bg-container); }.tu-inspector { box-shadow:var(--shadow-sm); }.tu-list-caption { display:flex; align-items:center; gap:var(--space-2); min-height:52px; flex:none; padding:0 var(--space-3); border-bottom:1px solid var(--border-default); font-size:var(--font-size-small); background:var(--bg-elevated); }.tu-list-caption strong { font-weight:500; }.tu-list-caption > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-tertiary); font-size:var(--font-size-caption); }.tu-list-caption small { margin-left:auto; flex:none; color:var(--text-tertiary); }
.tu-table { position:relative; display:flex; flex-direction:column; flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; scrollbar-gutter:stable; }.tu-row { display:grid; grid-template-columns:minmax(100px,1.1fr) 42px 42px minmax(115px,1.4fr) minmax(80px,.8fr) 72px 64px 76px; align-items:center; gap:var(--space-2); min-width:740px; min-height:66px; flex:none; padding:var(--space-2) var(--space-3); box-sizing:border-box; font-size:var(--font-size-small); border-bottom:1px solid var(--border-subtle); }.tu-row--head { position:sticky; top:0; z-index:1; min-height:38px; color:var(--text-tertiary); background:var(--bg-elevated); border-bottom-color:var(--border-default); }.tu-row:not(.tu-row--head) { cursor:pointer; }.tu-row:not(.tu-row--head):hover { background:var(--bg-hover); }.tu-row.is-picked { background:linear-gradient(100deg,var(--brand-100),var(--brand-50) 36%,var(--bg-container)); box-shadow:inset 3px 0 var(--brand-500); }.tu-th { display:inline-flex; align-items:center; gap:var(--space-1); padding:0; border:0; font:inherit; font-size:var(--font-size-caption); font-weight:500; color:inherit; text-align:left; background:transparent; cursor:pointer; }.tu-th:hover,.tu-th.is-sorted { color:var(--brand-600); }.tu-th.is-ops { justify-content:flex-end; cursor:default; }.tu-th__arrow { flex:none; }.tu-cell { display:inline-flex; align-items:center; gap:var(--space-2); min-width:0; }.tu-cell.is-ops { justify-content:flex-end; gap:var(--space-1); }.tu-cell.is-path { flex-direction:column; align-items:flex-start; gap:var(--space-1); font-size:var(--font-size-caption); line-height:1.6; }.tu-path__from,.tu-path__to { min-width:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.tu-path__from { color:var(--text-secondary); }.tu-path__to { display:inline-flex; align-items:center; gap:var(--space-1); }.tu-path__arrow { flex:none; color:var(--brand-500); }.tu-name { padding:0; border:0; background:transparent; color:var(--text-primary); font:inherit; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:left; cursor:pointer; }.tu-ellipsis { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }.tu-list-foot,.tu-inspector__foot { display:flex; flex:none; align-items:center; gap:var(--space-2); min-height:44px; padding:var(--space-2) var(--space-3); box-sizing:border-box; border-top:1px solid var(--border-default); font-size:var(--font-size-caption); color:var(--text-tertiary); line-height:1.7; }.tu-list-foot b { margin-left:auto; font-weight:500; color:var(--sev-p3-text); }
.tu-inspector__head { display:flex; flex:none; align-items:center; gap:var(--space-3); padding:var(--space-4); border-bottom:1px solid var(--border-subtle); background:linear-gradient(110deg,var(--brand-50),var(--bg-container) 70%); }.tu-inspector__icon { display:grid; place-items:center; width:42px; height:46px; border:1px solid var(--brand-100); border-radius:var(--radius-md); background:var(--bg-container); color:var(--brand-600); flex:none; }.tu-inspector__head > div { flex:1; min-width:0; }.tu-inspector__head small { color:var(--text-tertiary); font-size:var(--font-size-caption); }.tu-inspector h3 { font-size:var(--font-size-body); font-weight:600; margin:var(--space-1) 0 0; overflow-wrap:anywhere; }.tu-inspector__head > b { font-size:var(--font-size-caption); font-weight:500; }.tu-inspector__body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:var(--space-4); }.tu-facts { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--space-3); margin:var(--space-5) 0 0; }.tu-facts > div { min-width:0; padding-top:var(--space-3); border-top:1px solid var(--border-subtle); }.tu-facts dt { color:var(--text-tertiary); font-size:var(--font-size-caption); }.tu-facts dd { margin:var(--space-2) 0 0; font-family:var(--font-family-mono); font-size:var(--font-size-small); overflow-wrap:anywhere; }
.lb-pill { display:inline-flex; align-items:center; padding:2px var(--space-1); border:1px solid var(--border-default); border-radius:var(--radius-sm); font-size:var(--font-size-caption); white-space:nowrap; }.lb-pill--plain { color:var(--text-secondary); background:var(--bg-elevated); }.lb-pill.lb-ok { border-color:var(--sev-p3-border); background:var(--sev-p3-bg); }.lb-pill.lb-bad { border-color:var(--status-error-border); background:var(--status-error-bg); }.lb-ok { color:var(--sev-p3-text); }.lb-bad { color:var(--status-error-text); }.lb-info,.lb-brand { color:var(--brand-600); }.lb-mute,.lb-dim { color:var(--text-tertiary); }.lb-dot { display:block; width:5px; height:5px; flex:none; border-radius:var(--el-radius-full); background:currentColor; }.lb-mono,.tu-mono { font-family:var(--font-family-mono); font-variant-numeric:tabular-nums; }.lb-spacer { flex:1; }.lb-empty { display:flex; flex:1; min-height:300px; flex-direction:column; justify-content:center; align-items:center; gap:var(--space-3); padding:var(--space-4); color:var(--text-tertiary); text-align:center; font-size:var(--font-size-small); line-height:1.8; }.lb-empty b { color:var(--text-primary); font-size:var(--font-size-title); font-weight:500; }.tu-empty-icon { display:grid; place-items:center; width:64px; height:68px; border:1px solid var(--brand-100); border-radius:var(--radius-xl); background:var(--brand-50); color:var(--brand-600); box-shadow:var(--shadow-sm); }
.tu-create { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); gap:var(--space-6); }.tu-form { display:flex; flex-direction:column; gap:var(--space-4); min-width:0; margin:0; padding:0; border:0; }.tu-field { display:flex; flex-direction:column; gap:var(--space-2); }.tu-field > span { font-size:var(--font-size-small); color:var(--text-secondary); }.tu-grid2 { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--space-3); }.tu-input { min-height:var(--control-height-md); min-width:0; width:100%; box-sizing:border-box; padding:0 var(--space-3); font:inherit; font-size:var(--font-size-small); color:var(--text-primary); background:var(--bg-elevated); border:1px solid var(--border-default); border-radius:var(--radius-md); outline:0; }.tu-input:focus { border-color:var(--brand-300); background:var(--bg-container); box-shadow:var(--focus-ring); }.tu-input:disabled { color:var(--text-disabled); cursor:wait; }.tu-note { display:flex; align-items:flex-start; gap:var(--space-2); font-size:var(--font-size-caption); line-height:1.8; color:var(--text-tertiary); }.tu-note > :first-child { flex:none; margin-top:3px; }.tu-note--bad { color:var(--status-error-text); background:var(--status-error-bg); border-radius:var(--radius-md); padding:var(--space-3); }.tu-cmd-actions { display:flex; align-items:center; flex-wrap:wrap; gap:var(--space-2); }.tu-cmd-actions > span { font-size:var(--font-size-caption); }.lb-btn { display:inline-flex; align-items:center; justify-content:center; gap:var(--space-2); padding:var(--space-2) var(--space-3); min-height:var(--control-height-sm); border:1px solid var(--border-default); border-radius:var(--radius-md); font:inherit; font-size:var(--font-size-small); color:var(--text-secondary); background:var(--bg-container); cursor:pointer; }.lb-btn:disabled { color:var(--text-disabled); cursor:not-allowed; }.tu-cmd { border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-elevated); padding:var(--space-3); }.tu-cmd__head { display:flex; align-items:center; gap:var(--space-2); margin-bottom:var(--space-3); color:var(--text-tertiary); font-size:var(--font-size-caption); }.tu-cmd__body { font-family:var(--font-family-mono); font-size:var(--font-size-small); line-height:1.8; overflow-wrap:anywhere; }.tu-create__preview { border-left:1px solid var(--border-subtle); padding-left:var(--space-6); }.tu-preview-label { display:flex; flex-wrap:wrap; gap:var(--space-2); align-items:center; margin-bottom:var(--space-4); font-size:var(--font-size-small); color:var(--text-secondary); }.tu-preview-label strong { font-weight:500; }.tu-preview-label small { margin-left:auto; font-size:var(--font-size-caption); color:var(--text-tertiary); }
button:focus-visible { outline:2px solid var(--brand-500); outline-offset:2px; }
@container(max-width:850px) { .tu-workspace { grid-template-columns:minmax(0,1fr) minmax(220px,35%); }.tu-list-caption > span { display:none; }.tu-filters { order:1; width:100%; } }
@container(max-width:600px) { .tu-workspace { display:flex; flex-direction:column; flex:none; min-height:880px; }.tu-pane { flex:none; height:350px; }.tu-inspector { flex:1; min-height:500px; }.tu-list-foot { flex-wrap:wrap; } }
@media(max-width:700px) { .tu-create { grid-template-columns:1fr; }.tu-create__preview { border-left:0; padding-left:0; padding-top:var(--space-4); border-top:1px solid var(--border-default); } }
@media(max-width:600px) { .tu { height:auto; min-height:100%; overflow:visible; }.tu-search { flex-basis:160px; } }
</style>
