/** 构建期读取公共组件契约；解析器和组件源码均不进入文档首屏。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContractReader } from './docs.extractor'
import type { Plugin } from 'vite'

const virtualId = 'virtual:re-component-docs'
const resolvedId = '\0' + virtualId
const metaVirtualPrefix = 'virtual:re-component-meta:'
const resolvedMetaPrefix = '\0' + metaVirtualPrefix
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const componentRoot = path.join(repo, 'packages/ui/src/components')
const installFile = path.join(repo, 'packages/ui/src/install.ts')
const packageFile = path.join(repo, 'packages/ui/package.json')
const read = (file: string) => fs.readFileSync(file, 'utf8')
const sourceOverrides: Record<string, string> = {
  ReRouterTopology: 'ReChart/TopologyChart.vue', ReCharts: 'ReChart/ReChart.vue',
  // ReTags 是独立的叠放图标标签实现（同时兼容旧工作区页签契约），不是 ReTabs 别名。
  ReTags: 'ReTags/ReTags.vue', ReIcon: 'ReIcon/theme/default/ReIcon.vue',
  // Dialog/Drawer 在文档页默认演示 koi 窗口壳：这两个组件的主题装配走 getConfig，
  // 文档站按源码直取实现文件，不指定就会落到 default 主题的 el/modern 版本。
  ReDialog: 'ReDialog/theme/koi/ReDialog.vue',
  ReDrawer: 'ReDrawer/theme/koi/ReDrawer.vue', ReLoading: 'ReLoading/theme/koi/ReLoading.vue',
  ReRelationGraph: 'ReRelationGraph/internals/GraphCore.vue',
  // ReLayoutTags 是 install.ts 里指向 ReLayoutTabs 的别名（同一个实现两套命名），没有独立目录；
  // 文档契约按别名登记时直接取 ReLayoutTabs 的实现文件。
  ReLayoutTags: 'ReLayoutTabs/ReLayoutTabs.vue',
}

function sourceFile(name: string): string | null {
  if (sourceOverrides[name]) {
    const override = path.join(componentRoot, sourceOverrides[name])
    return fs.existsSync(override) ? override : null
  }
  const entry = path.join(componentRoot, name, 'index.ts')
  if (fs.existsSync(entry)) {
    const implementation = read(entry).match(/(?:from\s*|import\s*\(?\s*)["'](\.\/[^"']+\.vue)["']/)?.[1]
    if (implementation) {
      const resolved = path.resolve(path.dirname(entry), implementation)
      // 入口声明了实现文件却不存在 → 这个组件当前是坏的（其它会话删改中），
      // 直接判为不可用；不要回落到 index.ts，否则浏览器端动态导入一样会 500。
      return fs.existsSync(resolved) ? resolved : null
    }
  }
  const candidates = [`${name}/${name}.vue`, `${name}/index.vue`, `${name}/theme/default/${name}.vue`, `${name}/theme/koi/${name}.vue`, `${name}/${name}.ts`, `${name}/index.ts`]
  const file = candidates.map(candidate => path.join(componentRoot, candidate)).find(candidate => fs.existsSync(candidate))
  // 实现文件被删除 / 改名（其它会话在途）时返回 null 由调用方跳过：
  // 单个组件缺失不该让整个文档站 500，跳过并打印清单即可。
  return file ?? null
}

function isMetaRequest(id: string): boolean {
  return id === resolvedId || id.startsWith(resolvedMetaPrefix)
}
function metaName(id: string): string {
  return id.startsWith(resolvedMetaPrefix) ? id.slice(resolvedMetaPrefix.length) : ''
}

export function componentDocsPlugin(): Plugin {
  const watched = new Set<string>()
  let cachedDocs: ReturnType<ReturnType<typeof createContractReader>>[] | undefined
  let cachedUsable: Array<{ name: string; file: string }> | undefined
  return {
    name: 'template-component-docs',
    resolveId(id) {
      if (id === virtualId) return resolvedId
      if (id.startsWith(metaVirtualPrefix)) return resolvedMetaPrefix + id.slice(metaVirtualPrefix.length)
      return undefined
    },
    load(id) {
      if (!isMetaRequest(id)) return
      const requestedMeta = metaName(id)

      const watch = (file: string) => { watched.add(path.normalize(file)); this.addWatchFile(file) }
      ;[installFile, packageFile].forEach(watch)
      // 缓存：同一份契约在一次构建内只解析一次（索引与各组件 meta 共用同一份 reader 结果）
      if (!cachedDocs || !cachedUsable) {
        // 单一来源：组件清单只认 install.ts 的 componentLoaders，避免「两份清单」永远不同步
        const names = [...read(installFile).matchAll(/^\s*(Re\w+):\s*\(\)\s*=>\s*import\(/gm)].map(match => match[1])
        if (new Set(names).size !== names.length) {
          throw new Error(`[template-component-docs] install.ts 出现重复组件：${names.filter((name, index) => names.indexOf(name) !== index).join(', ')}`)
        }
        const resolved = names.map((name) => ({ name, file: sourceFile(name) }))
        const skipped = resolved.filter((item) => !item.file).map((item) => item.name)
        if (skipped.length) {
          // 其它会话删改实现文件时跳过该组件，不让整站 500（只在终端提示）
          this.warn(`[template-component-docs] 跳过缺少实现文件的组件：${skipped.join(', ')}`)
        }
        cachedUsable = resolved.filter((item): item is { name: string; file: string } => !!item.file)
        const sources = cachedUsable.map((item) => item.file)
        const reader = createContractReader(repo, sources)
        cachedDocs = cachedUsable.map((item, index) => reader(item.name, sources[index]))
        reader.dependencies.forEach(watch)
        for (const file of sources) {
          const directory = path.dirname(file)
          for (const readme of [path.join(directory, 'readme.md'), path.join(directory, 'README.md')]) if (fs.existsSync(readme)) watch(readme)
        }
        for (const item of cachedUsable) for (const filename of ['readme.md', 'README.md']) {
          const file = path.join(componentRoot, item.name, filename)
          if (fs.existsSync(file)) watch(file)
        }
      }

      const usable = cachedUsable
      const docs = cachedDocs
      const sources = usable.map((item) => item.file)

      if (requestedMeta) {
        const meta = docs.find((item) => item.name === requestedMeta)
        return meta ? `export default ${JSON.stringify(meta)}` : undefined
      }

      const entries = usable.map((item, index) => {
        const exact = item.name === 'ReKit' ? path.join(componentRoot, item.name, 'index.ts') : sources[index]
        return `${JSON.stringify(item.name)}: () => import(${JSON.stringify(exact.replaceAll('\\', '/'))})`
      })
      // 性能：目录索引只含轻量字段（名称/来源/计数），完整契约（props/events/slots/
      // methods/structures/readme）按组件拆成独立懒加载模块（virtual:re-component-meta:名称），
      // 只有选中组件才拉取自己的那一份，不再把上百组件的全部契约序列化进首屏必拉的一份 JS。
      const indexDocs = docs.map((item) => ({
        name: item.name,
        source: item.source,
        note: item.note,
        props: item.props.length,
        events: item.events.length,
        slots: item.slots,
        slotCount: item.slotDetails.length,
        methods: item.methods.length,
        structures: item.structures.length,
        passthrough: item.passthrough,
      }))
      const metaLoaders = usable.map((item) => `  ${JSON.stringify(item.name)}: () => import(${JSON.stringify(metaVirtualPrefix + item.name)}).then(m => m.default)`)
      return `export const components = {${entries.join(',')}};\n`
        + `export const componentIndex = ${JSON.stringify(indexDocs)};\n`
        + `export const loadMeta = (name) => { const loaders = {\n${metaLoaders.join(',\n')}\n}; const loader = loaders[name]; return loader ? loader() : Promise.resolve(undefined) };\n`
        + `export default ${JSON.stringify(indexDocs)}`
    },
    handleHotUpdate(ctx) {
      const file = path.normalize(ctx.file)
      if (watched.has(file) || file.startsWith(componentRoot + path.sep) || file.endsWith(`${path.sep}docs.extractor.ts`)) {
        cachedDocs = undefined
        cachedUsable = undefined
        // 索引模块与按组件拆分的 meta 模块都要失效，否则 dev 下会继续拿到旧契约
        for (const mod of ctx.server.moduleGraph.idToModuleMap.values()) {
          if (isMetaRequest(mod.id ?? '')) ctx.server.moduleGraph.invalidateModule(mod)
        }
        ctx.server.ws.send({ type: 'full-reload' })
      }
    },
  }
}
