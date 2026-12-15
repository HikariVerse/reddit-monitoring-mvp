import { randomUUID } from "node:crypto";
import { ExplorePanelId, type ExploreAnalyzeResponse, type ExploreProgressResponse,
  type ExploreSourceProgress } from "../../../packages/contracts/src/explore";

type Platform = ExploreSourceProgress["platform"];
type Progress = Omit<ExploreSourceProgress,"platform">;
type Runtime = { enabled: boolean; url?: URL; token?: string };
const runs = new Map<string, ExploreProgress>();
const totalPanels = ExplorePanelId.anyOf.length;
const initial = (): Progress => ({
  stage: "retrieving", activity: "preparing", stageLabel: "正在准备资料范围", percent: 0,
  completedPanels: [], totalPanels, currentPanel: null, rawDocuments: null, analyzedDocuments: null, elapsedMs: 0,
});

function runKey(actorId: string, runId: string) {
  return JSON.stringify([actorId, runId]);
}

const terminal = (state: Progress) => state.stage === "completed" || state.stage === "unavailable";
const rank = (state: Progress) => terminal(state) ? 4 :
  Math.max(0, ["retrieving", "ingesting", "computing_panels", "finalizing"].indexOf(state.stage));

// The browser supplies only its own run ID. Random per-attempt worker IDs prevent a replay,
// retry or parallel source from observing another attempt's cached progress.
export class ExploreProgress {
  readonly workerId = randomUUID();
  private readonly started = Date.now();
  private readonly children = new Map<Platform, ExploreProgress>();
  private state = initial();
  private delegated = false;
  private inFlight?: Promise<void>;
  studyId?: string;
  private readonly timing:NonNullable<Progress["timing"]> = {};

  record(key:keyof NonNullable<Progress["timing"]>, start:number) {
    this.timing[key]=(this.timing[key]??0)+Math.max(0,Date.now()-start);
  }

  constructor(private readonly controller = new AbortController()) {}
  get signal() { return this.controller.signal; }

  cancel() {
    if (terminal(this.state) || this.state.stage==='finalizing') return false;
    this.controller.abort();
    this.finish();
    for (const child of this.children.values()) child.finish();
    return true;
  }

  source(platform: Platform) {
    const child = new ExploreProgress(this.controller);
    this.children.set(platform, child);
    return child;
  }

  update(patch: Partial<Progress> & { delegatedToPython?: boolean }) {
    const { delegatedToPython, ...data } = patch;
    if (terminal(this.state)) return;
    if (delegatedToPython !== undefined) this.delegated = delegatedToPython;
    this.state = { ...this.state, ...data, percent: Math.max(this.state.percent, data.percent ?? 0),
      elapsedMs: Date.now() - this.started };
  }

  finish(result?: ExploreAnalyzeResponse) {
    if (terminal(this.state)) return;
    if (!result) {
      this.update({ delegatedToPython:false, stage:"unavailable", activity:this.signal.aborted?"cancelled":"unavailable",
        stageLabel:this.signal.aborted?"已取消":"此来源暂不可用", currentPanel:null });
      return;
    }
    this.studyId=result.studyId;
    if (!this.children.size && result.platformStudies?.length) {
      for (const {platform, study} of result.platformStudies) {
        const lane = this.source(platform);
        lane.update({ cached:this.state.cached });
        lane.finish(study ?? undefined);
      }
    }
    const {rawDocuments, analyzedDocuments, coverage} = result.sourceProfile;
    const panels = result.panels.map(p=>p.panel_id);
    this.update({ delegatedToPython:false, stage:"completed", percent:100,
      activity: analyzedDocuments ? "completed" : "empty",
      stageLabel:analyzedDocuments ? "分析完成" : "没有入选样本", currentPanel:null,
      completedPanels:panels, totalPanels:panels.length || totalPanels,
      ...(coverage?.archiveMatchedPosts != null ? {archiveMatches:coverage.archiveMatchedPosts} : {}),
      // For multiple sources these values have different units. Show them only per source.
      rawDocuments:this.children.size ? null : rawDocuments, analyzedDocuments:this.children.size ? null : analyzedDocuments });
  }

  private async refresh(bridge: Runtime) {
    if (!this.delegated || !bridge.enabled || !bridge.url || !bridge.token) return;
    try {
      const res = await fetch(new URL("analyze/progress?runId=" + this.workerId, bridge.url), {
        redirect:"error", signal:AbortSignal.timeout(1400), headers:{ authorization:"Bearer " + bridge.token },
      });
      if (!res.ok) return;
      const {runId, sources: _sources, ...remote} = await res.json() as ExploreProgressResponse;
      if (!this.delegated || runId !== this.workerId || !Number.isInteger(remote.percent)) return;
      // R4 may finish before reference checks and saving the study have completed.
      if (remote.stage === "completed") {
        this.update({ ...remote, stage:"finalizing", activity:"saving", stageLabel:"正在整理证据", percent:98 });
      } else if (rank(remote) >= rank(this.state) && remote.percent >= this.state.percent &&
          Array.isArray(remote.completedPanels) && this.state.completedPanels.every(id=>remote.completedPanels.includes(id))) {
        this.update({...remote, percent:Math.min(98, remote.percent)});
      }
    } catch { /* Keep the last observed milestone through a transient polling error. */ }
  }

  async snapshot(bridge: Runtime): Promise<Progress & {sources?: ExploreSourceProgress[]}> {
    if (this.delegated) {
      this.inFlight ??= this.refresh(bridge).finally(()=>{this.inFlight=undefined;});
      await this.inFlight;
    }
    const sources = await Promise.all([...this.children].map(async ([platform,child])=>({
      platform, ...await child.snapshot(bridge),
    })));
    const state = { ...this.state, timing:{...this.timing}, elapsedMs:terminal(this.state) ? this.state.elapsedMs : Date.now()-this.started };
    if (!sources.length) return state;
    if (terminal(state) || state.stage === "finalizing") return {...state,sources};
    // Each source has equal weight. Reserve the last 5% for cross-checks and persistence.
    // Completing an unavailable lane ends its work without claiming that any panel was computed.
    const active = sources.filter(s=>!terminal(s)).sort((a,b)=>rank(a)-rank(b) || a.percent-b.percent);
    const next = active[0];
    const fraction = sources.reduce((sum,s)=>sum+(terminal(s)?100:s.percent),0)/sources.length;
    const available = sources.filter(s=>s.stage!=="unavailable");
    const intersection = available[0]?.completedPanels.filter(id=>available.every(s=>s.completedPanels.includes(id))) ?? [];
    return {...state,sources,stage:next?.stage ?? "finalizing", activity:next?.activity ?? "synthesizing",
      stageLabel:next?.stageLabel ?? "正在核对来源与证据", currentPanel:next?.currentPanel ?? null,
      percent:Math.max(state.percent,Math.floor(0.95*fraction)), completedPanels:intersection };
  }
}

export function startExploreProgress(actorId: string, runId?: string) {
  if (!runId) return;
  const key = runKey(actorId,runId);
  const progress = new ExploreProgress();
  runs.delete(key);
  runs.set(key,progress);
  if (runs.size>128) runs.delete(runs.keys().next().value!);
  return progress;
}

export async function readExploreProgress(bridge:Runtime, actorId:string, runId:string):Promise<ExploreProgressResponse> {
  const key = runKey(actorId,runId);
  const job = runs.get(key);
  const snapshot = job ? await job.snapshot(bridge) : initial();
  if (runs.get(key) !== job) return {runId, ...initial()};
  return {runId, ...snapshot, tracked:!!job, ...(job?.studyId?{studyId:job.studyId}:{})};
}

export function cancelExploreProgress(actorId:string,runId:string) {
  return runs.get(runKey(actorId,runId))?.cancel() ?? false;
}
