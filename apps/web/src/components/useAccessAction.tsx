import {useEffect,useRef,useState} from 'react';
import {formatApiError,isMfaRequiredError} from '../api/hooks';
import {useI18n} from '../i18n/translations';
import {InlineMfaStepUp} from './InlineMfaStepUp';

type Action={label:string; submit:()=>Promise<void>};

// Store only the specific pending action in the current panel. Navigating away
// during verification must not resume the action from a stale browser session.
export function useAccessAction() {
  const {t}=useI18n();
  const mounted=useRef(false);
  const locked=useRef(false);
  const [busy,setBusy]=useState(false);
  const [pending,setPending]=useState<Action>();
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const noticeRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    if (pending || error || notice) noticeRef.current?.scrollIntoView({block:'nearest'});
  },[pending,error,notice]);
  async function run(action:Action,verified=false) {
    if (!mounted.current || locked.current || (pending && !verified)) return;
    locked.current=true;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await action.submit();
      setNotice(action.label+t(' · Done',' · 已完成'));
      setPending(undefined);
    } catch (e) {
      if (!verified && isMfaRequiredError(e)) setPending(action);
      else {
        setPending(undefined);
        setError(action.label+' · '+formatApiError(e));
      }
    } finally {
      setBusy(false);
      locked.current=false;
    }
  }
  return {blocked:busy || Boolean(pending),run,feedback:<div ref={noticeRef}>
    {pending && <><strong>{pending.label}</strong>
      <InlineMfaStepUp onVerified={()=>run(pending,true)} onCancel={()=>setPending(undefined)}/></>}
    {error && <div role="alert" className="wb-alert wb-alert--error">{error}</div>}
    {notice && <div role="status" className="wb-alert wb-alert--success">{notice}</div>}
  </div>};
}
