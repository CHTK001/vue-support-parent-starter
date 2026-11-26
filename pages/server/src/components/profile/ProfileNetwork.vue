<script setup lang="ts">
/**
 * 网络分区 —— 网卡总览 + 原有配置入口。
 *
 * <p>设计意图：网卡本身需要「状态 / 属性 / 改 IPv4」这些 Windows 语义的操作，
 * 这套能力已在 {@code HostNetworkAdapters} 里实现完整，不该重写第二遍。
 * 因此这里只补一层「仪表」形态的总览卡（地址、MAC、速率、上下行），
 * 下方仍挂载原组件负责读写配置 —— 两者读同一份 rows，不会出现两套数据。</p>
 *
 * <p>字段来自 {@code NetworkInterfaceRowVO}：name / status / mac / ipv4 / ipv6 / mtu / speed。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed } from "vue";
import HostNetworkAdapters from "../HostNetworkAdapters.vue";
import ProfileSectionShell from "./ProfileSectionShell.vue";
import type { StripItem } from "./types";

interface Props {
  hostId: number;
  rows: Record<string, any>[];
  platform?: string;
  loading?: boolean;
  error?: string;
}

const props = withDefaults(defineProps<Props>(), {
  platform: "LINUX",
  loading: false,
  error: "",
});

const emit = defineEmits<{
  (e: "refresh"): void;
  (e: "applied"): void;
}>();

/** 网卡是否连接（Up） */
function isUp(r: Record<string, any>): boolean {
  const s = String(r.status ?? "").toLowerCase();
  if (/disconnect|disabled|down|未连接|禁用|断开/.test(s)) return false;
  return s.includes("up") || s.includes("connected") || s.includes("已连接");
}

/** 网卡类型：无线 / 回环 / 以太网，决定图标 */
function kindOf(r: Record<string, any>): "ethernet" | "wifi" | "loopback" {
  const text = `${r.name ?? ""} ${r.description ?? ""}`.toLowerCase();
  if (/wi-?fi|wlan|wireless|802\.11/.test(text)) return "wifi";
  if (/loopback|^\s*lo\b/.test(text)) return "loopback";
  return "ethernet";
}

/** 地址可能是逗号分隔的多地址，展示时拆开 */
function addresses(v: unknown): string[] {
  return String(v ?? "").split(/[,\s]+/).filter(Boolean);
}

const view = computed(() => props.rows.map(r => ({
  raw: r,
  up: isUp(r),
  kind: kindOf(r),
  v4: addresses(r.ipv4),
  v6: addresses(r.ipv6),
})));

/** 聚合条：网卡数、已连接、IPv4 数、主链路 */
const strip = computed<StripItem[]>(() => {
  const upCount = view.value.filter(v => v.up).length;
  const v4Count = view.value.filter(v => v.v4.length > 0).length;
  // 主链路：优先取第一块已连接的非回环网卡
  const primary = view.value.find(v => v.up && v.kind !== "loopback")
    ?? view.value.find(v => v.up);
  return [
    { label: "网卡", value: `${view.value.length} 块` },
    { label: "已连接", value: `${upCount} 块`, tone: upCount > 0 ? "ok" : "" },
    { label: "有 IPv4", value: `${v4Count} 块` },
    { label: "已连接接口", value: primary ? String(primary.raw.name ?? "—") : "—", sub: "首个非回环接口，非默认路由判定" },
  ];
});
</script>

<template>
  <ProfileSectionShell
    class="pfs--record"
    :strip="strip"
    :searchable="false"
    :loading="loading"
    :error="error"
    :has-rows="view.length > 0"
    empty-text="该主机未上报网卡信息"
    unit="块网卡"
    :total="view.length"
    @refresh="emit('refresh')"
  >
      <HostNetworkAdapters
        :host-id="hostId"
        :rows="rows"
        :platform="platform"
        @applied="emit('applied')"
      />
  </ProfileSectionShell>
</template>

