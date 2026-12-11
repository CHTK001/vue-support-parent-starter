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
 * 「串口助手」入口在新窗口打开；当前是 UI 复刻演示态，未接真实串口后端。</p>
 *
 * @author CH
 * @since 4.0.0
 */
/** 静态页地址（pages/server/public 由 servePagePublic 挂到 URL 根）。 */
const src = '/serialbot/index.html?embed=1';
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
