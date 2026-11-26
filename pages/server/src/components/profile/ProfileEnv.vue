<script setup lang="ts">
/**
 * 环境变量分区 —— 键值台账 + 复制 / 删除。
 *
 * <p>设计意图：变量名是等宽字体的定宽键，值是可能很长的路径串。用两列网格对齐后
 * 可以纵向扫读键名，值超出时单行省略、hover 看全文，不把行高撑乱。</p>
 *
 * <p>字段来自 {@code EnvVarVO}：name / value。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed } from "vue";
import HostRecordWorkspace from '../HostRecordWorkspace.vue';
import type { HostRecord } from '../HostRecordWorkspace.types';
import ProfileSectionShell from "./ProfileSectionShell.vue";
import type { StripItem } from "./types";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
  busyKey?: string;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
  busyKey: "",
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "refresh"): void;
  (e: "add"): void;
  (e: "remove", row: Record<string, any>): void;
  (e: "copy", text: string, label: string): void;
}>();

/** 聚合条：变量条数、最长值、含路径的条数 */
const strip = computed<StripItem[]>(() => {
  const rows = props.rows;
  let longest = 0;
  let paths = 0;
  for (const r of rows) {
    const len = String(r.value ?? "").length;
    if (len > longest) longest = len;
    if (/[\\/]/.test(String(r.value ?? ""))) paths += 1;
  }
  return [
    { label: "变量", value: `${rows.length} 条` },
    { label: "最长值", value: `${longest} 字符` },
    { label: "路径类", value: `${paths} 条`, sub: "含目录分隔符" },
    { label: "作用域", value: "系统级" },
  ];
});
const records = computed<HostRecord[]>(() => props.rows.map((r, index) => ({ key: `${r.name}-${index}`, title: String(r.name || '未命名变量'), subtitle: `${String(r.value ?? '').length} 字符`, icon: /[\\/]/.test(String(r.value ?? '')) ? 'FolderOpened' : 'Document', status: '系统级', raw: r,
  fields: [{ label: '变量名称', value: r.name, mono: true }, { label: '作用域', value: '系统级' }, { label: '完整变量值', value: r.value, mono: true }], note: '修改环境变量后，已运行的进程通常需要重新启动才能读取新值。',
})));
</script>

<template>
  <ProfileSectionShell
    class="pfs--record"
    :strip="strip"
    :keyword="keyword"
    keyword-placeholder="变量名 / 变量值"
    :loading="loading"
    :error="error"
    :has-rows="rows.length > 0"
    empty-text="该主机未上报环境变量"
    unit="条环境变量"
    :total="rows.length"
    @search="(kw: string) => emit('search', kw)"
    @commit="(kw: string) => emit('commit', kw)"
    @refresh="emit('refresh')"
  >
    <template #tools>
      <ReButton icon="Plus" layout="square" :show-text="false" title="新增变量" tip="新增变量" @click="emit('add')" />
    </template>

    <HostRecordWorkspace :records="records" label="环境变量"><template #actions="{ row }"><ReButton layout="square" icon="CopyDocument" :show-text="false" tip="复制变量值" aria-label="复制变量值" @click="emit('copy', String(row.value ?? ''), String(row.name ?? ''))" /><ReButton layout="square" type="danger" icon="Delete" :show-text="false" tip="删除变量" aria-label="删除变量" :loading="busyKey === `env-del-${row.name}`" :disabled="!!busyKey" @click="emit('remove', row)" /></template></HostRecordWorkspace>
  </ProfileSectionShell>
</template>

