/**
 * 文档预览的组件解析入口。
 *
 * <p>文档页与分组示例页按「组件名」渲染示例节点（{@code DemoNode.name}），这里把它解析成
 * Vue 可渲染的东西：</p>
 *
 * <ul>
 *   <li>小写标签名（{@code div} / {@code span} / {@code p} / {@code button} / {@code label} /
 *       {@code input}）原样返回字符串，渲染函数直接当原生标签用。</li>
 *   <li>ReKit 组合件（{@code ReFormItem} / {@code ReRadioGroup} 等）从 {@code @repo/ui/re-kit}
 *       取真实组件——它们没有独立安装入口，也就没有按需加载项。</li>
 *   <li>其余 {@code Re*} 走文档虚拟模块 {@code virtual:re-component-docs} 的 {@code components}
 *       按需加载，外面套 {@code defineAsyncComponent} 并缓存，避免每次渲染重新建组件定义。</li>
 *   <li>未登记的名字返回一个只渲染占位文案的降级组件——不伪造组件、也不让 {@code h(null)}
 *       在渲染函数里抛错拖垮整页。</li>
 * </ul>
 */
import { defineAsyncComponent, defineComponent, h, type Component } from 'vue'
import { components } from 'virtual:re-component-docs'
import { kitComponents } from './views/docs/drafts'

/** 草稿里允许出现的原生标签（与 catalog 的 renderChild 正则同一集合）。 */
const NATIVE_TAGS = new Set(['div', 'span', 'p', 'button', 'label', 'input'])

/** 未登记组件的降级渲染：只说明「取不到」，不冒充真实组件。 */
function fallback(name: string): Component {
  return defineComponent({
    name: 'TplMissingComponent',
    setup() {
      return () => h('span', { class: 'tpl-missing-component' }, `组件 ${name} 未登记安装入口`)
    },
  })
}

const cache = new Map<string, Component | string>()

/**
 * 按组件名取可渲染目标。
 *
 * @param name 组件名（{@code ReButton} / {@code ReFormItem}）或原生标签名（{@code div}）
 */
export function previewComponent(name: string): Component | string {
  if (!name) return fallback(name)
  const cached = cache.get(name)
  if (cached !== undefined) return cached

  let resolved: Component | string
  if (NATIVE_TAGS.has(name)) {
    resolved = name
  } else if (name in kitComponents) {
    resolved = kitComponents[name] as Component
  } else if (components[name]) {
    const load = components[name]
    resolved = defineAsyncComponent(async () => (await load()).default)
  } else {
    resolved = fallback(name)
  }
  cache.set(name, resolved)
  return resolved
}
