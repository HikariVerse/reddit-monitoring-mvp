"""Require an aligned witness for the target action, including nominal events."""
from common import *
def witness(quote,past):
    s=quote.lower().replace('’',"'")
    v=past.lower().strip()
    if not v:return ''
    if re.search(r"\b(?:if|would|might|could|never|haven't|hasn't|hadn't|didn't|wouldn't)\b[^.!?,;]{0,38}\b"+re.escape(v)+r'\b',s):return ''
    if re.search(r"\bnot(?:\s+\w+){0,2}\s+"+re.escape(v)+r'\b',s):return ''
    if re.search(r'\b'+re.escape(v)+r'\b',s):return '动作完成式'
    if not re.fullmatch('[a-z]{4,}ed',v):return ''
    roots=sorted({v[:-2],v[:-1],re.sub('ied$','y',v)})
    noun='(?:'+'|'.join(map(re.escape,roots))+')'
    done=r'\b(?:did (?:do|complete|process|perform|record)|completed|processed|recorded|confirmed|performed|issued|finalized|accepted|approved and processed|(?:scans?|scanned|logs?|logged|marked|registered) (?:it |this |that )?(?:in )?as) (?:the |a |an |my |our |their )?'+noun+r'\b'
    if re.search(done,s) and not re.search(r"\b(?:if|never|not|would|might|can't|haven't|hasn't|didn't|wasn't|couldn't|awaiting)\b",s):return '办理记录'
    return ''
def apply_predicate(doc):
    spec=doc['predicate']
    for x in doc['facts']:
        if x.get('inherited') or x.get('duplicateOf') or x['mode']!='已行动' or x.get('match') not in ['直接','同串']:continue
        if x.get('exclude') not in (None,'没有完成动作短语','短引未命中必要行为'):continue
        kind=witness(x['quote'],spec['past'])
        if kind:
            x.pop('exclude',None)
            x.update(step=spec['verb'],effect='',witness=kind)
        else:x.update(exclude='短引未命中必要行为',step='',effect='')
