<script setup lang="ts">
/**
 * scatter 组网态势（只读）：节点口径、成员表、拓扑、服务池与成员变更时间线。
 *
 * <p>数据源为本宿主 JVM 内的 scatter 实例（后端点 /scatter/status|members|pool）；
 * 端点未启用（HTTP 404）时展示降级提示，不伪造数据。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getScatterStatus, getScatterMembers, getScatterPool,
  drainScatter, undrainScatter, setScatterStrategy, setScatterWeight,
  type ScatterStatus, type ScatterMember, type ScatterPool, type ScatterPoolInstance,
} from "../api/serviceManage";

/** 成员变更时间线条目 */
interface TimelineItem {
  time: number;
  type: "上线" | "下线" | "变更";
  id: string;
  text: string;
}

/** 自动刷新档位（秒；0 = 关闭） */
const REFRESH_OPTIONS: { label: string; value: number }[] = [
  { label: "关闭", value: 0 },
  { label: "5 秒", value: 5 },
  { label: "10 秒", value: 10 },
  { label: "30 秒", value: 30 },
];

/** 排空开关选项 */
const DRAIN_OPTIONS: { label: string; value: string }[] = [
  { label: "正常", value: "normal" },
  { label: "排空", value: "drain" },
];

/** 负载均衡策略选项 */
const STRATEGY_OPTIONS: { label: string; value: string }[] = [
  { label: "weight", value: "weight" },
  { label: "random", value: "random" },
  { label: "round", value: "round" },
];

/** 当前自动刷新档位（秒） */
const refreshSeconds = ref(0);
/** 排空开关当前值 */
const drainMode = ref<"normal" | "drain">("normal");
/** 策略选择当前值 */
const strategyChoice = ref("weight");
/** 权重输入当前值 */
const weightInput = ref(1);
/** 写操作进行中（防重复提交） */
const adminBusy = ref(false);
/** 加载中 */
const loading = ref(false);
/** 是否已成功加载过至少一次（骨架屏判定） */
const loadedOnce = ref(false);
/** 管理端点未启用（HTTP 404） */
const disabled = ref(false);
/** 加载失败文案 */
const errorText = ref("");
/** 组网态势 */
const status = ref<ScatterStatus | null>(null);
/** 成员表 */
const members = ref<ScatterMember[]>([]);
/** 服务池 */
const pool = ref<ScatterPool | null>(null);
/** 每秒跳动的当前时间（相对时间自走） */
const now = ref(Date.now());
/** 成员变更时间线（最多保留 60 条） */
const timeline = ref<TimelineItem[]>([]);

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | undefined;
/** 相对时间定时器 */
let tickTimer: ReturnType<typeof setInterval> | undefined;
/** 上一次成员快照（用于生成变更时间线） */
let lastSnapshot = new Map<string, ScatterMember>();

/**
 * 拉取态势/成员/服务池（并发且各自落地，失败降级不伪造数据）。
 */
async function load(): Promise<void> {
  loading.value = true;
  errorText.value = "";
  try {
    const [nextStatus, nextMembers, nextPool] = await Promise.all([
      getScatterStatus(),
      getScatterMembers(),
      getScatterPool(),
    ]);
    status.value = nextStatus ?? null;
    applyMembers(Array.isArray(nextMembers) ? nextMembers : []);
    pool.value = nextPool ?? null;
    if (!adminBusy.value && nextStatus?.management) {
      drainMode.value = nextStatus.management.drained ? "drain" : "normal";
      strategyChoice.value = nextStatus.management.effectiveStrategy || "weight";
      weightInput.value = nextStatus.management.currentWeight ?? 1;
    }
    disabled.value = false;
    loadedOnce.value = true;
  } catch (e) {
    const err = e as { response?: { status?: number }; message?: string };
    if (err?.response?.status === 404) {
      disabled.value = true;
      status.value = null;
      members.value = [];
      pool.value = null;
    } else {
      errorText.value = err?.message || String(e);
    }
  } finally {
    loading.value = false;
  }
}

/**
 * 应用成员快照并生成「上线 / 下线 / 变更」时间线事件。
 *
 * @param list 最新成员快照
 */
function applyMembers(list: ScatterMember[]): void {
  const next = new Map<string, ScatterMember>();
  for (const member of list) {
    next.set(member.serverId, member);
  }
  const events: TimelineItem[] = [];
  const stamp = Date.now();
  for (const [id, current] of next) {
    const previous = lastSnapshot.get(id);
    if (!previous) {
      events.push({ time: stamp, type: "上线", id, text: `${current.host}:${current.port}（${current.protocol}）` });
      continue;
    }
    if (previous.host !== current.host || previous.port !== current.port
        || previous.protocol !== current.protocol || previous.weight !== current.weight) {
      events.push({ time: stamp, type: "变更", id, text: `${previous.host}:${previous.port} → ${current.host}:${current.port}` });
    }
  }
  for (const [id, previous] of lastSnapshot) {
    if (!next.has(id)) {
      events.push({ time: stamp, type: "下线", id, text: `${previous.host}:${previous.port}（${previous.protocol}）` });
    }
  }
  if (events.length > 0) {
    timeline.value = [...events.reverse(), ...timeline.value].slice(0, 60);
  }
  lastSnapshot = next;
  members.value = list;
}

/**
 * 重置自动刷新定时器（0 = 关闭）。
 */
function resetPoll(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
  if (refreshSeconds.value > 0) {
    pollTimer = setInterval(() => {
      if (!document.hidden) {
        load();
      }
    }, refreshSeconds.value * 1000);
  }
}

watch(refreshSeconds, resetPoll);

onMounted(() => {
  load();
  tickTimer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  resetPoll();
});

onUnmounted(() => {
  if (pollTimer) {
    clearInterval(pollTimer);
  }
  if (tickTimer) {
    clearInterval(tickTimer);
  }
});

/** 本节点成员条目 */
const selfMember = computed(() => members.value.find((m) => m.self) ?? null);

/** 组网控制面成员（tcp/udp） */
const meshMembers = computed(() => members.value.filter((m) => m.protocol !== "http"));

/** 业务端点成员（http） */
const businessMembers = computed(() => members.value.filter((m) => m.protocol === "http"));

/** 服务池按 uriSpec 分组 */
const poolGroups = computed<{ uriSpec: string; instances: ScatterPoolInstance[] }[]>(() => {
  const grouped = new Map<string, ScatterPoolInstance[]>();
  for (const instance of pool.value?.instances ?? []) {
    const key = instance.uriSpec || pool.value?.servicePath || "";
    const list = grouped.get(key);
    if (list) {
      list.push(instance);
    } else {
      grouped.set(key, [instance]);
    }
  }
  return [...grouped.entries()].map(([uriSpec, instances]) => ({ uriSpec, instances }));
});

/** 拓扑布局：本节点居中，其余控制面成员均布圆周 */
const topology = computed(() => {
  const all = members.value;
  const self = selfMember.value;
  const peers = all.filter((m) => !m.self);
  const cx = 230;
  const cy = 130;
  const radius = 92;
  const nodes = peers.map((member, index) => {
    const angle = (2 * Math.PI * index) / Math.max(1, peers.length) - Math.PI / 2;
    return {
      ...member,
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  });
  return { cx, cy, self, nodes };
});

/**
 * 相对时间文案。
 *
 * @param timestamp 毫秒时间戳（0/undefined 返回占位符）
 * @returns 相对时间文案
 */
function relativeTime(timestamp?: number): string {
  if (!timestamp) {
    return "—";
  }
  const diff = Math.max(0, now.value - timestamp);
  if (diff < 1000) {
    return "刚刚";
  }
  if (diff < 60_000) {
    return `${Math.floor(diff / 1000)} 秒前`;
  }
  if (diff < 3_600_000) {
    return `${Math.floor(diff / 60_000)} 分钟前`;
  }
  return `${Math.floor(diff / 3_600_000)} 小时前`;
}

/**
 * 24 小时制时间文案。
 *
 * @param timestamp 毫秒时间戳
 * @returns 时间文案
 */
function timeText(timestamp?: number): string {
  return timestamp ? new Date(timestamp).toLocaleTimeString("zh-CN", { hour12: false }) : "—";
}

/**
 * 成员角色文案。
 *
 * @param member 成员条目
 * @returns 角色文案
 */
function roleText(member: ScatterMember): string {
  if (member.self) {
    return "本节点";
  }
  return member.seed ? "seed" : "成员";
}

/**
 * 缩短 nodeId 便于拓扑标注。
 *
 * @param id 节点标识
 * @returns 截断文案
 */
function shortId(id: string): string {
  return id.length > 20 ? `${id.slice(0, 20)}…` : id;
}

/**
 * 时间线事件类型对应的样式类（避免中文类名）。
 *
 * @param type 事件类型
 * @returns 样式类名
 */
function timelineClass(type: TimelineItem["type"]): string {
  if (type === "上线") {
    return "tl-added";
  }
  if (type === "下线") {
    return "tl-removed";
  }
  return "tl-changed";
}

/**
 * 二次确认（取消返回 false）。
 *
 * @param message 提示文案
 * @returns 是否确认
 */
async function confirmAction(message: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, "运行期操作", {
      type: "warning",
      confirmButtonText: "确认",
      cancelButtonText: "取消",
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 提取错误文案。
 *
 * @param e 异常
 * @returns 文案
 */
function errText(e: unknown): string {
  const err = e as { message?: string };
  return err?.message || String(e);
}

/**
 * 排空开关变更（确认后调用后端，失败或取消回退）。
 *
 * @param value 目标值
 */
async function onDrainChange(value: string | number | boolean): Promise<void> {
  const target = value === "drain";
  const current = status.value?.management?.drained ?? false;
  if (target === current) {
    return;
  }
  const confirmed = await confirmAction(target
    ? "确认排空本节点？排空期间本节点不再对外转发，业务权重降为 0。"
    : "确认解除排空？恢复对外转发并恢复原业务权重。");
  if (!confirmed) {
    drainMode.value = current ? "drain" : "normal";
    return;
  }
  adminBusy.value = true;
  try {
    if (target) {
      await drainScatter();
      ElMessage.success("已进入排空");
    } else {
      await undrainScatter();
      ElMessage.success("已解除排空");
    }
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
    drainMode.value = current ? "drain" : "normal";
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用策略热切换。
 */
async function applyStrategy(): Promise<void> {
  if (!(await confirmAction(`确认把负载均衡策略切换为 ${strategyChoice.value}？`))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterStrategy(strategyChoice.value);
    ElMessage.success("策略已更新");
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用业务权重。
 */
async function applyWeight(): Promise<void> {
  const value = Math.max(0, Math.min(100, Number(weightInput.value) || 0));
  if (!(await confirmAction(`确认把本节点业务权重调整为 ${value}？`))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterWeight(value);
    ElMessage.success("权重已更新");
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}
</script>

<template>
  <div class="scatter-panel">
    <ReCard :radius="12" shadow="never">
      <template #header>
        <div class="sp-head">
          <span class="card-h">组网态势</span>
          <span class="sp-scope">本宿主视角</span>
          <div class="sp-actions">
            <span class="sp-refresh-label">自动刷新</span>
            <ReSegmented v-model="refreshSeconds" :options="REFRESH_OPTIONS" />
            <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="loading" @click="load">
              刷新
            </ReButton>
          </div>
        </div>
      </template>

      <div v-if="disabled" class="sp-hint">
        组网管理未启用：在宿主配置中设置 <code>scatter.management.enabled=true</code> 后重启，
        即可查看本宿主的组网态势、成员表与服务池。
      </div>

      <template v-else>
        <div v-if="errorText" class="sp-error">
          <span>加载失败：{{ errorText }}</span>
          <ReButton icon="RefreshRight" :show-text="true" size="small" @click="load">重试</ReButton>
        </div>

        <div v-else-if="!loadedOnce && loading" class="sp-skeleton">
          <div v-for="i in 4" :key="i" class="sk-line" />
        </div>

        <div v-else-if="status" class="sp-body">
          <div class="sp-status">
            <div class="sp-node">
              <div class="sp-node-id" :title="status.node.nodeId">{{ status.node.nodeId }}</div>
              <div class="sp-node-meta">
                <span>组网 {{ status.node.host }}:{{ status.node.meshPort }}</span>
                <span>业务 :{{ status.node.serverPort }}</span>
                <span>group={{ status.node.group }}</span>
                <span v-if="status.mesh.mode">模式 {{ status.mesh.mode }}</span>
                <span v-if="status.node.balanceStrategy">策略 {{ status.node.balanceStrategy }}</span>
              </div>
            </div>
            <div class="sp-metrics">
              <div class="sp-metric">
                <span class="sp-metric-label">成员</span>
                <span class="sp-metric-value">{{ status.mesh.memberCount ?? members.length }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">转发</span>
                <span class="sp-metric-value">{{ status.forward?.forwarded ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">本地</span>
                <span class="sp-metric-value">{{ status.forward?.local ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">跳过</span>
                <span class="sp-metric-value">{{ status.forward?.skipped ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">失败</span>
                <span class="sp-metric-value">{{ status.forward?.failed ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">重试</span>
                <span class="sp-metric-value">{{ status.forward?.retried ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">p95</span>
                <span class="sp-metric-value">{{ status.forward?.p95LatencyMillis ?? 0 }} ms</span>
              </div>
            </div>
          </div>

          <div v-if="status.management" class="sp-ops">
            <template v-if="status.management.writeEnabled">
              <span class="sp-ops-label">排空</span>
              <ReSegmented
                :model-value="drainMode"
                :options="DRAIN_OPTIONS"
                :disabled="adminBusy"
                @change="onDrainChange"
              />
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">策略</span>
              <ReSelect v-model="strategyChoice" :options="STRATEGY_OPTIONS" style="width: 120px" :disabled="adminBusy" />
              <ReButton icon="Check" :show-text="true" size="small" :loading="adminBusy" @click="applyStrategy">
                应用
              </ReButton>
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">权重</span>
              <ReInputNumber
                v-model="weightInput"
                :min="0"
                :max="100"
                :step="0.1"
                :precision="2"
                style="width: 120px"
                :disabled="adminBusy"
              />
              <ReButton icon="Check" :show-text="true" size="small" :loading="adminBusy" @click="applyWeight">
                应用
              </ReButton>
            </template>
            <span v-else class="sp-ops-hint">写操作未开启：设置 scatter.management.write-enabled=true 后可用</span>
          </div>

          <div class="sp-mesh-stats">
            <span>发现轮次 {{ status.mesh.discoveryRounds ?? 0 }}</span>
            <span>同步成功 {{ status.mesh.syncSuccesses ?? 0 }}</span>
            <span>同步失败 {{ status.mesh.syncFailures ?? 0 }}</span>
            <span>心跳失败 {{ status.mesh.heartbeatFailures ?? 0 }}</span>
            <span>新增 {{ status.mesh.nodesAdded ?? 0 }}</span>
            <span>变更 {{ status.mesh.nodesUpdated ?? 0 }}</span>
            <span>剔除 {{ status.mesh.nodesRemoved ?? 0 }}</span>
            <span>最近一轮 {{ relativeTime(status.mesh.lastRoundAtMillis) }}</span>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">成员与端点（{{ members.length }}）</div>
              <el-table :data="members" size="small" height="260" class="sp-table">
                <el-table-column label="节点" prop="serverId" show-overflow-tooltip min-width="170" />
                <el-table-column label="地址" min-width="140">
                  <template #default="{ row }">{{ row.host }}:{{ row.port }}</template>
                </el-table-column>
                <el-table-column label="协议" prop="protocol" width="76" />
                <el-table-column label="角色" width="86">
                  <template #default="{ row }">
                    <span class="sp-tag" :class="{ 'is-self': row.self, 'is-seed': row.seed && !row.self }">
                      {{ roleText(row) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="权重" width="66">
                  <template #default="{ row }">{{ Number(row.weight ?? 0).toFixed(2) }}</template>
                </el-table-column>
                <el-table-column label="心跳失败" width="88">
                  <template #default="{ row }">
                    <span :class="{ 'sp-warn': row.heartbeatFailures > 0 }">{{ row.heartbeatFailures }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="最近更新" width="96">
                  <template #default="{ row }">{{ relativeTime(row.lastSeenAtMillis) }}</template>
                </el-table-column>
              </el-table>
              <div class="sp-sub">
                控制面 {{ meshMembers.length }} 条 · 业务端点 {{ businessMembers.length }} 条
                <template v-if="selfMember"> · 本节点权重 {{ Number(selfMember.weight ?? 0).toFixed(2) }}</template>
              </div>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">拓扑（组网控制面）</div>
              <svg class="sp-svg" viewBox="0 0 460 260" role="img" aria-label="scatter 组网拓扑">
                <line
                  v-for="n in topology.nodes"
                  :key="'edge-' + n.serverId"
                  :x1="topology.cx"
                  :y1="topology.cy"
                  :x2="n.x"
                  :y2="n.y"
                  class="sp-edge"
                />
                <circle :cx="topology.cx" :cy="topology.cy" r="26" class="sp-self" />
                <text :x="topology.cx" :y="topology.cy + 5" text-anchor="middle" class="sp-svg-text sp-svg-self">self</text>
                <g v-for="n in topology.nodes" :key="n.serverId">
                  <circle :cx="n.x" :cy="n.y" r="16" class="sp-peer" :class="{ 'is-seed': n.seed }" />
                  <text :x="n.x" :y="n.y + 34" text-anchor="middle" class="sp-svg-text">{{ shortId(n.serverId) }}</text>
                </g>
              </svg>
              <div v-if="topology.nodes.length === 0" class="sp-empty">单节点：服务池内仅本节点</div>
            </div>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">
                服务池 · {{ pool?.servicePath || status.node.servicePath }}（{{ pool?.total ?? 0 }} 条）
              </div>
              <div v-if="poolGroups.length" class="sp-pool">
                <div v-for="group in poolGroups" :key="group.uriSpec" class="sp-pool-group">
                  <div class="sp-pool-uri">{{ group.uriSpec }}</div>
                  <div class="sp-chips">
                    <span
                      v-for="instance in group.instances"
                      :key="(instance.serverId || instance.host + ':' + instance.port) + ':' + instance.protocol"
                      class="sp-chip"
                    >
                      {{ instance.host }}:{{ instance.port }} · {{ instance.protocol }}
                      <template v-if="instance.weight"> · w={{ Number(instance.weight).toFixed(2) }}</template>
                    </span>
                  </div>
                </div>
              </div>
              <div v-else class="sp-empty">服务池为空</div>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">成员变更时间线</div>
              <div v-if="timeline.length" class="sp-timeline">
                <div
                  v-for="(event, index) in timeline"
                  :key="event.time + '-' + event.id + '-' + index"
                  class="sp-tl-item"
                  :class="timelineClass(event.type)"
                >
                  <span class="sp-tl-time">{{ timeText(event.time) }}</span>
                  <span class="sp-tl-type">{{ event.type }}</span>
                  <span class="sp-tl-text" :title="event.id">{{ event.id }} · {{ event.text }}</span>
                </div>
              </div>
              <div v-else class="sp-empty">暂无成员变更（本页打开后开始记录）</div>
            </div>
          </div>
        </div>

        <div v-else class="sp-empty">暂无组网数据</div>
      </template>
    </ReCard>
  </div>
</template>

<style scoped lang="scss">
.scatter-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sp-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sp-scope {
  font-size: 12px;
  color: var(--text-tertiary);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 1px 8px;
}
.sp-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.sp-refresh-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-hint,
.sp-empty {
  color: var(--text-secondary);
  font-size: 13px;
  padding: 14px 0;
}
.sp-hint code {
  background: var(--bg-fill);
  border-radius: var(--radius-sm);
  padding: 1px 6px;
}
.sp-error {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--status-error-text);
  background: var(--status-error-bg);
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  font-size: 13px;
}
.sp-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0;
}
.sk-line {
  height: 18px;
  border-radius: var(--radius-sm);
  background: var(--bg-hover);
  animation: sp-pulse 1.2s var(--ease-out) infinite alternate;
}
@keyframes sp-pulse {
  from { opacity: 0.45; }
  to { opacity: 0.9; }
}
.sp-status {
  display: flex;
  align-items: flex-start;
  gap: 24px;
  flex-wrap: wrap;
  padding: 4px 0 12px;
}
.sp-node {
  min-width: 280px;
}
.sp-node-id {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}
.sp-node-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-metrics {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  margin-left: auto;
}
.sp-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.sp-metric-label {
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-metric-value {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}
.sp-mesh-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 8px 12px;
  background: var(--bg-fill);
  border-radius: var(--radius-md);
}
.sp-ops {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 0 10px;
}
.sp-ops-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-ops-sep {
  width: 1px;
  height: 18px;
  background: var(--border-default);
}
.sp-ops-hint {
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 12px;
  margin-top: 12px;
}
@media (max-width: 1100px) {
  .sp-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
.sp-block {
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  min-width: 0;
}
.sp-block-h {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}
.sp-tag {
  display: inline-block;
  font-size: 12px;
  border-radius: var(--radius-sm);
  padding: 0 6px;
  border: 1px solid var(--border-default);
  color: var(--text-secondary);
}
.sp-tag.is-self {
  border-color: var(--brand-400);
  color: var(--brand-600);
  background: var(--brand-50);
}
.sp-tag.is-seed {
  border-color: var(--sev-p3-border);
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}
.sp-warn {
  color: var(--status-error);
  font-weight: 600;
}
.sp-sub {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-svg {
  width: 100%;
  height: 260px;
  display: block;
}
.sp-edge {
  stroke: var(--border-default);
  stroke-width: 1.5;
}
.sp-self {
  fill: var(--brand-400);
  stroke: var(--brand-600);
  stroke-width: 2;
}
.sp-peer {
  fill: var(--bg-fill);
  stroke: var(--border-default);
  stroke-width: 2;
}
.sp-peer.is-seed {
  stroke: var(--sev-p3-border);
  stroke-dasharray: 4 3;
}
.sp-svg-text {
  font-size: 11px;
  fill: var(--text-secondary);
}
.sp-svg-self {
  fill: var(--text-inverse);
  font-weight: 600;
}
.sp-pool {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 260px;
  overflow-y: auto;
}
.sp-pool-uri {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
.sp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sp-chip {
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 2px 8px;
}
.sp-timeline {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
}
.sp-tl-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  border-bottom: 1px dashed var(--border-default);
  padding-bottom: 5px;
}
.sp-tl-item:last-child {
  border-bottom: none;
}
.sp-tl-time {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.sp-tl-type {
  border-radius: var(--radius-sm);
  padding: 0 6px;
  border: 1px solid var(--border-default);
  color: var(--text-secondary);
}
.sp-tl-item.tl-added .sp-tl-type {
  border-color: var(--status-success);
  color: var(--status-success);
}
.sp-tl-item.tl-removed .sp-tl-type {
  border-color: var(--status-error);
  color: var(--status-error);
}
.sp-tl-text {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
