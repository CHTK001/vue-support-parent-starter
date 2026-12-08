/** 构建期契约读取器。仅分析源码，不导入或执行组件的运行时代码。 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'
import type { DocMeta, DocProp, DocOption, DocSlot, DocMethod, DocStructure } from './src/views/docs/types'

const text = (node: ts.Node) => node.getText().trim()
const nameOf = (node: { name?: ts.PropertyName | ts.BindingName }) => node.name ? text(node.name).replace(/^["']|["']$/g, '') : ''
const formatFlags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope

export function createContractReader(repo: string, files: string[]) {
  const virtual = new Map<string, string>()
  const actual = (file: string) => path.normalize(file.replace(/\.__docs\.ts$/, ''))
  const virtualPath = (file: string) => file.endsWith('.vue') ? file + '.__docs.ts' : file
  const scripts = (file: string) => {
    if (!file.endsWith('.vue')) return fs.readFileSync(file, 'utf8')
    const content = fs.readFileSync(file, 'utf8')
    const { descriptor } = parse(content)
    let result = content.replace(/[^\r\n]/g, ' ')
    for (const block of [descriptor.script, descriptor.scriptSetup]) if (block) result = result.slice(0, block.loc.start.offset) + block.content + result.slice(block.loc.end.offset)
    return result + '\nexport {}'
  }
  for (const file of files) virtual.set(virtualPath(file), scripts(file))
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true,
    strict: true, noEmit: true, types: [], allowSyntheticDefaultImports: true,
    baseUrl: repo, paths: { '@repo/ui/*': ['packages/ui/src/components/*'] },
  }
  const host = ts.createCompilerHost(options)
  const originalGet = host.getSourceFile.bind(host)
  host.getSourceFile = (file, version, onError, fresh) => virtual.has(path.normalize(file))
    ? ts.createSourceFile(file, virtual.get(path.normalize(file))!, version, true, ts.ScriptKind.TS)
    : originalGet(file, version, onError, fresh)
  const macroFile = path.join(repo, '__component_docs_macros__.d.ts')
  virtual.set(macroFile, ['defineProps', 'defineEmits', 'defineExpose', 'defineSlots', 'defineModel', 'withDefaults'].map(name => `declare const ${name}: typeof import('vue')['${name}'];`).join('\n'))
  host.resolveModuleNames = (names, containing) => names.map(name => {
    // 宿主应用的路由和业务装配不参与 API 类型展开，避免把整站模块图拉进构建期分析。
    if (name.startsWith('@repo/') && !name.startsWith('@repo/ui/')) return undefined
    if (name.endsWith('.vue')) {
      const file = path.resolve(path.dirname(actual(containing)), name)
      if (!virtual.has(virtualPath(file)) && fs.existsSync(file)) virtual.set(virtualPath(file), scripts(file))
      if (virtual.has(virtualPath(file))) return { resolvedFileName: virtualPath(file), extension: ts.Extension.Ts }
      return undefined
    }
    return ts.resolveModuleName(name, containing, options, ts.sys).resolvedModule
  })
  const program = ts.createProgram([...files.map(virtualPath), macroFile], options, host)
  const checker = program.getTypeChecker()
  const source = (node?: ts.Node) => {
    if (!node) return ''
    const file = actual(node.getSourceFile().fileName)
    const relative = path.relative(repo, file).replaceAll('\\', '/')
    // 继承自 node_modules 的声明（如 Element Plus 的 Props）只保留包内路径，避免长串相对路径挤满表格。
    const inModules = relative.lastIndexOf('node_modules/')
    const readable = inModules >= 0
      ? relative.slice(inModules + 'node_modules/'.length)
      : relative
    return `${readable}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  }
  const cleanDocumentation = (value: string) => value
    // TS/JSDoc 链接标记在两种取文档方式下写法不同（{@link x} 与已剥掉的 x），
    // 先统一成纯文本，重复段落才能被识别为同一句。
    .replace(/\{@(?:link|linkcode|linkplain)\s+([^}|]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/\{@(?:code|literal)\s+([^}]+)\}/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  /**
   * 合并多段说明：JSDoc 正文、@remarks 与 symbol 文档常常是同一句话，
   * 直接拼接会重复。这里去空白、去掉已被包含的片段、用更完整的片段替换其子集。
   */
  const mergeParts = (values: string[]) => {
    const collected: string[] = []
    for (const value of values.map(item => cleanDocumentation(item)).filter(Boolean)) {
      if (collected.some(existing => existing.includes(value))) continue
      const subset = collected.findIndex(existing => value.includes(existing))
      if (subset >= 0) collected.splice(subset, 1)
      collected.push(value)
    }
    return collected.join(' ')
  }
  const commentText = (value: string | readonly ts.JSDocComment[] | undefined) => {
    if (!value) return ''
    if (typeof value === 'string') return value
    return value.map(item => 'text' in item ? item.text : item.getText()).join('')
  }
  const comment = (node?: ts.Node) => {
    if (!node) return ''
    const parts = ts.getJSDocCommentsAndTags(node).flatMap(item => {
      if (ts.isJSDoc(item)) return [commentText(item.comment)]
      const tag = item.tagName.text.toLowerCase()
      // @description/@remarks are used by Element Plus declarations. Keep
      // meaningful tags but do not turn @default or @type metadata into
      // user-facing parameter descriptions.
      if (tag === 'deprecated') return [commentText(item.comment) ? `已废弃：${commentText(item.comment)}` : '已废弃']
      return ['description', 'desc', 'remarks', 'detail', 'summary', 'returns', 'return'].includes(tag)
        ? [commentText(item.comment)]
        : []
    })
    return mergeParts(parts)
  }
  const docs = (symbol?: ts.Symbol, declaration?: ts.Node) => {
    // symbol 文档已是完整 JSDoc（链接会渲染成名字）；与声明节点正文拼接会得到两份措辞不同的副本。
    const symbolText = cleanDocumentation(symbol ? ts.displayPartsToString(symbol.getDocumentationComment(checker)) : '')
    return symbolText || comment(declaration)
  }
  const documented = (symbol?: ts.Symbol, declaration?: ts.Node) => docs(symbol, declaration)
  const typeText = (type: ts.Type, node?: ts.Node) => checker.typeToString(type, node, formatFlags)
  const getType = (symbol: ts.Symbol, node: ts.Node) => checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration || symbol.declarations?.[0] || node)
  const symbolOf = (node: ts.Node) => {
    const value = checker.getSymbolAtLocation(node)
    return value && value.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(value) : value
  }
  function resolve(node: ts.Node, seen = new Set<ts.Node>()): ts.Node {
    if (seen.has(node)) return node
    seen.add(node)
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return resolve(node.expression, seen)
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      const symbol = symbolOf(ts.isPropertyAccessExpression(node) ? node.name : node)
      const declaration = symbol?.valueDeclaration || symbol?.declarations?.[0]
      if (declaration && ts.isVariableDeclaration(declaration)) return declaration.initializer ? resolve(declaration.initializer, seen) : declaration.type || node
      if (declaration && ts.isPropertyAssignment(declaration)) return resolve(declaration.initializer, seen)
    }
    if (ts.isCallExpression(node) && /(?:buildProps|defineProps|Object\.freeze)$/.test(text(node.expression)) && node.arguments[0]) return resolve(node.arguments[0], seen)
    return node
  }
  function entries(node: ts.Node): Array<{name: string; value: ts.Node; node: ts.Node}> {
    const resolved = resolve(node)
    if (ts.isArrayLiteralExpression(resolved)) return []
    if (ts.isObjectLiteralExpression(resolved)) return resolved.properties.flatMap(item => {
      if (ts.isSpreadAssignment(item)) return entries(item.expression)
      if (ts.isPropertyAssignment(item)) return [{ name: nameOf(item), value: item.initializer, node: item }]
      if (ts.isShorthandPropertyAssignment(item)) return [{ name: nameOf(item), value: item.name, node: item }]
      if (ts.isMethodDeclaration(item)) return [{ name: nameOf(item), value: item, node: item }]
      return []
    })
    if (ts.isTypeLiteralNode(resolved)) return resolved.members.flatMap(item => ts.isPropertySignature(item) && item.type ? [{ name: nameOf(item), value: item.type, node: item }] : [])
    return checker.getPropertiesOfType(checker.getTypeAtLocation(resolved)).flatMap(symbol => {
      const declaration = symbol.valueDeclaration || symbol.declarations?.[0]
      if (declaration && ts.isPropertySignature(declaration) && declaration.type) return [{ name: symbol.name, value: declaration.type, node: declaration }]
      return []
    })
  }
  function literalOptions(type: ts.Type): DocOption[] {
    const parts = type.isUnion() ? type.types : [type]
    if (parts.some(part => !(part.isLiteral() || part.flags & (ts.TypeFlags.BooleanLiteral | ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Never)))) return []
    return parts.flatMap<DocOption>(part => {
      if (part.isStringLiteral() || part.isNumberLiteral()) return [{ value: part.value, label: String(part.value) }]
      if (part.flags & ts.TypeFlags.BooleanLiteral) return [{ value: typeText(part) === 'true', label: typeText(part) }]
      return []
    })
  }
  function fields(type: ts.Type, node: ts.Node): DocProp[] {
    return checker.getPropertiesOfType(type).map(symbol => {
      const declaration = symbol.declarations?.[0]
      const memberType = getType(symbol, node)
       return { name: symbol.name, type: typeText(memberType, declaration), required: !(symbol.flags & ts.SymbolFlags.Optional), default: null, description: documented(symbol, declaration), options: literalOptions(memberType), source: source(declaration) }
    })
  }
  function runtimeType(node: ts.Node): { type: ts.Type; display: string } {
    const resolved = resolve(node)
    if (ts.isAsExpression(node) && ts.isTypeReferenceNode(node.type) && /PropType$/.test(text(node.type.typeName)) && node.type.typeArguments?.[0]) {
      const type = checker.getTypeFromTypeNode(node.type.typeArguments[0])
      return { type, display: typeText(type, node) }
    }
    const type = ts.isTypeNode(resolved) ? checker.getTypeFromTypeNode(resolved) : checker.getTypeAtLocation(resolved)
    const constructors = (candidate: ts.Type): ts.Type[] => {
      if (candidate.isUnion()) return candidate.types.flatMap(constructors)
      const element = checker.getIndexTypeOfType(candidate, ts.IndexKind.Number)
      if (element && !(candidate.flags & ts.TypeFlags.StringLike)) return constructors(element)
      return [...checker.getSignaturesOfType(candidate, ts.SignatureKind.Construct), ...checker.getSignaturesOfType(candidate, ts.SignatureKind.Call)].map(signature => checker.getReturnTypeOfSignature(signature))
    }
    const values = constructors(type)
    const display = values.map(value => typeText(value, node).replace(/\bString\b/g, 'string').replace(/\bNumber\b/g, 'number').replace(/\bBoolean\b/g, 'boolean').replace(/\bObject\b/g, 'Record<string, unknown>')).filter(value => value !== 'any')
    return { type: values[0] || type, display: [...new Set(display)].join(' | ') || typeText(type, node) }
  }

  function readContract(name: string, file: string): DocMeta {
    const ast = program.getSourceFile(virtualPath(file))
    if (!ast) throw new Error(`[component-docs] 无法分析组件源码：${file}`)
    const props = new Map<string, DocProp>(), events = new Map<string, { name: string; type: string; description: string }>()
    const slots = new Map<string, DocSlot>(), methods = new Map<string, DocMethod>(), structures = new Map<string, DocStructure>()
    const defaults = new Map<string, string>()
    /** emit(...) 的实参类型：defineEmits 只声明名称时，用它补全回调参数。 */
    const emitted = new Map<string, Array<{ name: string; type: string }>>()
    const types: Array<{type: ts.Type; node: ts.Node; label: string}> = []
    const passthrough = new Set<string>()
    const exported = ast.statements.find(ts.isExportAssignment)
    const exportedValue = exported ? resolve(exported.expression) : undefined
    const rootOptions = exportedValue && ts.isCallExpression(exportedValue) ? exportedValue.arguments[0] : exportedValue
    const addType = (type: ts.Type, node: ts.Node, label: string) => types.push({ type, node, label })
    function addTypedProps(node: ts.TypeNode) {
      const type = checker.getTypeFromTypeNode(node)
      for (const field of fields(type, node)) props.set(field.name, field)
      for (const symbol of checker.getPropertiesOfType(type)) addType(getType(symbol, node), symbol.declarations?.[0] || node, symbol.name)
    }
    function addRuntimeProps(node: ts.Node) {
      for (const item of entries(node)) {
        const options = entries(item.value)
        const option = (key: string) => options.find(entry => entry.name === key)?.value
        const defaultNode = option('default')
        const typeOption = option('type') || (options.length ? undefined : item.value)
        const inferred = checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(defaultNode || item.value))
        const runtime = typeOption ? runtimeType(typeOption) : {type: inferred, display: defaultNode && /^(?:true|false|[\d.]+|["'])/.test(text(defaultNode)) ? typeText(inferred, defaultNode) : 'unknown'}
        // .d.ts 的 default 只给类型时，不能把 string/boolean 猜成实际默认值。
        const defaultValue = defaultNode && !ts.isTypeNode(defaultNode) ? text(defaultNode) : null
       props.set(item.name, { name: item.name, type: runtime.display, required: option('required') ? text(option('required')!) === 'true' : false, default: defaultValue, description: comment(item.node), options: literalOptions(runtime.type), source: source(item.node) })
        addType(runtime.type, item.node, item.name)
      }
    }
    function addEvents(node: ts.TypeNode | undefined, runtime?: ts.Node) {
      if (node) {
        const type = checker.getTypeFromTypeNode(node)
        for (const signature of checker.getSignaturesOfType(type, ts.SignatureKind.Call)) {
          const [event, ...args] = signature.parameters
          if (!event) continue
          for (const value of literalOptions(getType(event, node))) if (typeof value.value === 'string') {
            events.set(value.value, {name: value.value, type: args.map(symbol => `${symbol.name}: ${typeText(getType(symbol, node), node)}`).join(', ') || '无参数', description: comment(signature.declaration || node)})
          }
          for (const argument of args) addType(getType(argument, node), node, argument.name)
        }
        for (const symbol of checker.getPropertiesOfType(type)) {
          const eventType = getType(symbol, node)
           events.set(symbol.name, { name: symbol.name, type: typeText(eventType, node), description: documented(symbol, symbol.valueDeclaration || symbol.declarations?.[0]) })
          addType(eventType, node, symbol.name)
        }
      }
      if (runtime) {
        const resolved = resolve(runtime)
        if (ts.isArrayLiteralExpression(resolved)) for (const item of resolved.elements) if (ts.isStringLiteral(item)) events.set(item.text, {name: item.text, type: '未声明负载类型', description: ''})
        for (const item of entries(runtime)) {
          const type = checker.getTypeAtLocation(item.value)
          const signature = checker.getSignaturesOfType(type, ts.SignatureKind.Call)[0]
          events.set(item.name, {name: item.name, type: signature ? signature.parameters.map(symbol => `${symbol.name}: ${typeText(getType(symbol, item.value), item.value)}`).join(', ') || '无参数' : typeText(type, item.value), description: comment(item.node)})
        }
      }
    }
    function addExpose(node: ts.Node) {
      for (const item of entries(node)) {
        const type = checker.getTypeAtLocation(item.value)
        const symbol = ts.isIdentifier(item.value) ? symbolOf(item.value) : undefined
        const signature = checker.getSignaturesOfType(type, ts.SignatureKind.Call)[0]
         methods.set(item.name, {name:item.name, type:typeText(type,item.value), description:comment(item.node) || documented(symbol, symbol?.valueDeclaration || item.node), source:source(symbol?.valueDeclaration || item.node), kind:signature ? 'method' : 'state'})
        addType(type, item.value, item.name)
      }
    }
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node)) {
        const callee = text(node.expression)
        // 记录 emit("事件名", 实参) 的实参类型，供声明了名称但没有负载类型的 emits 使用。
        if (callee === 'emit' && node.arguments.length > 1 && ts.isStringLiteral(node.arguments[0])) {
          const payload = node.arguments.slice(1).map((argument, index) => ({
            name: ts.isIdentifier(argument) ? argument.text : `arg${index}`,
            type: typeText(checker.getTypeAtLocation(argument), argument).trim(),
          })).filter(item => item.type && !/^(?:any|unknown)$/.test(item.type) && !/[{}()]/.test(item.type))
          if (payload.length) emitted.set(node.arguments[0].text, payload)
        }
        if (callee === 'withDefaults' && node.arguments[1]) for (const entry of entries(node.arguments[1])) defaults.set(entry.name, text(entry.value))
        if (callee === 'defineProps') {
          if (node.typeArguments?.[0]) addTypedProps(node.typeArguments[0])
          if (node.arguments[0]) addRuntimeProps(node.arguments[0])
        }
        if (callee === 'defineEmits') addEvents(node.typeArguments?.[0], node.arguments[0])
        if (callee === 'defineSlots' && node.typeArguments?.[0]) {
          const slotType = checker.getTypeFromTypeNode(node.typeArguments[0])
          for (const symbol of checker.getPropertiesOfType(slotType)) {
            const type = getType(symbol, node), signature = checker.getSignaturesOfType(type, ts.SignatureKind.Call)[0]
            const slotProps = signature?.parameters[0]
            const payload = slotProps ? getType(slotProps, node) : undefined
             slots.set(symbol.name, {name:symbol.name,type:payload ? typeText(payload,node) : '无作用域参数',bindings:[],description:documented(symbol, symbol.declarations?.[0]),source:source(symbol.declarations?.[0])})
            if (payload) addType(payload, node, `#${symbol.name}`)
          }
        }
        if ((callee === 'defineExpose' || callee === 'expose' && rootOptions && node.pos >= rootOptions.pos && node.end <= rootOptions.end) && node.arguments[0]) addExpose(node.arguments[0])
        if (callee === 'defineModel') {
          const key = node.arguments[0] && ts.isStringLiteral(node.arguments[0]) ? node.arguments[0].text : 'modelValue'
          const option = node.arguments.find(ts.isObjectLiteralExpression)
          const initial = option && entries(option).find(entry => entry.name === 'default')
          const type = node.typeArguments?.[0]
          props.set(key, {name:key,type:type ? text(type) : 'unknown',required:false,default:initial ? text(initial.value) : null,description:'双向绑定值；通过 v-model 更新父级状态。',options:type ? literalOptions(checker.getTypeFromTypeNode(type)) : [],source:source(node)})
          events.set(`update:${key}`, {name:`update:${key}`,type:props.get(key)!.type,description:`更新 ${key}，由 v-model 自动接收。`})
        }
      }
      // 只读取组件装配对象，避免把内部请求对象或子组件 props 当成公共 API。
      const componentOptions = node === rootOptions && ts.isObjectLiteralExpression(node) ? node : undefined
      if (componentOptions) {
        for (const option of componentOptions.properties) if (ts.isPropertyAssignment(option)) {
          if (nameOf(option) === 'props') addRuntimeProps(option.initializer)
          if (nameOf(option) === 'emits') addEvents(undefined, option.initializer)
          if (nameOf(option) === 'methods' && ts.isObjectLiteralExpression(option.initializer)) addExpose(option.initializer)
        }
      }
      // 无 defineSlots 的渲染函数仍公开 slots.default / slots.icon 等入口。
      if (ts.isPropertyAccessExpression(node) && /^(?:slots|\$slots)$/.test(text(node.expression))) {
        const slot = node.name.text
         if (!slots.has(slot)) slots.set(slot,{name:slot,type:'由调用位置传入（见插槽字段）',bindings:[],description:'',source:source(node)})
      }
      ts.forEachChild(node, visit)
    }
    if (name !== 'ReKit') visit(ast)
    // emit 实参比「只声明事件名」的 emits 更准确；只补全已声明事件，不凭空新增。
    for (const [event, payload] of emitted) {
      const entry = events.get(event)
      if (entry) entry.type = payload.map(item => `${item.name}: ${item.type}`).join(', ')
    }
    for (const prop of props.values()) if (defaults.has(prop.name)) { prop.default = defaults.get(prop.name)!; prop.required = false }

    const content = fs.readFileSync(file, 'utf8')
    if (file.endsWith('.vue')) {
      const { descriptor } = parse(content)
      const walk = (node: any) => {
        if (node.type === 1 && node.tag === 'slot') {
          const staticName = node.props.find((prop: any) => prop.type === 6 && prop.name === 'name')?.value?.content
          const dynamic = node.props.find((prop: any) => prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'name')
          const key = staticName || (dynamic ? `动态：${dynamic.exp?.content || 'name'}` : 'default')
           const bindings = node.props.filter((prop: any) => prop.type === 7 && prop.name === 'bind' && prop.arg?.content !== 'name').map((prop: any) => `${prop.arg?.content || '...scope'}: ${prop.exp?.content || 'unknown'}`)
           const existing = slots.get(key)
           if (existing) existing.bindings = [...new Set([...existing.bindings, ...bindings])]
           else slots.set(key, {name:key,type:bindings.length ? '模板绑定表达式（未声明 TypeScript 作用域类型）' : '无作用域参数',bindings,description:'',source:source(ast)})
        }
        if (node.children) for (const child of node.children) walk(child)
        if (node.branches) for (const child of node.branches) walk(child)
      }
      if (descriptor.template?.ast) walk(descriptor.template.ast)
    }
    if (/\$attrs|\battrs\b/.test(content) && /v-bind|mergeProps|\.\.\.attrs/.test(content)) passthrough.add('源码显式转发 attrs；未声明的原生属性和监听由实际根节点或底层组件接收。不同 layout 的接收节点可能不同。')
    if (/v-slots="\$slots"|v-bind="slotProps"|\.\.\.slots/.test(content)) passthrough.add('源码转发底层插槽；静态表列出已声明或实际引用的名称，动态名称按运行时数据生成。')
    if (name === 'ReSegmented') {
      // 此实现以已弃用的 segmentedProps 运行时对象装配；公开类型给出精确负载与选项类型。
      const typesFile = path.join(path.dirname(file), 'types.ts')
      const typeAst = program.getSourceFile(typesFile)
      const declaration = typeAst?.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'ReSegmentedProps')
      if (declaration && ts.isInterfaceDeclaration(declaration)) {
        for (const field of fields(checker.getTypeAtLocation(declaration), declaration)) {
          const previous = props.get(field.name)
          // 接口声明通常没有说明，保留包装组件运行时 props 上的 JSDoc。
          props.set(field.name, {...previous, ...field, default: previous?.default ?? null, description: field.description || previous?.description || '', source: field.source})
        }
        for (const symbol of checker.getPropertiesOfType(checker.getTypeAtLocation(declaration))) addType(getType(symbol,declaration),declaration,symbol.name)
      }
       // 默认值以 Element Plus 自身的 segmentedProps 声明为准，不在文档侧硬编码；
       // 已由 withDefaults 声明的组件自有默认值不变。
      const runtimeModule = (() => {
        for (const statement of ast.statements) {
          if (!ts.isImportDeclaration(statement)) continue
          const bindings = statement.importClause?.namedBindings
          if (!bindings || !ts.isNamedImports(bindings)) continue
          const specifier = bindings.elements.find(element => element.name.text === 'segmentedProps')
          if (!specifier) continue
          // 用符号的声明位置定位真实模块：直接 resolve 'element-plus' 会落到包根索引，
          // 那里只有再导出，没有 segmentedProps 的初始值。
          const declarationFile = symbolOf(specifier.name)?.valueDeclaration?.getSourceFile().fileName
          if (!declarationFile) continue
          // 类型声明（.d.ts）不带初始值，取同目录同名运行时模块。
          const script = declarationFile.replace(/\.d\.ts$/, '.mjs')
          if (fs.existsSync(script)) return script
        }
        return undefined
      })()
      if (runtimeModule) {
        const runtime = ts.createSourceFile(runtimeModule, fs.readFileSync(runtimeModule, 'utf8'), ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
        const findProps = (root: ts.Node): ts.ObjectLiteralExpression | undefined => {
          let found: ts.ObjectLiteralExpression | undefined
          const walk = (node: ts.Node) => {
            if (found) return
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'segmentedProps' && node.initializer) {
              const value = ts.isCallExpression(node.initializer) ? node.initializer.arguments[0] : node.initializer
              if (value && ts.isObjectLiteralExpression(value)) { found = value; return }
            }
            ts.forEachChild(node, walk)
          }
          walk(root)
          return found
        }
        const nativeProps = findProps(runtime)
        for (const member of nativeProps?.properties ?? []) {
          if (!ts.isPropertyAssignment(member) || !ts.isIdentifier(member.name)) continue
          const prop = props.get(member.name.text)
          if (!prop) continue
          const members = ts.isObjectLiteralExpression(member.initializer) ? member.initializer.properties : []
          const fallback = members.find(item => ts.isPropertyAssignment(item) && ts.isIdentifier(item.name) && item.name.text === 'default')
          if (prop.default === null && fallback && ts.isPropertyAssignment(fallback)) {
            const value = fallback.initializer.getText().trim()
            // void 0 / undefined 等同「没有显式默认值」，按未声明处理。
            if (value && value !== 'void 0' && value !== 'undefined') prop.default = value
          }
          if (!prop.description) {
            // createSourceFile 不挂 JSDoc 节点（jsDocParsingMode 对单独解析的 JS 不生效），
            // 直接读属性前的注释块并去掉 @description 标签。
            const leading = runtime.text.slice(member.getFullStart(), member.getStart())
            const blocks = [...leading.matchAll(/\/\*\*([\s\S]*?)\*\//g)]
            const raw = blocks.length ? blocks[blocks.length - 1][1] : ''
            const description = cleanDocumentation(
              raw.replace(/^\s*\*\s?/gm, ' ').replace(/@description\s*/g, ' '),
            )
            if (description) prop.description = description
          }
        }
      }
       slots.set('default',{name:'default',type:'{ item: ReSegmentedOption }',bindings:[],description:'自定义选项内容；收到原始选项。icon 布局中优先于 icon 插槽。'})
       slots.set('icon',{name:'icon',type:'{ item: ReSegmentedOption }',bindings:[],description:'icon 布局的图标内容，未提供 default 插槽时使用。'})
       slots.set('tip',{name:'tip',type:'{ item: ReSegmentedOption }',bindings:[],description:'icon 布局的悬浮提示内容。'})
    }
    const visited = new Set<ts.Type>()
    function collect(type: ts.Type, node: ts.Node, label: string, depth = 0) {
      if (visited.has(type) || depth > 8) return
      visited.add(type)
      if (type.isUnion()) { type.types.forEach(value => collect(value,node,label,depth)); return }
      if (type.isIntersection()) { type.types.forEach(value => collect(value,node,label,depth)); return }
      if (checker.isArrayType(type) || checker.isTupleType(type)) {
        checker.getTypeArguments(type as ts.TypeReference).forEach(value => collect(value,node,label+'[]',depth+1)); return
      }
      const symbol = type.aliasSymbol || type.getSymbol()
      const declarations = symbol?.declarations || []
      const declaration = declarations.find(item => actual(item.getSourceFile().fileName).startsWith(path.join(repo,'packages/ui/src/components')))
      const anonymous = !symbol || symbol.name === '__type'
      if (!declaration && !anonymous) return
      const members = checker.getPropertiesOfType(type)
      if (members.length && (type.flags & ts.TypeFlags.Object) && checker.getSignaturesOfType(type,ts.SignatureKind.Call).length === 0) {
        const key = anonymous ? label : symbol!.name
        if (!structures.has(key)) structures.set(key, {name:key,description:docs(symbol),source:source(declaration || node),fields:fields(type,node)})
        for (const member of members) collect(getType(member,node),member.declarations?.[0] || node,`${key}.${member.name}`,depth+1)
      }
      for (const signature of checker.getSignaturesOfType(type,ts.SignatureKind.Call)) {
        collect(checker.getReturnTypeOfSignature(signature),node,label+' 返回值',depth+1)
        for (const parameter of signature.parameters) collect(getType(parameter,node),node,parameter.name,depth+1)
      }
    }
    for (const item of types) collect(item.type,item.node,item.label)
    const readme = [path.join(path.dirname(file),'readme.md'),path.join(path.dirname(file),'README.md'),path.join(repo,'packages/ui/src/components',name,'readme.md'),path.join(repo,'packages/ui/src/components',name,'README.md')].find(candidate=>fs.existsSync(candidate))
    return {name,source:path.relative(repo,file).replaceAll('\\','/'),note:'',props:[...props.values()],events:[...events.values()],slots:[...slots.keys()],slotDetails:[...slots.values()],methods:[...methods.values()],structures:[...structures.values()],passthrough:[...passthrough],readme:readme ? fs.readFileSync(readme,'utf8') : ''}
  }
  return Object.assign(readContract, { dependencies: program.getSourceFiles().map(file => actual(file.fileName)).filter(file => fs.existsSync(file) && file.startsWith(repo) && !file.includes(`${path.sep}node_modules${path.sep}`)) })
}
