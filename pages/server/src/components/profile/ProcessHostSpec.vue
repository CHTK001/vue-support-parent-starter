<script setup lang="ts">
/**
 * 「本机配置」卡片（复刻 Argus 进程页右侧那一栏）。
 *
 * <p>五项硬件摘要：处理器 / 内存 / 存储 / 以太网 / 显卡。数据全部来自主机台账与最近一次
 * 画像采集，**任一项取不到就显示「未采集」**——不拿型号名或 0 值冒充真实规格。</p>
 *
 * <p>顶部保留 Argus 的「操作提示」折叠块：说明右侧面板会随选中/取消选中在
 * 「本机配置 ↔ 进程详情」之间切换。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref } from "vue";

/** 主机规格（字段可缺，缺即未采集） */
export interface HostSpec {
  cpuName?: string;
  cpuCores?: number;
  cpuThreads?: number;
  cpuFreqGhz?: number;
  memTotalMb?: number;
  memType?: string;
  memSpeedMt?: number;
  memSlotsUsed?: number;
  memSlotsTotal?: number;
  disks?: Array<{ model?: string; sizeGb?: number; type?: string; volumes?: string }>;
  nics?: Array<{ name?: string; kind?: string; speed?: string }>;
  gpuModel?: string;
  gpuMemGb?: number;
}

const props = withDefaults(defineProps<{
  spec?: HostSpec | null;
}>(), { spec: null });

/** 操作提示默认展开（与 Argus 一致） */
const tipsOpen = ref(true);

const cpuName = computed(() => props.spec?.cpuName?.trim() || "");

/** CPU 主读数：有型号给型号，没有就用真实核数兜底，不用空串冒充 */
const cpuValue = computed(() => cpuName.value || (props.spec?.cpuCores ? `${props.spec.cpuCores} 核` : "未采集"));

/** CPU 副行：型号缺失时说明原因，有型号时给核数/线程/基准频率 */
const cpuSub = computed(() => {
  const s = props.spec;
  const parts: string[] = [];
  if (cpuName.value) {
    if (s?.cpuCores) parts.push(`${s.cpuCores} 核`);
    if (s?.cpuThreads) parts.push(`${s.cpuThreads} 线程`);
    if (s?.cpuFreqGhz) parts.push(`基准 ${s.cpuFreqGhz} GHz`);
  } else {
    parts.push("型号未采集");
  }
  return parts.join(" · ");
});

const memTotal = computed(() => {
  const mb = props.spec?.memTotalMb;
  if (!mb) return "未采集";
  return mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${Math.round(mb)} MB`;
});

/** 内存副行：类型 · 速率 · 插槽占用；都没有时明说规格未采集 */
const memSub = computed(() => {
  const s = props.spec;
  const parts: string[] = [];
  if (s?.memType) parts.push(s.memType);
  if (s?.memSpeedMt) parts.push(`${s.memSpeedMt} MT/s`);
  if (s?.memSlotsTotal) parts.push(`已用插槽 ${s.memSlotsUsed ?? 0}/${s.memSlotsTotal}`);
  return parts.length ? parts.join(" · ") : "规格未采集";
});

/** 存储：最多取两块盘展示，其余用「+N」标注 */
const diskRows = computed(() => (props.spec?.disks ?? []).slice(0, 2));
const diskMore = computed(() => Math.max(0, (props.spec?.disks?.length ?? 0) - 2));

/** 网卡：取第一块有线网卡 */
const nic = computed(() => (props.spec?.nics ?? [])[0] ?? null);

const gpuSub = computed(() => {
  const gb = props.spec?.gpuMemGb;
  return gb ? `${gb} GB 专用显存` : "";
});
</script>

<template>
  <div class="hs">
    <header class="hs__head">
      <ReIcon name="Monitor" :size="16" />
      <strong>本机配置</strong>
    </header>

    <section class="hs__tips" :class="{ open: tipsOpen }">
      <button type="button" class="hs__tips-toggle" :aria-expanded="tipsOpen" @click="tipsOpen = !tipsOpen">
        <ReIcon name="InfoFilled" :size="13" />操作提示
        <ReIcon :name="tipsOpen ? 'ArrowUp' : 'ArrowDown'" :size="12" class="hs__tips-caret" />
      </button>
      <ul v-show="tipsOpen" class="hs__tips-body">
        <li>单击进程查看详细信息，再次单击取消选中。</li>
        <li>单击页面栏的图标可收起本面板。</li>
      </ul>
    </section>

    <ul class="hs__list">
      <li class="hs__item">
        <span class="hs__icon"><ReIcon name="Cpu" :size="16" /></span>
        <div class="hs__body">
          <span class="hs__label">处理器</span>
          <strong class="hs__value" :title="cpuValue">{{ cpuValue }}</strong>
          <small v-if="cpuSub" class="hs__sub">{{ cpuSub }}</small>
        </div>
      </li>

      <li class="hs__item">
        <span class="hs__icon"><ReIcon name="Coin" :size="16" /></span>
        <div class="hs__body">
          <span class="hs__label">内存</span>
          <strong class="hs__value">{{ memTotal }}</strong>
          <small v-if="memSub" class="hs__sub">{{ memSub }}</small>
        </div>
      </li>

      <li class="hs__item">
        <span class="hs__icon"><ReIcon name="Files" :size="16" /></span>
        <div class="hs__body">
          <span class="hs__label">存储</span>
          <template v-if="diskRows.length">
            <strong v-for="(d, i) in diskRows" :key="i" class="hs__value" :title="d.model">
              {{ d.model || "未采集型号" }}
            </strong>
            <small v-for="(d, i) in diskRows" :key="`s-${i}`" class="hs__sub">
              {{ [d.sizeGb ? `${d.sizeGb} GB` : "", d.type, d.volumes].filter(Boolean).join(" · ") || "规格未采集" }}
            </small>
            <small v-if="diskMore" class="hs__sub">另有 {{ diskMore }} 块磁盘</small>
          </template>
          <strong v-else class="hs__value">未采集</strong>
        </div>
      </li>

      <li class="hs__item">
        <span class="hs__icon"><ReIcon name="Connection" :size="16" /></span>
        <div class="hs__body">
          <span class="hs__label">以太网</span>
          <strong v-if="nic?.name" class="hs__value" :title="nic.name">{{ nic.name }}</strong>
          <strong v-else class="hs__value">未采集</strong>
          <small v-if="nic" class="hs__sub">
            {{ [nic.kind, nic.speed].filter(Boolean).join(" · ") || "链路速率未采集" }}
          </small>
        </div>
      </li>

      <li class="hs__item">
        <span class="hs__icon"><ReIcon name="Cpu" :size="16" /></span>
        <div class="hs__body">
          <span class="hs__label">显卡</span>
          <strong class="hs__value" :title="spec?.gpuModel">{{ spec?.gpuModel || "通道未提供" }}</strong>
          <small v-if="gpuSub" class="hs__sub">{{ gpuSub }}</small>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped lang="scss">
.hs {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-height: 0;
  height: 100%;
  padding: var(--space-2);
  overflow: auto;
  background: var(--bg-elevated);
}

.hs__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  color: var(--text-primary);
  font-size: var(--font-size-small);
}

.hs__tips {
  flex: none;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.hs__tips-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
  cursor: pointer;
}
.hs__tips-caret {
  margin-left: auto;
  color: var(--text-tertiary);
}
.hs__tips-body {
  list-style: none;
  margin: 0;
  padding: 0 var(--space-2) var(--space-2);
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
.hs__tips-body li::before {
  content: "· ";
}

.hs__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.hs__item {
  display: flex;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  min-width: 0;
  min-height: 48px;
  align-items: center;
}

.hs__icon {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--brand-600);
}

.hs__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.hs__label {
  font-size: 10.5px;
  color: var(--text-tertiary);
}

.hs__value {
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hs__sub {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
