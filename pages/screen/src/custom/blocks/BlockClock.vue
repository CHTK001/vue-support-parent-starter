<!--
  BlockClock —— 时钟区块：本地实时日期 + 时间 + 星期。

  纯前端块，不接数据源；每秒走一次 setInterval，卸载时清理。
-->
<script setup lang="ts">
import { onUnmounted, ref } from "vue";

const now = ref(new Date());
const timer = window.setInterval(() => {
  now.value = new Date();
}, 1000);

onUnmounted(() => {
  clearInterval(timer);
});

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateText(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timeText(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
</script>

<template>
  <div class="bs-clock">
    <span class="bs-clock__time">{{ timeText(now) }}</span>
    <span class="bs-clock__date">{{ dateText(now) }} 星期{{ WEEKDAYS[now.getDay()] }}</span>
  </div>
</template>

<style scoped>
.bs-clock {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.bs-clock__time {
  font-size: 30px;
  line-height: 1.1;
  font-weight: 600;
  letter-spacing: 0.06em;
  font-variant-numeric: tabular-nums;
  color: #e8f4ff;
  text-shadow: 0 0 18px rgba(56, 189, 248, 0.45);
}

.bs-clock__date {
  font-size: 12px;
  letter-spacing: 0.12em;
  color: #7dd3fc;
}
</style>
