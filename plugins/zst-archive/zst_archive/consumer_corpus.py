"""Read the comment population before daily post sampling and OP/vote ranking.

The structured daily study remains the control. This branch is qualitative:
it retains a deterministic background, direct product mentions, outcomes and
late follow-ups. It never contributes to the daily-study denominators.
"""
from collections import defaultdict
import re

def collect(con,packages,workers,spec,comments_union,comments_params,posts_union,posts_params,total,verified):
    from .comment_lookup import fetch as replies
    from .post_lookup import fetch as heads
    # Bounded by threads before text is materialized. matched_keys already enforces
    # all date, community, Boolean, permission and exclusion constraints.
    con.execute("""CREATE TEMP TABLE review_keys AS
      SELECT month,doc_id FROM matched_keys ORDER BY hash('research',month,doc_id),month,doc_id LIMIT 12000""")
    keys=defaultdict(list)
    for month,doc in con.execute("SELECT month, doc_id FROM review_keys").fetchall():keys[month].append(doc)
    comments=verified.get('check_comments')
    posts=verified.get('check_posts')
    if comments is None:comments=replies(packages,keys,workers)
    if posts is None:posts=heads(packages,keys,workers,as_arrow=True)
    if comments is not None:
        con.register('review_comments',comments)
        comments_union,comments_params="SELECT * FROM review_comments",[]
    if posts is not None:
        con.register('review_posts',posts)
        posts_union,posts_params="SELECT * FROM review_posts",[]
    # SQL values, including user terms, never enter the SQL expression.
    anchors=[re.escape(t.strip()) for t in spec.consumer_terms if re.search('[a-zA-Z0-9]{2}',t)]
    anchored=r'(?i)\b(?:'+'|'.join(anchors[:16])+r')\b' if anchors else 'a^'
    con.execute(f"""CREATE TEMP TABLE review_raw AS
      SELECT c.month,c.post_doc_id,c.comment_id,c.author_key,c.created_utc,c.parent_key,c.body,c.is_op,
        regexp_matches(c.body,?) AS direct,
        regexp_matches(c.body, '(?i)\\b(i|we|my|our|mine)\\b') AS firsthand,
        regexp_matches(c.body, '(?i)\\b(because|instead|after|until|despite|since|unless|except|switched|returned|replaced|refund|stopped|failed|fixed|wish|forced|finally|compared|versus|prefer|bought|paid|had to|gave up|ended up|again|sent it back)\\b') AS experience
      FROM ({comments_union}) c JOIN review_keys k ON c.month=k.month AND c.post_doc_id=k.doc_id
      WHERE c.body IS NOT NULL AND length(trim(c.body))>=15 AND trim(c.body) NOT IN ('[removed]','[deleted]')
        AND (? IS NULL OR c.created_utc>=?) AND (? IS NULL OR c.created_utc<?)
      """,[anchored,*comments_params,*spec.consumer_window])
    count=con.execute("SELECT count(*) FROM review_raw").fetchone()[0]
    # Equal opportunity for minority threads. Explicit mentions and contextual
    # accounts alternate with an independent control; score is not read.
    cur=con.execute("""WITH ranked AS (
       SELECT *, row_number() over(partition by month,post_doc_id
          order by (firsthand and experience) desc,direct desc,is_op desc,created_utc desc,comment_id) AS within_thread,
          row_number() over(partition by month,post_doc_id order by created_utc desc,comment_id) AS latest
       FROM review_raw
      ), diverse AS (
        SELECT *,case when within_thread=1 and direct then 'product'
                      when within_thread=1 and firsthand and experience then 'outcome'
                      when latest=1 and is_op then 'followup'
                      else 'background' end as lane FROM ranked
      )
      SELECT * FROM diverse
      ORDER BY row_number() over(partition by lane order by within_thread,hash(comment_id),month,comment_id),lane
      LIMIT ?""",[min(8000,max(400,spec.limit*5))])
    fields=[d[0] for d in cur.description]
    comments=[dict(zip(fields,row)) for row in cur.fetchall()]
    cur=con.execute(f"""SELECT month,doc_id,content_key,community,created_utc,author_key,title,body
      FROM ({posts_union}) AS p SEMI JOIN (SELECT DISTINCT month,post_doc_id FROM review_raw)
      AS r ON p.month=r.month AND p.doc_id=r.post_doc_id ORDER BY month,doc_id""",posts_params)
    fields=[d[0] for d in cur.description]
    wanted={(r['month'],r['post_doc_id']) for r in comments}
    posts=[dict(zip(fields,row)) for row in cur.fetchall() if (row[0],row[1]) in wanted]
    return dict(comments=comments,posts=posts,total=total,considered=sum(map(len,keys.values())),eligible=count)

def build(corpus,baseline,main,context,config,check):
    """Separate membership registry; no qualitative evidence enters BI numerators."""
    from analysis_core import InputDocument,Study
    from dataclasses import replace
    from .consumer import extract,OTHER,VACUUM
    docs=[]
    parents={}
    baseline_keys={(r['month'],r['comment_id']) for r in baseline.comments}
    extras=set()
    is_vacuum=VACUUM.search(str(context.get('query') or ''))
    excluded=[s for s in context.get('exclusions',[]) if s]
    def exclude(text):
        return (is_vacuum and OTHER.search(text)) or any(s.casefold() in text.casefold() for s in excluded)
    def add(row,kind,doc,thread,group,text):
        docs.append(InputDocument(source_id='reddit_archive',source_type='reddit_archive',
          dataset_id='consumer:'+main.data_version[:32],document_id=doc,thread_id=thread,kind=kind,
          author_key=row.get('author_key') or '',parent_id=row.get('parent_key') or '',
          group=group,created_utc=row.get('created_utc'),title=(row.get('title') or ''),text=text))
    for r in corpus['posts']:
        key=r['month'],r['doc_id']
        group=r.get('community') or ''
        text=((r.get('title') or '')+'\n\n'+(r.get('body') or '')).strip()
        if exclude(text) or (is_vacuum and 'lawnmower' in group.lower()):continue
        thread=f"{r['month']}:{r['doc_id']}"
        parents[key]=(thread,group)
        if text:add(r,'post',thread,thread,group,text)
    for r in corpus['comments']:
        key=r['month'],r['post_doc_id']
        if key not in parents or exclude(r['body']):continue
        thread,group=parents[key]
        doc=f"{r['month']}:c:{r['comment_id']}"
        add(r,'comment',doc,thread,group,r['body'].strip())
        if (r['month'],r['comment_id']) not in baseline_keys:extras.add(doc)
    if not docs:return None
    lens=Study.ingest(docs,data_version=main.data_version+':comment-first-v1',config=replace(config,group_by='group',identity_only=False),
        admission_context=context,encoder=main.encoder,checkpoint=check)
    # Context explicitly separated from product facts. Unattributed replies are
    # candidates for exploration only and never inherit brand, issue or outcome.
    core=set(lens.core)
    eligible={lens.rows[i]['thread_id'] for i in core if lens.rows[i]['kind']=='post'}
    contextual=[i for i,r in enumerate(lens.rows) if i not in core and r.get('scope_role')=='unknown'
        and r['kind']=='comment' and r['thread_id'] in eligible and not r['admission'].startswith('excluded:')]
    if not core:return None
    if context.get('width')=='exact':contextual=[]
    lens._artifacts['research_context_pool']=contextual
    main._artifacts['consumer_corpus']=lens
    lens._artifacts['extra_comments']=extras
    result=extract(lens,context)
    if result:
        added={i for i in core if lens.rows[i]['source_document_id'] in extras}
        result['population']=dict(threads=corpus['total'],considered=corpus['considered'],eligible=corpus['eligible'],
           read=len(corpus['comments']),baseline=len(baseline.comments),additional=len(added),contextual=len(contextual),
           **({'ref':lens.evidence(added,consumer_extra=True)} if added else {}))
    return result
