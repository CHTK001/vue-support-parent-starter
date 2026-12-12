<script setup lang="ts">
/**
 * 串口助手（SerialBot UI 复刻）独立页。
 *
 * <p>页面本体由 {@code pages/server/public/serialbot/index.html} 提供：按
 * SerialBot 原版 {@code styles.css} 与 {@code App.tsx} 1:1 复刻的主窗口
 * （侧栏 / 连接条 / 标签 / 日志 / 命令列表 / 发送区 / 状态栏 / 审批弹窗）。
 * 用 iframe 隔离，避免这套 13px、暗色优先的样式污染 koi 主题与宿主布局。</p>
 *
 * <p>路由 {@code /serial-console} 带 {@code meta.standalone}，由服务管理页
 * 「串口助手」入口在新窗口打开。查询参数：
 * <ul>
 *   <li>{@code nodeId}：服务管理里的串口节点标识；</li>
 *   <li>{@code ws}：ComClient 的 WebSocket 地址（含管理端签发的短时票据）；</li>
 *   <li>{@code device}：状态栏显示名，缺省 COM。</li>
 * </ul>
 * 带 {@code ws} 时页面进入真实 ComClient 模式并清空演示日志；不带 {@code ws} 且
 * 不带 {@code nodeId} 时显示未绑定空态（生产口径，不再开演示假数据）；
 * 显式 {@code ?demo=1} 才保留设计预览。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();

const isBound = computed(() =>
  Boolean(route.query.ws || route.query.nodeId || route.query.demo));
const isDemo = computed(() => String(route.query.demo ?? '') === '1');

const src = computed(() => {
  const params = new URLSearchParams({ embed: '1' });
  for (const key of ['nodeId', 'ws', 'device']) {
    const value = route.query[key];
    if (typeof value === 'string' && value) params.set(key, value);
  }
  if (isDemo.value) params.set('demo', '1');
  return `/serialbot/index.html?${params.toString()}`;
});
</script>

<template>
  <div v-if="!isBound" class="sb-empty">
    <div class="sb-empty__card">
      <h1>未绑定串口节点</h1>
      <p>请先在服务管理中选择一个串口服务（com / com-proxy）后打开；
        无收到连接的不会显示演示数据。</p>
      <p class="sb-empty__hint">设计预览：追加 <code>?demo=1</code>（仅静态 UI）。</p>
    </div>
  </div>
  <iframe
    v-else
    class="sb-console"
    :src="src"
    title="串口助手（SerialBot UI 复刻）"
    referrerpolicy="no-referrer"
  />
</template>

<style scoped>
.sb-console {
  position: fixed;
  inset: 0;
  display: block;
  width: 100vw;
  height: 100vh;
  border: 0;
  background: #17191d;
}
.sb-empty {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: #17191d;
  color: #e3e6ea;
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
}
.sb-empty__card {
  max-width: 420px;
  padding: 24px 28px;
  border: 1px solid #2e333b;
  border-radius: 8px;
  background: #1e2126;
  line-height: 1.6;
}
.sb-empty__card h1 { font-size: 16px; margin: 0 0 8px; }
.sb-empty__card p { margin: 0 0 8px; color: #8b939e; }
.sb-empty__hint code { color: #5b9dff; }
</style>
