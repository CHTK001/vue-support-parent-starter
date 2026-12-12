/**
 * @pages/generator 路由出口。
 *
 * <p>货架布局：「生成器」分组（`/generator`）下挂「SSH 密钥生成器」单叶子
 * （`/generator/ssh`）。深链页签仍走工具模式 hash（`#generate` 等），
 * 路由 meta 同步写入 `activeTab` 供菜单高亮；组名与叶子名刻意不撞车
 * （菜单完全由路由树推导，同名会连排两行，见 vue-support-parent-starter AGENTS.md）。</p>
 */
import type { RouteConfigsTable } from '@repo/core'

/** 生成器（SSH 密钥）路由，叶子在 /generator/ssh */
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

/** 供宿主一次性注册的完整工厂（与其它页面包同口径，见 @pages/speedtest）。 */
export function createGeneratorRoutes(): RouteConfigsTable[] {
  return sshGeneratorRoutes
}
