// 供应商图标统一配置
// ============================================================
// 所有供应商图标映射集中在这里，新增供应商只需在此添加一行。
//
// key   = 供应商品牌 id（与 ProviderLogo 的 pid 对应）
// value = 图标文件名（含扩展名），对应 public/images/providers/{value}；
//         以 `/` 开头时表示应用根相对路径（如 `/images/logo.png`），用于复用
//         已有系统资源、不复制副本
//
// 注意：
// - 图标文件**只**放在 apps/vue-support-ai-starter/public/images/providers/，
//   其他应用（system / monitor / eduai …）由 createVite 的 serveSharedAiImages
//   插件按 /images/** 从这一份目录回源，仓库根 public/images 不再保留副本。
// - 优先用 .svg（矢量清晰），其次 .png；官方只发布位图的品牌才用 png
// ============================================================

import { PROVIDER_TEMPLATES } from './model.constants'
import { fixFrontendAssetUrl } from '@/utils/url'

export const PROVIDER_ICONS: Record<string, string> = {
  // 2026-12-10 补：本机推理与中转站（仅登记实际抓到图片字节的品牌；
  // 其余新模板走首字母头像兜底，不填假路径以免 404）
  dmxapi: 'dmxapi.png',
  lmstudio: 'lmstudio.png',
  vllm: 'vllm.png',
  atlascloud: 'atlascloud.png',
  gptge: 'gptge.svg',
  chatfire: 'chatfire.png',
  // ===== 国际主流 =====
  openai: 'openai.svg',
  chatgpt: 'openai.svg',
  anthropic: 'anthropic.svg',
  google: 'google.svg',
  azure: 'azure.png',
  'aws-bedrock': 'aws-bedrock.png',
  // 华为云 MAAS / Cloudflare Workers AI 用 Simple Icons 的官方品牌色标（红 / 橙），
  // 深色主题下不用反色
  'huawei-maas': 'huawei.svg',
  'cloudflare-workers-ai': 'cloudflare.svg',
  xai: 'xai.svg',
  mistral: 'mistral.svg',
  groq: 'groq.svg',
  together: 'together.png',
  cerebras: 'cerebras.png',
  cohere: 'cohere.png',
  perplexity: 'perplexity.png',
  huggingface: 'huggingface.png',
  nvidia: 'nvidia.svg',

  // ===== 聚合 / 路由 =====
  openrouter: 'openrouter.svg',
  // Coarena：官方 PWA 图标（icon-512）裁切后去白底，标记本身是深色单色，深色主题需反色
  coarena: 'coarena.png',
  // Runcrate：官方 apple-touch-icon（180×180），彩色标，深色主题不反色
  runcrate: 'runcrate.png',
  // FortyTwo：官方 icon.svg（黑底 + 白色点阵标），自带实心底、深色主题无需反色
  fortytwo: 'fortytwo.svg',
  // EXAONE：官网不可达、无公开品牌标，留空走首字母头像
  exaone: '',
  duckduckgo: 'duckduckgo.svg',
  // 渠道平台行别名：账号/能力渠道行的 provider_id / platform 是 chat-* / image-* / video-* 形态，
  // resolveProviderBrand 的 platform 直通与 ProviderLogo 精确查表都按这些键命中；
  // video-doubao / video-qwen 另有名称兜底（videodoubao 含 doubao），这里加键双保险。
  'chat-duckduckgo': 'duckduckgo.svg',
  'image-duckduckgo': 'duckduckgo.svg',
  'chat-pollinations': 'pollinations.png',
  'image-pollinations': 'pollinations.png',
  'video-doubao': 'doubao.png',
  'video-qwen': 'qwen.png',
  web: 'web.svg',
  commandcode: 'commandcode.png',
  agnes: 'agnes.svg',
  opencode: 'opencode.svg',
  'opencode-go': 'opencode.svg',
  siliconflow: 'siliconflow.svg',
  'siliconflow-cn': 'siliconflow.svg',
  bai: 'bai.png',
  ai302: 'ai302.svg',
  '302ai': '302ai.svg',
  '360ai': '360ai.svg',
  dots: 'dots.png',
  'perplexity-agent': 'perplexity.png',

  // ===== 国产厂商 =====
  qwen: 'qwen.png',
  'alibaba': 'qwen.png',
  'alibaba-cn': 'qwen.png',
  'alibaba-coding-plan': 'qwen.png',
  'alibaba-coding-plan-cn': 'qwen.png',
  'alibaba-token-plan': 'qwen.png',
  'alibaba-token-plan-cn': 'qwen.png',
  'aliyun-bailian': 'aliyun-bailian.svg',
  baidu: 'baidu.svg',
  'baidu-wenxin': 'baidu-wenxin.png',
  qianfan: 'qianfan.png',
  doubao: 'doubao.png',
  volcengine: 'volcengine.svg',
  'volcengine-coding-plan': 'volcengine.svg',
  spark: 'spark.png',
  flytek: 'flytek.png',
  hunyuan: 'hunyuan.png',
  tencent: 'tencent.png',
  'tencent-coding-plan': 'tencent.png',
  'tencent-token-plan': 'tencent.png',
  'tencent-tokenhub': 'tencent.png',
  unisound: 'unisound.png',
  zhipu: 'zhipu.png',
  'zhipuai': 'zhipu.png',
  'zhipuai-coding-plan': 'zhipu.png',
  minimax: 'minimax.svg',
  'minimax-cn': 'minimax.svg',
  'minimax-coding-plan': 'minimax.svg',
  'minimax-cn-coding-plan': 'minimax.svg',
  moonshot: 'moonshot.png',
  'moonshotai': 'moonshot.png',
  'moonshotai-cn': 'moonshot.png',
  'kimi-code-plan-cn': 'moonshot.png',
  'kimi-code-plan-global': 'moonshot.png',
  deepseek: 'deepseek.svg',
  baichuan: 'baichuan.png',
  stepfun: 'stepfun.svg',
  'stepfun-ai': 'stepfun.svg',
  'stepfun-step-plan': 'stepfun.svg',
  'stepfun-ai-step-plan': 'stepfun.svg',
  modelscope: 'modelscope.png',
  sensenova: 'sensenova.png',
  sensetime: 'sensenova.png',
  longcat: 'longcat.svg',
  iflytek: 'spark.png',


  // ===== 路由 / 免费 / 兼容（模型管理侧自定标识，干净品牌图标） =====
  'router-group': 'router-group.svg',
  // 免费渠道直接用系统 logo（应用根 images/logo.png），不另存一份品牌图
  'free-channel': '/images/logo.png',
  free: '/images/logo.png',
  'openai-compatible': 'openai-compatible.svg',
  moss: 'moss.svg',
  // 自建网关：New API / Sub2API 都用各自仓库/官网的品牌标
  newapi: 'newapi.png',
  sub2api: 'sub2api.svg',
  tempr: 'tempr.svg',
  // 100milionseek：免费 token 额度平台，无公开品牌标，用「100M 每日配额币」自制标
  '100milionseek': '100milionseek.svg',
  // tokenrhythm：基元律动聚合平台，无公开品牌标，用「律动节拍 + 令牌」自制标
  tokenrhythm: 'tokenrhythm.svg',

  // ===== 本地 / 其他 =====
  onnx: 'onnx.svg',
  ollama: 'ollama.png',
  'ollama-cloud': 'ollama.png',
  custom: '', // 无图标，走首字母
  agent: '', // 虚拟供应商，无图标

  // ===== OAuth 渠道 =====
  cline: 'cline.svg',
  'cline-pass': 'cline.svg',
  qoder: 'qoder.png',
  'qoder-cn': 'qoder.png',
  gemini: 'gemini.svg',
  trae: 'trae.svg',
  zcode: 'zcode.png',
  raccoon: 'raccoon.png',
  loomy: 'loomy.png',
  lobsterai: 'lobsterai.png',

  // ===== Models.dev 扩展厂商 =====
  // 以下按字母顺序排列，图标文件名与 key 相同（.png 或 .svg）
  abacus: 'abacus.png',
  'abliteration-ai': 'abliteration-ai.png',
  above: 'above.png',
  agentrouter: 'agentrouter.png',
  'ai-router': 'ai-router.png',
  ai21: 'ai21.png',
  aiand: 'aiand.png',
  aimlapi: 'aimlapi.png',
  ainetcafe: 'ainetcafe.png',
  aixy: 'aixy.png',
  'aki-io': 'aki-io.png',
  ambient: 'ambient.png',
  amd: 'amd.png',
  anyapi: 'anyapi.png',
  arcee: 'arcee.png',
  auriko: 'auriko.png',
  bailing: 'bailing.png',
  baseten: 'baseten.png',
  bee: 'bee.png',
  berget: 'berget.png',
  blueclaw: 'blueclaw.png',
  bothub: 'bothub.png',
  boundless: 'boundless.png',
  chutes: 'chutes.png',
  clarifai: 'clarifai.png',
  claudinio: 'claudinio.png',
  'cloudferro-sherlock': 'cloudferro-sherlock.png',
  coralbricks: 'coralbricks.png',
  cortecs: 'cortecs.png',
  crossmodel: 'crossmodel.png',
  crusoe: 'crusoe.png',
  daoxe: 'daoxe.png',
  deepinfra: 'deepinfra.png',
  digitalocean: 'digitalocean.png',
  dinference: 'dinference.png',
  drun: 'drun.png',
  ebcloud: 'ebcloud.png',
  echo: 'echo.png',
  edenai: 'edenai.png',
  empiriolabs: 'empiriolabs.png',
  engy: 'engy.png',
  evroc: 'evroc.png',
  fastrouter: 'fastrouter.png',
  'fireworks-ai': 'fireworks-ai.png',
  freemodel: 'freemodel.png',
  friendli: 'friendli.png',
  frogbot: 'frogbot.png',
  'github-copilot': 'github-copilot.png',
  gmicloud: 'gmicloud.png',
  greenpt: 'greenpt.png',
  helicone: 'helicone.png',
  hetzner: 'hetzner.png',
  'hpc-ai': 'hpc-ai.png',
  hyper: 'hyper.png',
  hyperbolic: 'hyperbolic.png',
  iflowcn: 'iflowcn.png',
  impossibl: 'impossibl.png',
  inception: 'inception.png',
  inceptron: 'inceptron.png',
  inco: 'inco.png',
  infer: 'infer.png',
  inference: 'inference.png',
  inferx: 'inferx.png',
  'io-net': 'io-net.png',
  iteracompute: 'iteracompute.png',
  jalapeno: 'jalapeno.png',
  jiekou: 'jiekou.png',
  kenari: 'kenari.png',
  kilo: 'kilo.svg',
  klokintegration: 'klokintegration.png',
  kosmik: 'kosmik.png',
  'kuae-cloud-coding-plan': 'kuae-cloud-coding-plan.png',
  lilac: 'lilac.png',
  liquid: 'liquid.png',
  llama: 'llama.png',
  llmgateway: 'llmgateway.png',
  'llmgateway-providers': 'llmgateway-providers.png',
  llmtech: 'llmtech.png',
  llmtr: 'llmtr.png',
  lowrouter: 'lowrouter.png',
  lucidquery: 'lucidquery.png',
  meganova: 'meganova.png',
  melious: 'melious.png',
  'merge-gateway': 'merge-gateway.png',
  mixlayer: 'mixlayer.png',
  moark: 'moark.png',
  modal: 'modal.png',
  'model-oracle-ai': 'model-oracle-ai.png',
  modelis: 'modelis.png',
  morph: 'morph.png',
  nan: 'nan.png',
  'nano-gpt': 'nano-gpt.png',
  nearai: 'nearai.png',
  // Nous Research 官方推理端点，标是官网 portal 的 favicon（黑描边 + 白底，深色下不用反色）
  'nous-portal': 'nous.png',
  nebius: 'nebius.png',
  neosmith: 'neosmith.png',
  neuralwatt: 'neuralwatt.png',
  nova: 'nova.png',
  'novita-ai': 'novita-ai.png',
  oci: 'oci.png',
  ofox: 'ofox.png',
  openreason: 'openreason.png',
  opper: 'opper.png',
  orcarouter: 'orcarouter.png',
  ovhcloud: 'ovhcloud.png',
  pareto: 'pareto.png',
  pendra: 'pendra.png',
  pioneer: 'pioneer.png',
  poe: 'poe.png',
  poolside: 'poolside.png',
  prime: 'prime.png',
  'qihang-ai': 'qihang-ai.png',
  'qiniu-ai': 'qiniu-ai.png',
  reflection: 'reflection.png',
  'regolo-ai': 'regolo-ai.png',
  requesty: 'requesty.png',
  'routing-run': 'routing-run.png',
  runinfra: 'runinfra.png',
  sakana: 'sakana.png',
  sambanova: 'sambanova.png',
  sarvam: 'sarvam.png',
  scaleway: 'scaleway.png',
  'scnet-token-plan': 'scnet-token-plan.png',
  scnet: 'scnet-token-plan.png',
  'scx-ai': 'scx-ai.png',
  stackit: 'stackit.png',
  standardcompute: 'standardcompute.png',
  subconscious: 'subconscious.png',
  submodel: 'submodel.png',
  synthetic: 'synthetic.png',
  tensorx: 'tensorx.png',
  'the-grid-ai': 'the-grid-ai.png',
  thinkingmachines: 'thinkingmachines.png',
  'thinking-machines': 'thinkingmachines.png',
  tinfoil: 'tinfoil.png',
  tokengo: 'tokengo.png',
  tokenrouter: 'tokenrouter.png',
  trustedrouter: 'trustedrouter.png',
  'umans-ai': 'umans-ai.png',
  'umans-ai-coding-plan': 'umans-ai-coding-plan.png',
  unorouter: 'unorouter.png',
  upstage: 'upstage.png',
  vancine: 'vancine.png',
  vispark: 'vispark.png',
  vivgrid: 'vivgrid.png',
  vultr: 'vultr.png',
  // Vercel AI Gateway：Simple Icons 的黑色三角标，深色主题需反色
  vercel: 'vercel.svg',
  // Voyage AI：官方 favicon（绿色叶片），只有嵌入 / 重排接口
  voyage: 'voyage.png',
  'wafer.ai': 'wafer.ai.png',
  wallaby: 'wallaby.png',
  // W&B Inference 已并入 CoreWeave，品牌图统一用 CoreWeave 标记
  wandb: 'coreweave.png',
  coreweave: 'coreweave.png',
  xiaomi: 'xiaomi.png',
  'xiaomi-token-plan-ams': 'xiaomi.png',
  'xiaomi-token-plan-cn': 'xiaomi.png',
  'xiaomi-token-plan-sgp': 'xiaomi.png',
  xpersona: 'xpersona.png',
  zai: 'zai.png',
  'zai-coding-plan': 'zai.png',
  zeldoc: 'zeldoc.png',
  zenifra: 'zenifra.png',
  zenmux: 'zenmux.png',
  meta: 'meta.svg',

  // ===== 特殊别名 =====
  'openai-response': 'openai.svg',
  huiqing: 'huiqing.svg',
  mock: 'mock.svg',
  xqapi: 'xqapi.png',
  shusheng: 'shusheng.png',
  '360': '360.svg',
}

/**
 * 纯单色（黑 / 深灰）品牌图：深色主题下与背景同色，渲染出来几乎是一块黑的，
 * 用户看到的就是「图标不见了 / 图标不对」。
 *
 * <p>判定口径来自像素扫描：图标有效像素平均色度 ≤ 6 且亮度 &lt; 95（没有任何品牌色），
 * 且图形本身是深色描边。这类图在 {@code html.dark} 下由 ProviderLogo 统一反色；
 * 浅色主题保持原图。带品牌色的图（如 Meta 蓝、SambaNova 紫）不在此集合内。</p>
 *
 * <p>新增品牌时：先看它在深色底上是否还能看清，看不清再把 id 加进来。
 * 有黑色实心底 + 白色细节的图标（opencode / kilo 这类方块标）不要加：
 * 反色会把整块翻成白底，反而不像原品牌。</p>
 */
export const MONO_DARK_ICONS = new Set<string>([
  'agnes',
  'aimlapi',
  'amd',
  'baidu',
  'berget',
  'cline',
  'cline-pass',
  'commandcode',
  'digitalocean',
  'dots',
  'drun',
  'gemini',
  'groq',
  'impossibl',
  'inception',
  'inference',
  'inferx',
  'jiekou',
  'mock',
  'neuralwatt',
  'novita-ai',
  'ollama',
  'ollama-cloud',
  'onnx',
  'openai',
  'openai-response',
  'openrouter',
  'coarena',
  'pareto',
  'perplexity',
  'perplexity-agent',
  'raccoon',
  'sarvam',
  'tinfoil',
  'trae',
  'trustedrouter',
  'vercel',
  'xai',
  'zenmux',
])

// 以下常量由 model.utils.ts 导入使用
// 模板库所有 id（含已下载图标的），用于 resolveProviderBrand 兜底匹配
const TEMPLATE_BRAND_IDS = new Set(PROVIDER_TEMPLATES.map((t) => String(t.id).toLowerCase()))

// 已知品牌 id（与 public/images/providers 下的图标文件名对应，不含扩展名）
const BRAND_IDS = new Set(Object.keys(PROVIDER_ICONS))

// 这些是「协议」值，单独出现不能作为品牌（避免把中转服务误标成 OpenAI）
export const PROTOCOL_IDS = new Set(['', 'openai', 'openai-response', 'anthropic', 'gemini', 'agent', 'custom'])

// base_url 域名片段 -> 品牌（按顺序匹配，靠前的优先）
const DOMAIN_BRANDS: Array<[string, string]> = [
  ['deepseek', 'deepseek'],
  ['agnes', 'agnes'],
  ['openrouter', 'openrouter'],
  // Coarena：Model API 在 coarena.ai，官网同域
  ['coarena.ai', 'coarena'],
  // Runcrate：GPU/推理网关，api.runcrate.ai 与官网同根
  ['runcrate', 'runcrate'],
  // FortyTwo Network：api.fortytwo.network
  ['fortytwo', 'fortytwo'],
  // EXAONE：api.exaone.ai
  ['exaone', 'exaone'],
  ['commandcode', 'commandcode'],
  ['siliconflow', 'siliconflow'],
  ['bigmodel', 'zhipu'],
  ['moonshot', 'moonshot'],
  ['minimax', 'minimax'],
  ['baichuan', 'baichuan'],
  ['stepfun', 'stepfun'],
  ['sensenova', 'sensenova'],
  ['volcengine', 'volcengine'],
  ['ark.cn', 'volcengine'],
  ['xf-yun', 'spark'],
  ['spark-api', 'spark'],
  ['hunyuan', 'hunyuan'],
  ['tencent', 'tencent'],
  ['unisound', 'unisound'],
  ['modelscope', 'modelscope'],
  ['dashscope', 'qwen'],
  // 蚂蚁百灵（Ant Ling）：官方提交域名 api.ant-ling.com
  ['ant-ling', 'bailing'],
  // 华为云 MAAS / ClinePass / Nous Portal / Voyage / Cloudflare / Vercel 的官方入口域名
  ['modelarts', 'huawei-maas'],
  ['cline.bot', 'cline'],
  ['nousresearch', 'nous-portal'],
  ['voyageai', 'voyage'],
  ['cloudflare', 'cloudflare-workers-ai'],
  ['vercel', 'vercel'],
  // 常用推理 / 聚合平台：DeepInfra、Hyperbolic、Cortecs、NanoGPT、Requesty、AI/ML API、Abacus
  ['deepinfra', 'deepinfra'],
  ['hyperbolic', 'hyperbolic'],
  ['cortecs', 'cortecs'],
  ['nano-gpt', 'nano-gpt'],
  ['requesty', 'requesty'],
  ['aimlapi', 'aimlapi'],
  ['abacus', 'abacus'],
  ['qianfan', 'baidu'],
  ['baidu', 'baidu'],
  ['360', '360ai'],
  ['ai302', 'ai302'],
  ['302.ai', 'ai302'],
  ['opencode', 'opencode'],
  // 免费池里 api.kilo.ai 是另一条上游通道，图标按通道走，不再落到聚合供应商
  ['kilo', 'kilo'],
  ['ollama', 'ollama'],
  ['onnx', 'onnx'],
  // ZenMux：zenmux.ai 以 "x.ai" 结尾，必须排在 x.ai 之前命中，
  // 否则 base_url=zenmux.ai 的 ZenMux 会被误判成 xAI 品牌显示错图
  ['zenmux', 'zenmux'],
  ['x.ai', 'xai'],
  ['mistral', 'mistral'],
  ['groq', 'groq'],
  ['together', 'together'],
  ['cerebras', 'cerebras'],
  ['cohere', 'cohere'],
  ['perplexity', 'perplexity'],
  ['huggingface', 'huggingface'],
  ['nvidia', 'nvidia'],
  ['anthropic', 'anthropic'],
  ['openai.com', 'openai'],
  ['google', 'google'],
  ['gemini', 'google'],
  ['googleapis', 'google'],
  ['azure', 'azure'],
  ['bedrock', 'aws-bedrock'],
  ['longcat', 'longcat'],
  ['huiqing', 'huiqing'],
  ['xqapi', 'xqapi'],
  ['b.ai', 'bai'],
  ['ai.cn', 'dots'],
  ['discovery-api.intern-ai.org.cn', 'shusheng'],
  // 小米 MiMo / Token Plan：api.xiaomimimo.com 与 token-plan-*.xiaomimimo.com
  ['xiaomimimo', 'xiaomi'],
  // STACKIT：api.openai-compat.model-serving.eu01.onstackit.cloud
  ['onstackit.cloud', 'stackit'],
  // Thinking Machines：tinker.thinkingmachines.dev
  ['thinkingmachines', 'thinkingmachines'],
  // 摩尔线程 KUAE Coding Plan：coding-plan-endpoint.kuaecloud.net
  ['kuaecloud', 'kuae-cloud-coding-plan'],
  // 2026-12-10 补：中转 / 聚合（按 base_url 域名命中）
  ['gptgod', 'gptgod'],
  ['dmxapi', 'dmxapi'],
  ['gptsapi', 'gptsapi'],
  ['chatanywhere', 'chatanywhere'],
  ['cometapi', 'cometapi'],
  // 2026-12-10 补：本机常驻推理服务（localhost 不同端口，用端口区分品牌）
  ['localhost:1234', 'lmstudio'], ['127.0.0.1:1234', 'lmstudio'],
  ['localhost:8000', 'vllm'], ['127.0.0.1:8000', 'vllm'],
  ['localhost:1337', 'jan'], ['127.0.0.1:1337', 'jan'],
  ['localhost:5001', 'koboldcpp'], ['127.0.0.1:5001', 'koboldcpp'],
  // 2026-12-10 第二批：官方 / 托管推理
  ['reka.ai', 'reka'],
  ['nscale.com', 'nscale'],
  ['atlascloud', 'atlascloud'],
  ['oaipro', 'oaipro'],
  ['gpt.ge', 'gptge'],
  ['chatfire', 'chatfire'],
]

// 名称片段 -> 品牌（中文/英文名兜底）
const NAME_BRANDS: Array<[string, string]> = [
  ['deepseek', 'deepseek'], ['深度求索', 'deepseek'],
  ['agnes', 'agnes'],
  ['openrouter', 'openrouter'],
  ['coarena', 'coarena'], ['coasty', 'coarena'],
  ['runcrate', 'runcrate'],
  ['fortytwo', 'fortytwo'], ['42network', 'fortytwo'],
  ['exaone', 'exaone'],
  ['commandcode', 'commandcode'],
  ['siliconflow', 'siliconflow'], ['硅基', 'siliconflow'],
  ['zhipu', 'zhipu'], ['智谱', 'zhipu'], ['glm', 'zhipu'],
  ['moonshot', 'moonshot'], ['kimi', 'moonshot'], ['月之暗面', 'moonshot'],
  ['minimax', 'minimax'], ['海螺', 'minimax'],
  ['baichuan', 'baichuan'], ['百川', 'baichuan'],
  ['stepfun', 'stepfun'], ['阶跃', 'stepfun'],
  ['sensenova', 'sensenova'], ['商汤', 'sensenova'],
  ['volcengine', 'volcengine'], ['方舟', 'volcengine'],
  ['doubao', 'doubao'], ['豆包', 'doubao'],
  ['spark', 'spark'], ['星火', 'spark'], ['讯飞', 'spark'],
  ['hunyuan', 'hunyuan'], ['混元', 'hunyuan'],
  ['tencent', 'tencent'], ['腾讯', 'tencent'],
  ['unisound', 'unisound'], ['云知声', 'unisound'],
  ['modelscope', 'modelscope'], ['魔搭', 'modelscope'],
  ['qwen', 'qwen'], ['通义', 'qwen'], ['千问', 'qwen'], ['dashscope', 'qwen'], ['阿里', 'qwen'],
  ['qianfan', 'baidu'], ['千帆', 'baidu'], ['文心', 'baidu'], ['baidu', 'baidu'], ['百度', 'baidu'],
  // 蚂蚁百灵（Ant Ling）：名字里带「百灵 / 蚂蚁 / bailing / antling」都归到百灵品牌。
  // 注意这里是去掉空格连字符后的小写名，'ant-ling' 落成 'antling'。
  ['bailing', 'bailing'], ['百灵', 'bailing'], ['蚂蚁', 'bailing'], ['antling', 'bailing'],
  // 华为云 MAAS（ModelArts）/ Vercel / Nous / Voyage / Cloudflare 的名称兜底
  ['huawei', 'huawei-maas'], ['华为', 'huawei-maas'], ['modelarts', 'huawei-maas'],
  ['vercel', 'vercel'],
  ['nousresearch', 'nous-portal'], ['nousportal', 'nous-portal'],
  ['voyage', 'voyage'],
  ['cloudflare', 'cloudflare-workers-ai'],
  // 常用推理 / 聚合平台的名称兜底
  ['deepinfra', 'deepinfra'],
  ['hyperbolic', 'hyperbolic'],
  ['cortecs', 'cortecs'],
  ['nanogpt', 'nano-gpt'],
  ['requesty', 'requesty'],
  ['aimlapi', 'aimlapi'],
  ['abacus', 'abacus'],
  ['360', '360ai'],
  ['mistral', 'mistral'],
  ['groq', 'groq'],
  ['together', 'together'],
  ['cerebras', 'cerebras'],
  ['cohere', 'cohere'],
  ['perplexity', 'perplexity'],
  ['huggingface', 'huggingface'],
  ['nvidia', 'nvidia'],
  ['anthropic', 'anthropic'], ['claude', 'anthropic'],
  ['openai', 'openai'], ['gpt', 'openai'],
  ['gemini', 'gemini'], ['google', 'google'],
  // 账号渠道：名称兜底（platform 可能是脏值，靠 name 命中）
  ['cline', 'cline'], ['qoder', 'qoder'], ['trae', 'trae'],
  ['zcode', 'zcode'], ['raccoon', 'raccoon'], ['loomy', 'loomy'],
  ['lobsterai', 'lobsterai'], ['opencode', 'opencode'],
  ['azure', 'azure'],
  ['bedrock', 'aws-bedrock'],
  ['ollama', 'ollama'],
  ['onnx', 'onnx'],
  ['dots', 'dots'], ['点点', 'dots'],
  ['xai', 'xai'], ['grok', 'xai'],
  ['opencode', 'opencode'],
  ['ai302', 'ai302'],
  ['longcat', 'longcat'],
  ['huiqing', 'huiqing'],
  ['xqapi', 'xqapi'],
  ['b.ai', 'bai'],
  ['shusheng', 'shusheng'],
  ['书生', 'shusheng'],
  ['书生·端砚', 'shusheng'],
  // 小米 / STACKIT / Thinking Machines / 摩尔线程：模板建的渠道行 platform 是
  // 协议值（openai），名称兜底必须能认出这几家，否则解析成 custom 无 logo
  ['xiaomi', 'xiaomi'], ['小米', 'xiaomi'],
  ['stackit', 'stackit'],
  ['thinkingmachines', 'thinkingmachines'],
  ['kuae', 'kuae-cloud-coding-plan'], ['mthreads', 'kuae-cloud-coding-plan'], ['摩尔线程', 'kuae-cloud-coding-plan'],
  // 2026-12-10 补：中转 / 聚合 与 本机推理
  ['gptgod', 'gptgod'],
  ['dmxapi', 'dmxapi'],
  ['gptsapi', 'gptsapi'],
  ['chatanywhere', 'chatanywhere'],
  ['cometapi', 'cometapi'],
  ['lmstudio', 'lmstudio'], ['lm studio', 'lmstudio'],
  ['vllm', 'vllm'],
  ['jan', 'jan'],
  ['kobold', 'koboldcpp'],
  // 2026-12-10 第二批
  ['reka', 'reka'],
  ['nscale', 'nscale'],
  ['atlascloud', 'atlascloud'],
  ['oaipro', 'oaipro'],
  ['gptge', 'gptge'],
  ['chatfire', 'chatfire'],
]

/**
 * 从供应商对象解析品牌 id（用于 ProviderLogo）。
 * 优先用 base_url / baseUrl 域名匹配，其次名称匹配，最后 platform。
 */
export function resolveProviderBrand(p: any): string {
  if (!p) return 'custom'
  const rawId = String(p.provider_id || p.id || '').toLowerCase()
  if (rawId === 'agent') return 'agent'

  // 1) 域名优先
  const rawUrl = String(p.base_url || p.baseUrl || p.apiUrl || p.api_url || '')
  let host = rawUrl.toLowerCase()
  try { host = new URL(rawUrl).host.toLowerCase() } catch { /* keep raw */ }
  for (const [token, brand] of DOMAIN_BRANDS) {
    if (host.includes(token)) return brand
  }

  // 2) 名称兜底
  const nm = String(p.name || '').toLowerCase().replace(/[\s\-_/()（）]+/g, '')
  for (const [token, brand] of NAME_BRANDS) {
    if (nm.includes(token)) return brand
  }

  // 2b) 模板名称兜底
  for (const tpl of PROVIDER_TEMPLATES) {
    const tplNm = String(tpl.name || '').toLowerCase().replace(/[\s\-_/()（）]+/g, '')
    if (tplNm && nm.includes(tplNm)) return String(tpl.id).toLowerCase()
  }

  // 3) platform 本身就是品牌
  const plat = String(p.platform || p.provider || '').toLowerCase()
  if (plat && !PROTOCOL_IDS.has(plat) && (BRAND_IDS.has(plat) || TEMPLATE_BRAND_IDS.has(plat))) {
    return plat
  }
  return 'custom'
}

/**
 * 供应商名称 → 供应商 Logo 地址（`/images/providers/*`）。
 *
 * <p>生图 / 生视频的模型名不在 {@code PROVIDER_LOGOS} 的模型前缀表里时
 * （flux、kling、vidu、kolors 这些既没有本地品牌图、也常被聚合渠道转发），
 * 模型自身已经解析不出图标，但**渠道**一定有个能看的品牌图：
 * {@code 硅基流动 → siliconflow.svg}、{@code 302.AI → 302ai.svg}、
 * {@code 火山方舟 → volcengine.svg}。这里复用模型管理页同一套
 * {@link resolveProviderBrand}，保证「模型自身 → 供应商」的回退口径一致。</p>
 *
 * <p>只吃名称：调用方给的是渠道显示名（providerName），不含 base_url。
 * 名称解析不出品牌、或品牌本身没有图（custom / agent）时返回 null，
 * 由调用方决定是否留白——不要退成一个错的品牌图。</p>
 *
 * @param providerName 渠道 / 供应商显示名
 * @returns 可直接放进 img.src 的地址；解析不出返回 null
 */
export function getProviderLogoPath(providerName?: string | null): string | null {
  const name = (providerName ?? '').trim()
  if (!name) return null
  const brand = resolveProviderBrand({ name })
  if (!brand || brand === 'custom' || brand === 'agent') return null
  const file = PROVIDER_ICONS[brand]
  if (!file) return null
  // 以 `/` 开头的是应用根相对路径（如系统 logo），不套 providers 前缀
  return fixFrontendAssetUrl(file.startsWith('/') ? file : `/images/providers/${file}`)
}

/**
 * 模型行的上游通道 baseUrl。
 *
 * <p>免费聚合渠道（FreeChannel）把同一批模型按路由拆到不同上游：
 * {@code https://opencode.ai/...}、{@code https://api.kilo.ai/...}、{@code https://free.xort.fun/...}。
 * 批量录入时后端把「协议 · baseUrl · 认证方式」写进了模型描述，因此从描述里取
 * 第一个 http(s) 地址即可还原这一行走的是哪条上游通道；前端若已经拿到
 * base_url / baseUrl 字段则优先用它。</p>
 *
 * @param model 模型行
 * @returns baseUrl；拿不到返回空串
 */
export function upstreamBaseUrlOf(model: any): string {
  if (!model) return ''
  for (const key of ['base_url', 'baseUrl', 'api_url']) {
    const v = model[key]
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v
  }
  const desc = String(model.description || '')
  const hit = desc.match(/https?:\/\/[^\s·|;,，]+/i)
  return hit ? hit[0] : ''
}

/**
 * 模型行的上游通道品牌 id（交给 ProviderLogo 出图标）。
 *
 * <p>与「从供应商获取模型」弹窗行首的通道图标同一套 {@link resolveProviderBrand}：
 * 聚合渠道下的模型不再一律显示聚合供应商自己的 logo，而是显示真正接的
 * opencode / kilo / xort 等通道图标；解析不出时返回空串，由调用方回退供应商 logo。</p>
 *
 * @param model 模型行
 * @returns 品牌 id；解析不出返回空串
 */
export function resolveModelChannelBrand(model: any): string {
  const url = upstreamBaseUrlOf(model)
  if (!url) return ''
  // 只按域名认通道：模型的 provider 字段是**协议**（openai / anthropic），
  // 不能拿去走名称兜底，否则所有走聚合渠道的模型都会被认成 OpenAI。
  const protocol = String(model?.provider || '').toLowerCase()
  const brand = resolveProviderBrand({
    base_url: url,
    ...(protocol && !PROTOCOL_IDS.has(protocol) ? { provider: protocol } : {}),
  })
  return brand && brand !== 'custom' ? brand : ''
}
