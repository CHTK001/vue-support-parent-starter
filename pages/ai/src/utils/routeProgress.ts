/**
 * 路由级顶部加载条（NProgress）的按次暂停开关。
 *
 * 背景：pages/ai 的顶部加载条由 main.js 的路由守卫钩子驱动
 * （onBeforeEach → NProgress.start()），HTTP 侧的 loading:false 参数管不到它。
 * 插件市场左侧托盘（托盘点按 / 类目 / 状态筛选）都是站内轻切换，
 * 弹顶部条很突兀 —— 点击前调用 pauseRouteProgressOnce() 压掉本次导航的进度条。
 *
 * 语义：一次性消费。守卫 onBeforeEach 读取后立即复位；若本次 replace 被/vue-router 判为
 * 重复导航而取消（守卫钩子不会执行），由 setTimeout(0) 兜底复位，标志位不会泄漏到下一次导航。
 */

let paused = false

/** 暂停下一次路由导航的顶部加载条（一次性；被守卫消费或宏任务兜底复位） */
export function pauseRouteProgressOnce(): void {
  paused = true
  // 兜底：重复导航等守卫不执行的场景下，保证标志位必然复位
  setTimeout(() => {
    paused = false
  }, 0)
}

/** 路由守卫内部使用：读取并消费暂停标志（读后即清） */
export function consumeRouteProgressPause(): boolean {
  const value = paused
  paused = false
  return value
}
