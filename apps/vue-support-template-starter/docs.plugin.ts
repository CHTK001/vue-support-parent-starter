/** 构建期读取公共组件契约；解析器和组件源码均不进入文档首屏。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContractReader } from './docs.extractor'
import type { Plugin } from 'vite'

const virtualId = 'virtual:re-component-docs'
const resolvedId = '\0' + virtualId
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const componentRoot = path.join(repo, 'packages/ui/src/components')
const installFile = path.join(repo, 'packages/ui/src/install.ts')
const listFile = path.join(repo, 'apps/vue-support-template-starter/src/uiAll.ts')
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

function sourceFile(name: string) {
  if (sourceOverrides[name]) return path.join(componentRoot, sourceOverrides[name])
  const entry = path.join(componentRoot, name, 'index.ts')
  if (fs.existsSync(entry)) {
    const implementation = read(entry).match(/(?:from\s*|import\s*\(?\s*)["'](\.\/[^"']+\.vue)["']/)?.[1]
    if (implementation) return path.resolve(path.dirname(entry), implementation)
  }
  const candidates = [`${name}/${name}.vue`, `${name}/index.vue`, `${name}/theme/default/${name}.vue`, `${name}/theme/koi/${name}.vue`, `${name}/${name}.ts`, `${name}/index.ts`]
  const file = candidates.map(candidate => path.join(componentRoot, candidate)).find(candidate => fs.existsSync(candidate))
  if (!file) throw new Error(`[template-component-docs] 找不到 ${name} 的公开实现`)
  return file
}

export function componentDocsPlugin(): Plugin {
  const watched = new Set<string>()
  return {
    name: 'template-component-docs',
    resolveId: id => id === virtualId ? resolvedId : undefined,
    load(id) {
      if (id !== resolvedId) return
      const watch = (file: string) => { watched.add(path.normalize(file)); this.addWatchFile(file) }
      ;[listFile, installFile, packageFile].forEach(watch)
      const names = [...read(listFile).matchAll(/"(Re\w+)"/g)].map(match => match[1])
      const installed = [...read(installFile).matchAll(/^\s*(Re\w+):\s*\(\)\s*=>\s*import\(/gm)].map(match => match[1])
      const missing = installed.filter(name => !names.includes(name))
      const extra = names.filter(name => !installed.includes(name))
      if (missing.length || extra.length || new Set(names).size !== names.length) {
        throw new Error(`[template-component-docs] 安装清单不一致：缺少 ${missing.join(', ') || '无'}；多余 ${extra.join(', ') || '无'}；重复 ${names.length - new Set(names).size}`)
      }
      const sources = names.map(sourceFile)
      const reader = createContractReader(repo, sources)
      const docs = names.map((name, index) => reader(name, sources[index]))
      reader.dependencies.forEach(watch)
      for (const file of sources) {
        const directory = path.dirname(file)
        for (const readme of [path.join(directory, 'readme.md'), path.join(directory, 'README.md')]) if (fs.existsSync(readme)) watch(readme)
      }
      for (const name of names) for (const filename of ['readme.md', 'README.md']) {
        const file = path.join(componentRoot, name, filename)
        if (fs.existsSync(file)) watch(file)
      }
      const entries = names.map((name, index) => {
        const exact = name === 'ReKit' ? path.join(componentRoot, name, 'index.ts') : sources[index]
        return `${JSON.stringify(name)}: () => import(${JSON.stringify(exact.replaceAll('\\', '/'))})`
      })
      return `export const components = {${entries.join(',')}}; export default ${JSON.stringify(docs)}`
    },
    handleHotUpdate(ctx) {
      const file = path.normalize(ctx.file)
      if (watched.has(file) || file.startsWith(componentRoot + path.sep) || file.endsWith(`${path.sep}docs.extractor.ts`)) {
        const module = ctx.server.moduleGraph.getModuleById(resolvedId)
        if (module) ctx.server.moduleGraph.invalidateModule(module)
        ctx.server.ws.send({ type: 'full-reload' })
      }
    },
  }
}
