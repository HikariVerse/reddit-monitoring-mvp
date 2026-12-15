import { Component, type ReactNode } from 'react'
import { BookOpen, RefreshCw } from 'lucide-react'

type Props={children:ReactNode; location?:string; lang?:string}
type State={failure:'load'|'render'|null}

/** Keep navigation usable during a chunk deployment, never replay a submission. */
export class PageBoundary extends Component<Props,State>{
  state:State={failure:null}
  static getDerivedStateFromError(error:unknown):State{
    const message=error instanceof Error ? error.message : ''
    return {failure:/dynamically imported module|loading chunk|importing a module script|module script failed|css preload|chunkloaderror/i.test(message)?'load':'render'}
  }
  componentDidUpdate(previous:Props){
    if(this.state.failure&&this.props.location!==previous.location)this.setState({failure:null})
  }
  render(){
    const {failure}=this.state
    if(!failure)return this.props.children
    const en=this.props.lang==='en'
    const title=failure==='load'?(en?'Could not load this page':'页面暂时未加载成功'):(en?'Could not display this page':'此页暂时无法显示')
    return <section role="alert" className="ds-page" style={{maxWidth:660,margin:'6vh auto',padding:'20px clamp(16px,4vw,40px)'}}>
      <h2 style={{fontSize:22,lineHeight:1.4,fontWeight:650,marginBottom:12}}>{title}</h2>
      <p style={{lineHeight:1.8,color:'var(--muted)',marginBottom:20}}>
        {failure==='load'?(en?'Check your connection. A new version may be available. ':'请检查网络，页面也可能刚刚更新。'):null}
        {en?'Reloading can discard unsaved edits. No action will be resubmitted automatically.':'重新加载可能丢失未保存的编辑。已提交的操作不会自动重发。'}
      </p>
      <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
        <button type="button" className="ds-btn ds-btn--primary" onClick={()=>window.location.reload()}><RefreshCw size={16}/>{en?'Reload page':'重新加载本页'}</button>
        <a href="/docs" target="_blank" rel="noopener" className="ds-btn ds-btn--ghost"><BookOpen size={16}/>{en?'Help center':'打开帮助中心'}</a>
      </div>
    </section>
  }
}
