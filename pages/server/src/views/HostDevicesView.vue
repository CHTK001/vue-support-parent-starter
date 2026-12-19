<script setup lang="ts">
/**
 * 主机设备页 —— Argus 风格的「设备管理」独立视图（与进程 / 服务 / 连接页并列）。
 *
 * <p>数据来自后端 SPI `SystemInfoProvider.devices(host)`（`GET /ms/system/devices?hostId=`）：
 * Windows 走 `Win32_PnPEntity`（名称 / 厂商 / 服务 / 类 / 枚举器 / 安装时间），
 * POSIX 走 `lspci -nn`。字段缺失以「—」显示，不伪造。</p>
 *
 * <p>版式参考进程/服务页：按「枚举器」分组的可折叠树表（ROOT / SWD / PCI / USB / NET …），
 * 右键用 {@link ReContextMenu}，底栏读画像快照的系统读数。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReInput from '@repo/ui/re-input';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import { fetchDevices, type DeviceInfo } from '../api/hostRuntime';
import { fetchHostProfile, getHost } from '../api';
import { hostAssetsSse } from '../services/realtime';
import { copyText } from '../components/profile/useRowContextMenu';

const route = useRoute();
const hostId = computed<number>(() => Number(route.params.id) || Number(route.query.hostId) || 0);
const hostName = ref('');
const rows = ref<DeviceInfo[]>([]);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const keyword = ref('');
const collapsed = ref<Set<string>>(new Set());
const stats = ref<Record<string, any>>({});

const text = (v: unknown): string => String(v ?? '').trim() || '—';
const enumeratorOf = (d: DeviceInfo): string => String(d.enumerator ?? '').trim().toUpperCase() || '其他';

interface Group {
  key: string;
  items: DeviceInfo[];
}
const groups = computed<Group[]>(() => {
  const map = new Map<string, DeviceInfo[]>();
  for (const d of rows.value) {
    const k = enumeratorOf(d);
    const bucket = map.get(k);
    if (bucket) bucket.push(d);
    else map.set(k, [d]);
  }
  return [...map.entries()]
    .map(([key, items]) => ({ key, items }))
    .sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key));
});

const filteredGroups = computed<Group[]>(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return groups.value;
  return groups.value
    .map(g => ({
      key: g.key,
      items: g.items.filter(d => [d.name, d.manufacturer, d.service, d.deviceClass, d.enumerator, d.instanceId]
        .some(v => String(v ?? '').toLowerCase().includes(kw))),
    }))
    .filter(g => g.items.length > 0);
});

const totalVisible = computed(() => filteredGroups.value.reduce((acc, g) => acc + g.items.length, 0));

function toggleGroup(key: string): void {
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsed.value = next;
}
function expandAll(): void {
  collapsed.value = new Set();
}
function collapseAll(): void {
  collapsed.value = new Set(groups.value.map(g => g.key));
}

/* ---------------- 取数 ---------------- */

async function loadDevices(silent = false): Promise<void> {
  const id = hostId.value;
  if (!id) {
    error.value = '缺少主机标识';
    booted.value = true;
    return;
  }
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const list = await fetchDevices(id);
    rows.value = Array.isArray(list) ? list : [];
    booted.value = true;
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : '设备清单读取失败，请稍后重试';
    booted.value = true;
  } finally {
    loading.value = false;
  }
}

async function loadStats(): Promise<void> {
  const id = hostId.value;
  if (!id) return;
  try {
    const profile = await fetchHostProfile(id);
    const info = (profile?.info ?? {}) as Record<string, any>;
    const metrics = (profile?.metrics ?? {}) as Record<string, any>;
    const num = (v: unknown): number | null => {
      const n = Number(v);
      return v != null && Number.isFinite(n) && n > 0 ? n : null;
    };
    const cached = num(metrics.cachedBytes ?? info.cachedBytes);
    const pagefileMb = num(metrics.pagefileTotalMb ?? info.pagefileTotalMb);
    const up = num(info.uptimeSec ?? metrics.uptimeSec);
    stats.value = {
      threadCount: num(info.threadCount ?? metrics.threadCount),
      handleCount: num(info.handleCount ?? metrics.handleCount),
      cacheText: cached == null ? '—' : `${Math.round((cached / 1024 / 1024 / 1024) * 10) / 10} GB`,
      pagefileText: pagefileMb == null ? '—' : `${Math.round((pagefileMb / 1024) * 100) / 100} GB`,
      uptimeText: up == null ? '—' : (() => {
        const d = Math.floor(up / 86400);
        const h = Math.floor((up % 86400) / 3600);
        const m = Math.floor((up % 3600) / 60);
        return d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`;
      })(),
    };
  } catch {
    stats.value = {};
  }
}

async function loadHost(): Promise<void> {
  const id = hostId.value;
  if (!id) return;
  try {
    const r = await getHost(id);
    hostName.value = String((r as any)?.serverHostName ?? '');
  } catch { /* 名称取不到时标题回落为「主机 #id」 */ }
}

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ visible: boolean; x: number; y: number; target: DeviceInfo | null; group: Group | null }>({
  visible: false, x: 0, y: 0, target: null, group: null,
});

const menuItems = computed<ReContextMenuItem[]>(() => {
  const d = menu.value.target;
  const has = !!d;
  return [
    { label: '刷新设备清单', icon: 'Refresh', command: 'refresh' },
    { separator: true },
    { label: '复制名称', command: 'copy-name', disabled: !has || text(d?.name) === '—' },
    { label: '复制厂商', command: 'copy-manufacturer', disabled: !has || text(d?.manufacturer) === '—' },
    { label: '复制服务', command: 'copy-service', disabled: !has || text(d?.service) === '—' },
    { label: '复制设备类', command: 'copy-class', disabled: !has || text(d?.deviceClass) === '—' },
    { label: '复制枚举器', command: 'copy-enumerator', disabled: !has || text(d?.enumerator) === '—' },
    { label: '复制实例标识', command: 'copy-id', disabled: !has || text(d?.instanceId) === '—' },
    { separator: true },
    { label: '展开全部', command: 'expand-all' },
    { label: '折叠全部', command: 'collapse-all' },
  ];
});

function openMenu(ev: MouseEvent, target: DeviceInfo | null, group: Group | null): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, target, group };
}

function onMenuSelect(command: string): void {
  const d = menu.value.target;
  if (command === 'refresh') { void loadDevices(); void loadStats(); return; }
  if (command === 'expand-all') { expandAll(); return; }
  if (command === 'collapse-all') { collapseAll(); return; }
  if (!d || !command.startsWith('copy-')) return;
  const map: Record<string, string> = {
    'copy-name': String(d.name ?? ''),
    'copy-manufacturer': String(d.manufacturer ?? ''),
    'copy-service': String(d.service ?? ''),
    'copy-class': String(d.deviceClass ?? ''),
    'copy-enumerator': String(d.enumerator ?? ''),
    'copy-id': String(d.instanceId ?? ''),
  };
  const value = map[command] ?? '';
  if (!value) return;
  void copyText(value).then(ok => {
    if (ok) message.success('已复制');
    else message.warning('复制失败');
  });
}

let offSection: (() => void) | null = null;
onMounted(() => {
  void loadHost();
  void loadDevices();
  void loadStats();
  hostAssetsSse.open();
  offSection = hostAssetsSse.onHostSection(push => {
    if (push.hostId === hostId.value && push.section === 'processes') void loadDevices(true);
  });
});
onBeforeUnmount(() => {
  offSection?.();
  offSection = null;
});
watch(hostId, () => {
  void loadHost();
  void loadDevices();
  void loadStats();
});
</script>

<template>
  <div class="dv-page">
    <header class="dv-page__head">
      <h1 class="dv-page__title">{{ hostName || `主机 #${hostId}` }}</h1>
      <span class="dv-page__meta">设备</span>
    </header>

    <div class="dv-toolbar">
      <ReInput v-model="keyword" class="dv-search" placeholder="搜索名称 / 厂商 / 服务 / 类 / 枚举器" clearable aria-label="搜索设备" />
      <span class="dv-toolbar__count">{{ totalVisible }} 个设备 · {{ filteredGroups.length }} 类枚举器</span>
      <span class="dv-toolbar__spacer" />
      <ReButton layout="square" icon="Expand" tip="展开全部" aria-label="展开全部" @click="expandAll" />
      <ReButton layout="square" icon="Fold" tip="折叠全部" aria-label="折叠全部" @click="collapseAll" />
      <ReButton layout="square" icon="Refresh" tip="刷新" aria-label="刷新" :loading="loading" @click="loadDevices()" />
    </div>

    <div v-if="error && !rows.length" class="dv-error">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" @click="loadDevices()">重试</ReButton>
    </div>

    <div class="dv-table" role="table" aria-label="设备清单">
      <div class="dv-tr dv-tr--head" role="row">
        <span class="c-name">名称</span>
        <span class="c-manu">厂商</span>
        <span class="c-svc">服务</span>
        <span class="c-cls">类</span>
        <span class="c-enum">枚举器</span>
        <span class="c-inst">安装时间</span>
      </div>

      <div v-if="!booted" class="dv-empty">正在读取设备清单…</div>
      <div v-else-if="!rows.length" class="dv-empty">当前主机没有返回设备记录</div>
      <div v-else-if="!filteredGroups.length" class="dv-empty">没有匹配的设备</div>

      <template v-else>
        <template v-for="g in filteredGroups" :key="g.key">
          <div class="dv-tr dv-tr--group" role="row" @contextmenu.prevent="openMenu($event, null, g)" @click="toggleGroup(g.key)">
            <span class="c-name">
              <i class="dv-caret" :class="{ open: !collapsed.has(g.key) }"></i>
              <b>{{ g.key }}</b>
              <span class="dv-count">{{ g.items.length }}</span>
            </span>
            <span class="c-manu"></span>
            <span class="c-svc"></span>
            <span class="c-cls"></span>
            <span class="c-enum">{{ g.key }}</span>
            <span class="c-inst"></span>
          </div>
          <template v-if="!collapsed.has(g.key)">
            <div
              v-for="(d, i) in g.items"
              :key="`${g.key}-${d.instanceId || i}`"
              class="dv-tr dv-tr--row"
              role="row"
              @contextmenu.prevent="openMenu($event, d, g)"
            >
              <span class="c-name">
                <i class="dv-indent"></i>
                <i class="dv-dot" :class="{ bad: String(d.status ?? '').toUpperCase() === 'ERROR' }" aria-hidden="true"></i>
                <span class="dv-name" :title="text(d.name)">{{ text(d.name) }}</span>
              </span>
              <span class="c-manu" :title="text(d.manufacturer)">{{ text(d.manufacturer) }}</span>
              <span class="c-svc" :title="text(d.service)">{{ text(d.service) }}</span>
              <span class="c-cls" :title="text(d.deviceClass)">{{ text(d.deviceClass) }}</span>
              <span class="c-enum" :title="text(d.enumerator)">{{ text(d.enumerator) }}</span>
              <span class="c-inst" :title="text(d.installed)">{{ text(d.installed) }}</span>
            </div>
          </template>
        </template>
      </template>
    </div>

    <footer class="dv-foot">
      <span class="dv-foot__ver">v12.0.0</span>
      <span>线程 {{ stats.threadCount != null ? Number(stats.threadCount).toLocaleString() : '—' }}</span>
      <span>句柄 {{ stats.handleCount != null ? Number(stats.handleCount).toLocaleString() : '—' }}</span>
      <span>缓存 {{ stats.cacheText || '—' }}</span>
      <span>分页缓冲池 {{ stats.pagefileText || '—' }}</span>
      <span>已运行 {{ stats.uptimeText || '—' }}</span>
    </footer>

    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="220"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />
  </div>
</template>

<style scoped lang="scss">
.dv-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 16px;
  gap: 12px;
  background: var(--argus-window-bg);
  color: var(--argus-ink);
}
.dv-page__head { flex: 0 0 auto; display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.dv-page__title { margin: 0; font-size: 26px; font-weight: 600; line-height: 1.1; }
.dv-page__meta { font-size: 15px; color: var(--argus-ink-2); }

.dv-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.dv-search { flex: 0 1 320px; min-width: 220px; }
.dv-toolbar__count { font-size: 12px; color: var(--argus-ink-3); }
.dv-toolbar__spacer { flex: 1 1 auto; }

.dv-error {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 8px 12px; border: 1px solid var(--argus-stroke); border-radius: 8px;
  background: var(--argus-layer); color: var(--argus-danger); font-size: 12px;
}

.dv-table {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--argus-stroke);
  border-radius: 10px;
  background: var(--argus-window-bg);
}
.dv-tr {
  display: grid;
  grid-template-columns: minmax(260px, 2.2fr) minmax(120px, 1.1fr) minmax(90px, 0.8fr) minmax(100px, 0.9fr) 84px 140px;
  min-width: 900px;
  align-items: center;
  height: 30px;
  padding: 0 12px;
  border-bottom: 1px solid var(--argus-stroke);
  font-size: 12px;
  white-space: nowrap;
}
.dv-tr > span { overflow: hidden; text-overflow: ellipsis; color: var(--argus-ink); }
.dv-tr > .c-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dv-tr--head {
  position: sticky; top: 0; z-index: 2;
  height: 32px;
  color: var(--argus-ink-3);
  background: var(--argus-layer);
  font-size: 11px;
  border-bottom: 1px solid var(--argus-stroke-strong);
}
.dv-tr--head > span { color: var(--argus-ink-3); }
.dv-tr--group { cursor: pointer; font-weight: 600; background: var(--argus-layer); }
.dv-tr--group:hover, .dv-tr--row:hover { background: var(--argus-hover); }
.dv-count { color: var(--argus-ink-3); font-weight: 400; font-size: 11px; }
.dv-caret {
  width: 0; height: 0; flex: 0 0 auto;
  border-left: 4px solid var(--argus-ink-3);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform .12s;
}
.dv-caret.open { transform: rotate(90deg); }
.dv-indent { display: inline-block; width: 22px; flex: 0 0 auto; }
.dv-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--argus-net); }
.dv-dot.bad { background: var(--argus-danger); }
.dv-name { overflow: hidden; text-overflow: ellipsis; }
.dv-empty { padding: 28px; color: var(--argus-ink-3); font-size: 12px; }

.dv-foot {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 18px;
  height: 30px;
  padding: 0 4px;
  border-top: 1px solid var(--argus-stroke);
  color: var(--argus-ink-2);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
}
.dv-foot__ver { color: var(--argus-ink-3); }
</style>
