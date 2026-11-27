/** Vite 文档元数据：从公共组件的真实源码提取契约，不把源码解析器送进浏览器。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'
import type { Plugin } from 'vite'

const virtualId = 'virtual:re-component-docs'
const resolvedId = '\0' + virtualId
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const componentRoot = path.join(repo, 'packages/ui/src/components')
const read = (file: string) => fs.readFileSync(file, 'utf8')
const script = (file: string) => file.endsWith('.vue') ? parse(read(file)).descriptor.scriptSetup?.content || parse(read(file)).descriptor.script?.content || '' : read(file)
const sourceOf = (file: string) => ts.createSourceFile(file, script(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const textOf = (node: ts.Node): string => node.pos < 0 && ts.isIdentifier(node) ? node.text : node.getText().trim()
const unquote = (text: string) => text.replace(/^['"]|['"]$/g, '')
const commentOf = (node: ts.Node) => ts.getJSDocCommentsAndTags(node).map(item => typeof item.comment === 'string' ? item.comment : '').filter(Boolean).join(' ').replace(/<[^>]*>/g, '').trim()
const memberName = (node: ts.Node & { name?: ts.PropertyName }) => node.name ? unquote(textOf(node.name)) : ''

function resolveFile(from: string, relative: string) {
  if (!relative.startsWith('.')) return null
  const base = path.resolve(path.dirname(from), relative)
  return [base, base + '.ts', base + '.vue', path.join(base, 'index.ts')].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || null
}

/** 只跟踪相对类型声明；第三方继承另在文档提示透传，不猜测其全部 API。 */
function typeMembers(node: ts.TypeNode | undefined, file: string, seen = new Set<string>()): ts.TypeElement[] {
  if (!node) return []
  if (ts.isTypeLiteralNode(node)) return [...node.members]
  if (ts.isIntersectionTypeNode(node)) return node.types.flatMap(item => typeMembers(item, file, new Set(seen)))
  if (!ts.isTypeReferenceNode(node)) return []
  const name = textOf(node.typeName), key = file + ':' + name
  if (seen.has(key)) return []
  seen.add(key)
  const ast = sourceOf(file)
  for (const statement of ast.statements) {
    if (ts.isInterfaceDeclaration(statement) && statement.name.text === name) return [...statement.members]
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === name) return typeMembers(statement.type, file, seen)
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const bindings = statement.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) for (const item of bindings.elements) if (item.name.text === name) {
        const importedFile = resolveFile(file, statement.moduleSpecifier.text)
        if (importedFile) return typeMembers(ts.factory.createTypeReferenceNode(item.propertyName?.text || name), importedFile, seen)
      }
    }
  }
  return []
}

const sourceOverrides: Record<string, string> = { ReRouterTopology: 'ReChart/TopologyChart.vue', ReCharts: 'ReChart/ReChart.vue', ReTags: 'ReTabs/ReTabs.vue', ReIcon: 'ReIcon/theme/default/ReIcon.vue', ReDrawer: 'ReDrawer/theme/default/ReDrawer.vue', ReLoading: 'ReLoading/theme/koi/ReLoading.vue', ReRelationGraph: 'ReRelationGraph/internals/G6Graph.vue' }
function sourceFile(name: string) {
  if (sourceOverrides[name]) return path.join(componentRoot, sourceOverrides[name])
  // 以公开安装入口实际导入的实现为准；同目录旧同名 .vue 不代表当前公共组件。
  const entry = path.join(componentRoot, name, 'index.ts')
  if (fs.existsSync(entry)) {
    const vueImport = read(entry).match(/(?:from\s*|import\s*\(?\s*)["'](\.\/[^"']+\.vue)["']/)?.[1]
    if (vueImport) return path.resolve(path.dirname(entry), vueImport)
  }
  const candidates = [sourceOverrides[name], `${name}/${name}.vue`, `${name}/index.vue`, `${name}/theme/default/${name}.vue`, `${name}/theme/koi/${name}.vue`, `${name}/index.ts`].filter(Boolean)
  const found = candidates.map(file => path.join(componentRoot, file)).find(file => fs.existsSync(file))
  if (found?.endsWith('index.ts')) {
    const vueImport = read(found).match(/(?:from\s*|import\s*)["'](\.\/[^"']+\.vue)["']/)?.[1]
    if (vueImport) return path.resolve(path.dirname(found), vueImport)
  }
  return found
}

function metadata(name: string) {
  const file = sourceFile(name)
  if (!file) return { name, props: [], events: [], slots: [], source: '', note: '通过安装入口提供组合能力。' }
  const ast = sourceOf(file), defaults = new Map<string, string>()
  const props = new Map<string, { name: string; type: string; default: string | null; required: boolean; description: string; options: string[] }>()
  const events = new Map<string, { name: string; type: string; description: string }>()
  const slots = new Set<string>()
  function addProp(member: ts.TypeElement) {
    if (!ts.isPropertySignature(member) || !member.name) return
    const key = memberName(member), type = member.type ? textOf(member.type) : 'unknown'
    const literals = member.type && ts.isUnionTypeNode(member.type) ? member.type.types.filter(ts.isLiteralTypeNode).filter(item => ts.isStringLiteral(item.literal)).map(item => unquote(textOf(item.literal))) : []
    props.set(key, { name: key, type, default: defaults.get(key) ?? null, required: !member.questionToken, description: commentOf(member), options: literals })
  }
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = textOf(node.expression)
      if (callee === 'withDefaults' && node.arguments[1] && ts.isObjectLiteralExpression(node.arguments[1])) for (const item of node.arguments[1].properties) if (ts.isPropertyAssignment(item)) defaults.set(memberName(item), textOf(item.initializer))
      if (callee === 'defineProps') {
        typeMembers(node.typeArguments?.[0], file!).forEach(addProp)
        const runtime = node.arguments[0]
        if (runtime && ts.isObjectLiteralExpression(runtime)) for (const item of runtime.properties) if (ts.isPropertyAssignment(item)) {
          const key = memberName(item), value = item.initializer
          let type = textOf(value), initial: string | null = null, required = false
          if (ts.isObjectLiteralExpression(value)) for (const option of value.properties) if (ts.isPropertyAssignment(option)) {
            if (memberName(option) === 'type') type = textOf(option.initializer)
            if (memberName(option) === 'default') initial = textOf(option.initializer)
            if (memberName(option) === 'required') required = textOf(option.initializer) === 'true'
          }
          props.set(key, { name: key, type, default: initial, required, description: commentOf(item), options: [] })
        }
      }
      if (callee === 'defineModel') {
        const key = node.arguments[0] && ts.isStringLiteral(node.arguments[0]) ? node.arguments[0].text : 'modelValue'
        const options = node.arguments.find(ts.isObjectLiteralExpression)
        const initial = options?.properties.find(item => ts.isPropertyAssignment(item) && memberName(item) === 'default') as ts.PropertyAssignment | undefined
        props.set(key, { name: key, type: node.typeArguments?.[0] ? textOf(node.typeArguments[0]) : 'unknown', default: initial ? textOf(initial.initializer) : null, required: false, description: 'v-model 双向绑定值', options: [] })
        events.set(`update:${key}`, { name: `update:${key}`, type: props.get(key)!.type, description: '双向绑定更新' })
      }
      if (callee === 'defineEmits') for (const item of typeMembers(node.typeArguments?.[0], file!)) {
        if (ts.isCallSignatureDeclaration(item)) {
          const eventType = item.parameters[0]?.type
          const names = eventType && ts.isUnionTypeNode(eventType) ? eventType.types : eventType ? [eventType] : []
          for (const event of names) if (ts.isLiteralTypeNode(event) && ts.isStringLiteral(event.literal)) events.set(event.literal.text, { name: event.literal.text, type: item.parameters.slice(1).map(textOf).join(', ') || '无参数', description: commentOf(item) })
        } else if (ts.isPropertySignature(item)) events.set(memberName(item), { name: memberName(item), type: item.type ? textOf(item.type) : 'unknown', description: commentOf(item) })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  // 兼容少量仍使用 Options API 的公共组件（Cropper / Lazy）。
  function runtimeOptions(node: ts.Node) {
    if (ts.isPropertyAssignment(node) && memberName(node) === 'props' && ts.isObjectLiteralExpression(node.initializer)) {
      for (const item of node.initializer.properties) if (ts.isPropertyAssignment(item)) {
        const key = memberName(item), value = item.initializer
        let type = 'unknown', initial: string | null = null, required = false
        if (ts.isObjectLiteralExpression(value)) for (const option of value.properties) if (ts.isPropertyAssignment(option)) {
          if (memberName(option) === 'type') type = textOf(option.initializer)
          if (memberName(option) === 'default') initial = textOf(option.initializer)
          if (memberName(option) === 'required') required = textOf(option.initializer) === 'true'
        }
        props.set(key, { name: key, type, default: initial, required, description: commentOf(item), options: [] })
      }
    }
    ts.forEachChild(node, runtimeOptions)
  }
  if (!props.size && name !== 'ReKit') runtimeOptions(ast)
  for (const prop of props.values()) if (defaults.has(prop.name)) { prop.default = defaults.get(prop.name)!; prop.required = false }
  if (file.endsWith('.vue')) {
    const template = parse(read(file)).descriptor.template?.content || ''
    for (const match of template.matchAll(/<slot\b([^>]*?)(?:\/?>)/g)) {
      const staticName = match[1].match(/\bname=["']([^"']+)["']/)?.[1]
      slots.add(staticName || (/:name=/.test(match[1]) ? '动态插槽（透传）' : 'default'))
    }
  }
  if (name === 'ReRouterTopology' || name === 'ReChart' || name === 'ReCharts') for (const slot of ['header','footer','empty','column-title','node-icon','node','child','node-footer','edge','edge-label','courier','packet','legend']) slots.add(name === 'ReRouterTopology' ? slot : slot === 'node-icon' ? 'topology-icon' : `topology-${slot}`)
  const readme = [path.join(path.dirname(file), 'readme.md'), path.join(componentRoot, name, 'readme.md')].find(candidate => fs.existsSync(candidate))
  return { name, props: [...props.values()], events: [...events.values()], slots: [...slots], source: path.relative(repo, file).replaceAll('\\', '/'), readme: readme ? read(readme) : '', note: /\$attrs|v-bind="\$attrs"/.test(read(file)) ? '未列出的底层属性和监听按组件透传能力使用；这里只提取该公共实现实际声明的契约。' : '' }
}

export function componentDocsPlugin(): Plugin {
  return {
    name: 'template-component-docs',
    resolveId: id => id === virtualId ? resolvedId : undefined,
    load(id) {
      if (id !== resolvedId) return
      const listFile = path.join(repo, 'apps/vue-support-template-starter/src/uiAll.ts')
      this.addWatchFile(listFile)
      const names = [...read(listFile).matchAll(/"(Re\w+)"/g)].map(match => match[1])
      const entries = names.map(name => {
        const entry = name === 'ReRouterTopology' ? 'ReChart/topology/index.ts' : name === 'ReCharts' ? 'ReChart/charts.ts' : `${name}/index.ts`
        const exact = name !== 'ReKit' ? sourceFile(name) || path.join(componentRoot, entry) : path.join(componentRoot, entry)
        return `${JSON.stringify(name)}: () => import(${JSON.stringify(exact.replaceAll('\\', '/'))})`
      })
      return `export const components = {${entries.join(',')}}; export default ${JSON.stringify(names.map(name => { const file = sourceFile(name); if (file) this.addWatchFile(file); return metadata(name) }))}`
    },
    handleHotUpdate(ctx) {
      if (ctx.file.replaceAll('\\', '/').startsWith(componentRoot.replaceAll('\\', '/')) || ctx.file.replaceAll('\\', '/').endsWith('/src/uiAll.ts')) {
        const module = ctx.server.moduleGraph.getModuleById(resolvedId)
        if (module) ctx.server.moduleGraph.invalidateModule(module)
        ctx.server.ws.send({ type: 'full-reload' })
      }
    },
  }
}
