import type { LabSnapshotEntry } from '../adapters/mockFetch';
import newsSmall from './snapshots/news-small.json';
import redditChatgpt from './snapshots/reddit-chatgpt.json';
import redditOpenEar from './snapshots/reddit-open-ear.json';
import combinedChatgpt from './snapshots/combined-chatgpt.json';
import {
  SIMULATED_EMPTY_RESPONSE,
  SIMULATED_LONG_LABELS_RESPONSE,
  SIMULATED_PARTIAL_MISSING_RESPONSE,
} from './edgeCases';

interface RawSnapshotFile {
  label: string;
  response: LabSnapshotEntry['response'];
  evidenceByKey: Record<string, unknown>;
}

function fromRealSnapshot(id: string, description: string, raw: RawSnapshotFile): LabSnapshotEntry {
  return {
    id,
    label: raw.label,
    kind: 'real',
    description,
    response: raw.response,
    evidenceByKey: raw.evidenceByKey ?? {},
  };
}

export const LAB_DATASETS: LabSnapshotEntry[] = [
  fromRealSnapshot(
    'reddit-chatgpt',
    '真实 R4 归档（2026-08~10）大规模 Reddit 讨论快照，覆盖 P01–P14 全部面板',
    redditChatgpt as unknown as RawSnapshotFile,
  ),
  fromRealSnapshot(
    'reddit-open-ear',
    '真实 R4 归档电商消费品研究（Open-ear Headphones），包含品牌、场景与价格带',
    redditOpenEar as unknown as RawSnapshotFile,
  ),
  fromRealSnapshot(
    'news-small',
    '真实资讯信息流极小样本（AI），用于验证稀疏时间序列与精简卡降级',
    newsSmall as unknown as RawSnapshotFile,
  ),
  fromRealSnapshot(
    'combined-chatgpt',
    '真实跨平台联合研究（资讯 + Reddit + X），用于验证平台切换与对比视图',
    combinedChatgpt as unknown as RawSnapshotFile,
  ),
  {
    id: 'sim-empty',
    label: '[模拟] 空结果（零命中）',
    kind: 'simulated',
    description: '模拟数据：0 篇匹配样本，验证空状态引导与降级提示',
    response: SIMULATED_EMPTY_RESPONSE,
    evidenceByKey: {},
  },
  {
    id: 'sim-partial',
    label: '[模拟] 部分指标缺失',
    kind: 'simulated',
    description: '模拟数据：P06/P12/P13 缺失或不可用，验证自适应折叠行为',
    response: SIMULATED_PARTIAL_MISSING_RESPONSE,
    evidenceByKey: {},
  },
  {
    id: 'sim-long-labels',
    label: '[模拟] 复杂超长标签',
    kind: 'simulated',
    description: '模拟数据：超长品牌名、社区名与多词短语，验证图表与卡片防溢出',
    response: SIMULATED_LONG_LABELS_RESPONSE,
    evidenceByKey: {},
  },
];
