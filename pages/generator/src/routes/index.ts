/**
 * @pages/generator 路由出口。
 *
 * <p>注册机制对齐宿主（`turbo/app/src/createVueApp.ts` 的 `registerRoutesUnderLayout`）：
 * 仅带 `component`/`redirect` 的节点会被 `addRoute("layout", …)` 平铺注册，
 * 分组父节点走「只做菜单容器」。叶子必须用绝对路径（`/generator/ssh`）——
 * 相对路径写在 `children` 下会被 layout 拼错。本包货架：分组 `/generator`
 * （redirect 到叶子）+ 单叶子「SSH 密钥生成器」`/generator/ssh`。
 * 深链页签仍走工具模式 hash（`#generate` 等），见 `core/ssh/toolNavigation.ts`。</p>
 *
 * <p>组名「生成器」与叶子名「SSH 密钥生成器」刻意不撞车（菜单完全由路由树推导，
 * 同名会连排两行，见 vue-support-parent-starter AGENTS.md）。</p>
 */
import type { RouteConfigsTable } from '@repo/core'

/** 生成器分组 + SSH 密钥生成器叶子 */
export const sshGeneratorRoutes: RouteConfigsTable[] = [
  {
    path: '/generator',
    name: 'GeneratorGroup',
    redirect: '/generator/ssh',
    meta: {
      title: '生成器',
      icon: 'Key',
      showLink: true,
      keepAlive: true,
      isVisible: '1',
      rank: 18,
    },
    children: [
      {
        path: '/generator/ssh',
        name: 'SshKeyGenerator',
        component: () => import('../views/GeneratorCatalogView.vue'),
        meta: {
          title: 'SSH 密钥生成器',
          icon: 'Key',
          showLink: true,
          keepAlive: true,
          isVisible: '1',
          rank: 1,
        },
      },
    ],
  },
]

/** 供宿主一次性注册的完整工厂（与其它页面包同口径，见 @pages/docker）。 */
export function createGeneratorRoutes(): RouteConfigsTable[] {
  return sshGeneratorRoutes
}
