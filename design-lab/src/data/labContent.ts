/**
 * Design Lab 内容样本集。
 *
 * 真实脱敏快照只覆盖单一平台（X）且标题全部为空，无法验证：
 * 多平台、长标题、长文本、低样本量与部分字段缺失等设计场景。
 *
 * 这里提供额外的**实验室合成**内容用于设计验证。所有合成条目都带
 * `__lab.synthetic = true` 与 `[Design Lab 合成]` 前缀，UI 与导出不得
 * 将其当作真实研究数据展示。
 */
import workbenchSnapshot from './snapshots/workbench-snapshot.json';

export type LabContentSetId =
  | 'real'
  | 'multi-platform'
  | 'long-text'
  | 'partial-missing'
  | 'low-sample'
  | 'empty';

type SnapshotItem = (typeof workbenchSnapshot.contentList.items)[number];
type Observation = SnapshotItem['observations'][number];

// JSON 推断只覆盖现有 X 样本，补齐合成样本允许的空值和跨平台字段。
export type LabContentRow = Omit<SnapshotItem, 'title' | 'author' | 'publishedAt' | 'media' | 'observations' | 'platformDetails'> & {
  title: string | null;
  author: {
    externalId: string; handle: string; displayName: string; url: string | null;
    location?: string | null; verified?: boolean; followersCount?: number; followingCount?: number;
  } | null;
  publishedAt: string | null;
  sourceGroup?: string;
  tier?: string;
  media: Array<{ type: string; url: string | null; previewUrl: string | null; altText: string | null; durationSeconds: number | null }>;
  observations: Array<Omit<Observation, 'metrics'> & { metrics: Record<string, number | null | undefined> }>;
  platformDetails: Record<string, unknown>;
  __lab?: { synthetic: true; note: string };
};

export interface LabContentSet {
  id: LabContentSetId;
  label: string;
  description: string;
  synthetic: boolean;
  items: LabContentRow[];
}

const realItems: LabContentRow[] = workbenchSnapshot.contentList.items;

type LabInput = Partial<LabContentRow> & { sourceId?: string; metrics?: Record<string, number> };

function labItem(partial: LabInput, index: number): LabContentRow {
  const id = partial.id ?? `lab-synthetic-${index}`;
  const fallbackTime = Date.parse('2026-11-20T09:00:00Z') + index * 3600_000;
  const { publishedAt = new Date(fallbackTime).toISOString() } = partial;
  const fetchedAt = new Date((publishedAt ? Date.parse(publishedAt) : fallbackTime) + 600_000).toISOString();
  return {
    id,
    platform: partial.platform ?? 'reddit',
    kind: partial.kind ?? 'post',
    externalId: partial.externalId ?? `lab-ext-${index}`,
    title: partial.title ?? null,
    text: partial.text ?? '',
    url: partial.url ?? `https://example.invalid/lab/${id}`,
    language: partial.language ?? 'en',
    author: partial.author !== undefined ? partial.author : {
      externalId: `lab-author-${index}`,
      handle: `lab_author_${index}`,
      displayName: `[Design Lab 合成] 作者 ${index}`,
      url: null,
      location: null,
      verified: false,
      followersCount: 0,
      followingCount: 0,
    },
    publishedAt,
    availability: partial.availability ?? 'available',
    references: [],
    media: partial.media ?? [],
    platformDetails: partial.platformDetails ?? {},
    firstFetchedAt: fetchedAt,
    lastFetchedAt: fetchedAt,
    observations: partial.observations ?? [
      {
        sourceId: partial.sourceId ?? `lab-source-${index}`,
        provider: 'design-lab',
        sourceObservedAt: null,
        fetchedAt,
        timeBasis: 'provider_snapshot',
        maturity: 'unknown',
        metrics: partial.metrics ?? { score: 0, reported_comments: 0 },
        evidenceKey: `lab-evidence-${index}`,
      },
    ],
    textState: partial.textState ?? 'full',
    __lab: { synthetic: true, note: 'Design Lab 合成内容，非真实研究数据' },
  };
}

const MULTI_PLATFORM: LabContentRow[] = [
  labItem(
    {
      platform: 'reddit',
      kind: 'post',
      title: '[Design Lab 合成] Open-ear 耳机在通勤场景下的佩戴稳定性讨论',
      text: '[Design Lab 合成] 多个社区提到长时间佩戴后的耳廓压迫感，也有人认为开放式结构在户外更安全。',
      language: 'en',
      sourceId: 'lab-source-reddit',
      metrics: { score: 128, reported_comments: 46, likes: 310 },
    },
    1,
  ),
  labItem(
    {
      platform: 'web',
      kind: 'article',
      title: '[Design Lab 合成] 2026 年开放式耳机市场季度观察',
      text: '[Design Lab 合成] 文章梳理了主要品牌的产品线更新节奏与价格带变化，并引用了多份公开财报。',
      language: 'zh',
      sourceId: 'lab-source-web',
      metrics: { score: 64, reported_comments: 0 },
      media: [{ type: 'image', url: null, previewUrl: null, altText: null, durationSeconds: null }],
    },
    2,
  ),
  labItem(
    {
      platform: 'x',
      kind: 'post',
      title: null,
      text: '[Design Lab 合成] 纯链接帖：没有标题，只有正文与外链，用于验证标题缺失时的降级展示。',
      language: 'en',
      sourceId: 'lab-source-x',
      metrics: { 'x.likes': 22, 'x.replies': 5, 'x.views': 940 },
    },
    3,
  ),
  labItem(
    {
      platform: 'youtube',
      kind: 'video',
      title: '[Design Lab 合成] 视频评测：三个价位段的开放式耳机对比',
      text: '[Design Lab 合成] 视频逐项对比了佩戴、续航与通话降噪，评论区集中讨论了续航差异。',
      language: 'ja',
      sourceId: 'lab-source-youtube',
      metrics: { views: 12800, reported_comments: 210 },
    },
    4,
  ),
  labItem(
    {
      platform: 'news',
      kind: 'article',
      title: '[Design Lab 合成] 供应链：开放式耳机声学组件产能变化',
      text: '[Design Lab 合成] 报道提到上游振膜供应商的产能调整可能影响下半年新品排期。',
      language: 'zh',
      sourceId: 'lab-source-news',
      metrics: { score: 41 },
    },
    5,
  ),
  labItem(
    {
      platform: 'reddit',
      kind: 'comment',
      title: null,
      text: '[Design Lab 合成] 评论：预算 80 美元以内更看重续航还是音质？',
      language: 'en',
      sourceId: 'lab-source-reddit',
      metrics: { score: 37, reported_comments: 12 },
    },
    6,
  ),
];

const LONG_TEXT: LabContentRow[] = [
  labItem(
    {
      platform: 'reddit',
      kind: 'post',
      title:
        '[Design Lab 合成] 超长标题压力测试：这是一条刻意写得非常长的标题，用于验证列表、抽屉与卡片在窄容器下的换行、截断与完整内容可访问途径是否稳定可靠，不会出现文字溢出或遮挡相邻控件的情况',
      text:
        '[Design Lab 合成] 这是一段刻意加长的正文，用于验证长文本在连续阅读、证据抽屉与详情页中的排版表现。' +
        '第一段讨论佩戴舒适度：开放式耳机在长时间通勤中耳廓压迫感较轻，但剧烈运动时稳固性下降明显。' +
        '第二段讨论续航：多数用户反馈单次续航在 7 到 10 小时之间，充电盒额外提供两次左右补电。' +
        '第三段讨论音质：低频表现普遍弱于入耳式，中高频清晰度被多数用户认可。' +
        '第四段讨论价格：80 到 150 美元是主流接受区间，超过 200 美元时用户会明确要求降噪与多设备连接。' +
        '第五段讨论售后：保修周期与配件可得性是影响复购的关键因素之一。' +
        '第六段补充：部分用户提到固件更新后连接稳定性改善，但也有人反馈更新后出现偶发断连。' +
        '第七段补充：对于戴眼镜的用户，镜腿与耳机后挂的冲突需要实际试戴才能判断。' +
        '第八段补充：儿童与耳道较小用户的适配性在多数评测中未被覆盖。',
      language: 'zh',
      sourceId: 'lab-source-reddit',
      metrics: { score: 512, reported_comments: 180, likes: 1200 },
    },
    1,
  ),
  labItem(
    {
      platform: 'web',
      kind: 'article',
      title:
        '[Design Lab 合成] 另一条超长标题：用于验证表格列、图表标签与筛选下拉中的长文本截断策略是否一致，并且省略号之外仍能通过提示或详情访问完整内容',
      text:
        '[Design Lab 合成] 长文本场景二：' +
        '用户在比较不同品牌时，最常提到的三个维度是续航、佩戴与通话质量。'.repeat(12),
      language: 'en',
      sourceId: 'lab-source-web',
      metrics: { score: 88 },
    },
    2,
  ),
  labItem(
    {
      platform: 'x',
      kind: 'post',
      title: null,
      text: '[Design Lab 合成] 无标题但正文很长：' + '这是一段用于验证长正文截断与换行的重复内容。'.repeat(24),
      language: 'en',
      sourceId: 'lab-source-x',
      metrics: { 'x.likes': 3, 'x.views': 120 },
    },
    3,
  ),
];

const PARTIAL_MISSING: LabContentRow[] = [
  labItem(
    {
      platform: 'reddit',
      kind: 'post',
      title: '[Design Lab 合成] 正文缺失：仅保留标题与来源',
      text: '',
      textState: 'missing',
      language: 'en',
      sourceId: 'lab-source-reddit',
      metrics: { score: 12 },
    },
    1,
  ),
  labItem(
    {
      platform: 'web',
      kind: 'article',
      title: null,
      text: '[Design Lab 合成] 标题缺失但正文完整，用于验证标题空值时的降级文案。',
      language: 'zh',
      sourceId: 'lab-source-web',
      metrics: { score: 20 },
    },
    2,
  ),
  labItem(
    {
      platform: 'x',
      kind: 'post',
      title: '[Design Lab 合成] 作者信息缺失',
      text: '[Design Lab 合成] 该条目的作者字段为空，用于验证作者缺失时的展示。',
      language: 'en',
      author: null,
      sourceId: 'lab-source-x',
      metrics: { 'x.likes': 1, 'x.views': 40 },
    },
    3,
  ),
  labItem(
    {
      platform: 'news',
      kind: 'article',
      title: '[Design Lab 合成] 摘要被截断',
      text: '[Design Lab 合成] 该条目正文处于 truncated 状态，仅保存开头片段。',
      textState: 'truncated',
      language: 'zh',
      sourceId: 'lab-source-news',
      metrics: { score: 7 },
    },
    4,
  ),
  labItem(
    {
      platform: 'reddit',
      kind: 'post',
      title: '[Design Lab 合成] 发布时间缺失',
      text: '[Design Lab 合成] 该条目没有 publishedAt，用于验证时间缺失与排序稳定性。',
      publishedAt: null,
      language: 'en',
      sourceId: 'lab-source-reddit',
      metrics: { score: 4 },
    },
    5,
  ),
];

const LOW_SAMPLE: LabContentRow[] = [
  labItem(
    {
      platform: 'reddit',
      kind: 'post',
      title: '[Design Lab 合成] 低样本场景：仅 2 条内容',
      text: '[Design Lab 合成] 用于验证低样本量下的统计提示、探索性标注与分母说明。',
      language: 'en',
      sourceId: 'lab-source-reddit',
      metrics: { score: 9, reported_comments: 2 },
    },
    1,
  ),
  labItem(
    {
      platform: 'x',
      kind: 'post',
      title: null,
      text: '[Design Lab 合成] 低样本场景第二条。',
      language: 'zh',
      sourceId: 'lab-source-x',
      metrics: { 'x.likes': 1, 'x.views': 15 },
    },
    2,
  ),
];

export const LAB_CONTENT_SETS: LabContentSet[] = [
  {
    id: 'real',
    label: '真实脱敏样本（仅 X，标题全空）',
    description: '来自真实 R4/PG 脱敏快照：单一平台、标题全部为 null，用于验证真实数据形态',
    synthetic: false,
    items: realItems,
  },
  {
    id: 'multi-platform',
    label: '[合成] 多平台混合',
    description: '合成数据：Reddit / Web / X / YouTube / News 多平台，含标题缺失条目',
    synthetic: true,
    items: MULTI_PLATFORM,
  },
  {
    id: 'long-text',
    label: '[合成] 长标题与长文本',
    description: '合成数据：超长标题与长正文，用于验证换行、截断与完整内容可访问途径',
    synthetic: true,
    items: LONG_TEXT,
  },
  {
    id: 'partial-missing',
    label: '[合成] 部分字段缺失',
    description: '合成数据：正文、标题、作者、发布时间分别缺失，textState 覆盖 missing / truncated',
    synthetic: true,
    items: PARTIAL_MISSING,
  },
  {
    id: 'low-sample',
    label: '[合成] 低样本量（2 条）',
    description: '合成数据：仅 2 条内容，用于验证低样本提示与分母说明',
    synthetic: true,
    items: LOW_SAMPLE,
  },
  {
    id: 'empty',
    label: '[合成] 空数据（0 条）',
    description: '合成数据：没有任何内容，用于验证空态引导与下一步操作',
    synthetic: true,
    items: [],
  },
];

export function getLabContentSet(id: string): LabContentSet {
  return LAB_CONTENT_SETS.find((set) => set.id === id) ?? LAB_CONTENT_SETS[0];
}
