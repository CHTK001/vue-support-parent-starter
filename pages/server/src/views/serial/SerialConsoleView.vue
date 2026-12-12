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
 *   <li>{@code ws}：ComClient 的 WebSocket 地址（ComProxyServer / ComServer）；</li>
 *   <li>{@code device}：状态栏显示名，缺省 COM。</li>
 * </ul>
 * 带 {@code ws} 时页面进入真实 ComClient 模式并清空演示日志；不带时保留
 * 设计预览数据。当前后端 ComProxyServer/ComAgent 尚未实现。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();

const src = computed(() => {
  const params = new URLSearchParams({ embed: '1' });
  for (const key of ['nodeId', 'ws', 'device']) {
    const value = route.query[key];
    if (typeof value === 'string' && value) params.set(key, value);
  }
  return `/serialbot/index.html?${params.toString()}`;
});
</script>

<template>
  <iframe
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
</style>
