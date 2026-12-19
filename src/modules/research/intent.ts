// No remote call while drafting or previewing a research plan.
import type { operatorNames } from '../../../packages/contracts/src/research-engine'

type OpName = (typeof operatorNames)[number]

const STOP_WORDS = new Set([
  'vs', 'versus', 'or', 'and', 'for', 'of', 'with', 'the', 'to', 'how', 'why', 'what', 'which',
  'when', 'where', 'who', 'compare', 'compared', 'between', 'from', 'about', 'into', 'over',
  'after', 'before', 'during', 'users', 'user', 'people', 'does', 'did', 'are', 'is', 'was',
  'were', 'can', 'could', 'should', 'would', 'will', 'really', 'actually', 'only',
])

const GENERIC_ALNUM = /^(?:20\d\d|v\d+(?:\.\d+)?|web3|ai2|b2b|b2c|c2c|g2|3d|4k|5g|8k|q[1-4]|h[12]|p\d{1,2})$/i

export interface InferredResearchIntent {
  terms: string[]
  intent: '严格限定核查' | '竞品对比' | '舆情分析' | '选品决策' | '开放发现' | '市场研究'
  anchors: string[]
  template: 'commerce' | 'social' | 'industry'
  strictHint: boolean
  recommendedOperators: OpName[]
  strategySummary: string
}

export function inferIntent(question: string, topic?: string, aliases: string[] = []): InferredResearchIntent {
  const normalized = question.normalize('NFKC')
  const chunks = normalized.match(/[a-z0-9][a-z0-9.+-]*(?: +[a-z0-9][a-z0-9.+-]*)*/gi) ?? []
  const targets = chunks
    .flatMap((x) => x.split(/\s+(?:versus|vs\.?|or|and|compared to|from|to)\s+/i))
    .map((x) =>
      x
        .replace(/^(?:(?:do|did|will|are|is|how|why|users?|people|what|which|compare|the|for|does|a|an)\s+)+/i, '')
        .replace(/[.]+$/, '')
        .trim(),
    )
    .filter((x) => /[a-z]/i.test(x) && x.length >= 2 && !STOP_WORDS.has(x.toLowerCase()))

  const terms = Array.from(
    new Set([...(topic?.trim() ? [topic.trim()] : targets), ...aliases].map((x) => x.trim()).filter(Boolean)),
  ).slice(0, 12)

  const strictHint =
    /只认(?:亲自|本人|实际)|仅保留(?:实际|已完成|本人)|严格限定|只要(?:退货|取消|实际购买)|必须(?:亲自|本人)(?:完成|退货|购买|取消)|strictly\s+completed|confirmed\s+(?:returns?|cancellations?)/i.test(
      normalized,
    )
  const isCompare =
    /竞品|比较|对比|两款|哪款|哪个更|各自|换机|换到|相比|迁移|替换|平替|\b(vs\.?|compare|versus|switch(?:ed|ing)?\s+(?:from|to)|alternative)\b/i.test(
      normalized,
    )
  const isSentiment =
    /舆情|分歧|集体|争议|退订潮|涨价|抵制|骂声|口碑分化|风波|舆论|态度分化|\b(sentiment|controvers\w*|backlash|boycott|outrage)\b/i.test(
      normalized,
    )
  const isProduct =
    /选品|打样|采购|改款|买单|上架|设计|试产|复购|痛点|退货|耗材|缺陷|品控|卖点|功能缺口|\b(product\s+design|return\s+rate|defect|sourcing|prototype)\b/i.test(
      normalized,
    )
  const isOpen =
    /开放发现|意外|长尾|未被满足|隐藏需求|新玩法|新兴|盲区|还有哪些|有哪些意想不到|explore\s+unmet|emerging|long[-\s]?tail|unexpected/i.test(
      normalized,
    )

  const intent: InferredResearchIntent['intent'] = strictHint
    ? '严格限定核查'
    : isCompare
      ? '竞品对比'
      : isSentiment
        ? '舆情分析'
        : isProduct
          ? '选品决策'
          : isOpen
            ? '开放发现'
            : '市场研究'

  const template: InferredResearchIntent['template'] =
    intent === '舆情分析' ? 'social' : intent === '市场研究' || intent === '开放发现' ? 'industry' : 'commerce'

  // Only treat genuine model/SKU-like codes (letters + digits, len >= 6, non-generic) as model anchors.
  const anchors = [
    ...new Set(
      targets.flatMap(
        (t) =>
          (t.match(/\b(?=[a-z\d-]{6,}\b)(?=[a-z\d-]*[a-z])(?=[a-z\d-]*\d)[a-z\d-]+\b/gi) ?? []).filter(
            (token) => !GENERIC_ALNUM.test(token),
          ),
      ),
    ),
  ]

  const opMap: Record<InferredResearchIntent['intent'], OpName[]> = {
    严格限定核查: ['paths', 'audit', 'timeline', 'signals'],
    竞品对比: ['compare', 'stances', 'paths', 'needs', 'network', 'signals'],
    舆情分析: ['stances', 'timeline', 'paths', 'segments', 'signals'],
    选品决策: ['opportunities', 'needs', 'paths', 'network', 'signals'],
    开放发现: ['needs', 'opportunities', 'network', 'segments', 'signals'],
    市场研究: ['needs', 'timeline', 'segments', 'stances', 'network', 'signals'],
  }

  const summaryMap: Record<InferredResearchIntent['intent'], string> = {
    严格限定核查: '聚焦第一人称已完成动作与明确反例核验，严格区分实际执行与口头意向',
    竞品对比: '优先构建同条件对比矩阵、同串对照与切换路径，识别决策翻转边界',
    舆情分析: '按月追踪讨论演变并区分当事人经历与旁观表态，完整保留对立论据',
    选品决策: '围绕高频亲历摩擦、使用场景约束与应对动作，提炼打样与避坑清单',
    开放发现: '放宽预设框架，通过多轮语义重排与语义簇采样捕捉长尾、低分与意外信号',
    市场研究: '覆盖细分场景、社区分布与观点分化，提炼可验证的市场切入点与边界条件',
  }

  return {
    terms,
    intent,
    anchors,
    template,
    strictHint,
    recommendedOperators: opMap[intent],
    strategySummary: summaryMap[intent],
  }
}
