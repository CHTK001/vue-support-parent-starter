/**
 * 协同编辑轻量入口（edit.html）—— 只挂编辑/分享视图，不启动整壳。
 *
 * <p>新标签页打开协同文档时，整壳（布局、菜单、主题、路由表）要先启动完成，
 * 编辑视图才挂载；实测真实入口首开 75.7s（5MB 文本），瓶颈是整壳冷启动，
 * 不是编辑器本身。本入口用 single 模式只渲染编辑/分享视图，跳过
 * routes/widgets/命令面板/布局预热等整壳装配。</p>
 *
 * <p>鉴权沿用主应用的存储键：同源新标签页共享 localStorage，token 已存在时
 * filestorageApi 的请求头直接可用；未登录时视图内请求 401，由上层提示，
 * 不在此伪造登录态。主题沿用壳的 koi 安装（install 语义替换为默认自动解析），
 * 保证编辑器与主应用视觉一致。</p>
 *
 * <p>mode=single 时 mount 不等 router.isReady（见 createVueApp 注释），
 * 遮罩在双 rAF 后立即收起，首屏即见编辑视图加载态。</p>
 */
import { createContextApp } from "@repo/app";
import { defineComponent, h } from "vue";
import { createRouter, createWebHashHistory, RouterView, type RouteRecordRaw } from "vue-router";
// 静态 import 预取工具：首帧同步发出详情+hub+视图 chunk（延迟 import 会多等一跳）
import { bootCollabPrefetch } from "@pages/filesystem/src/utils/collabOpenPrefetch";

if (/^#?\/?(?:file-collabs\/)?(?:edit|share)\//.test(window.location.hash || "")) {
  bootCollabPrefetch();
}

const routes: RouteRecordRaw[] = [
  {
    path: "/file-collabs/edit/:id",
    name: "FileCollabEdit",
    // 懒加载：编辑页只拉编辑视图 chunk，不连带分享视图与 office 引擎
    component: () => import("@pages/filesystem/src/views/FileCollabEditView.vue"),
    meta: { title: "协同编辑", showLink: false, standalone: true },
  },
  {
    path: "/file-collabs/share/:id",
    name: "FileCollabShare",
    component: () => import("@pages/filesystem/src/views/FileCollabShareView.vue"),
    meta: { title: "协同分享", showLink: false, standalone: true },
  },
  {
    path: "/:pathMatch(.*)*",
    redirect: "/file-collabs/edit/unknown",
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
});

const EditRoot = defineComponent({
  name: "CollabEditRoot",
  setup() {
    return () => h(RouterView);
  },
});

await createContextApp({
  appName: "vue-support-monitor-starter",
  title: "协同编辑",
  mode: "single",
})
  .app(EditRoot)
  // 轻量预设：只装编辑/分享视图实际依赖，避免整壳四十余组件进首屏
  .ui({ preset: "collab-edit" })
  .use(router)
  .mount("#app");
