"""Run from repository root with Python + duckdb. Prints aggregates only by default."""

import sys, re, time
from pathlib import Path
import duckdb as d

root = Path(sys.argv[1] if len(sys.argv) > 1 else "D:/reddit-data/open-packages")
months = ["2026-08", "2026-09", "2026-10"]
start = time.perf_counter()
d.sql("set threads=6; set memory_limit='3GB'")
for m in months:
    folder = root / m / "corpus"
    posts = d.read_parquet(str(folder / "posts.parquet"))
    comments = d.read_parquet(str(folder / "comments.parquet"))
    print(
        m,
        posts.shape[0],
        comments.shape[0],
        "OP",
        d.sql("select sum(is_op) from comments").fetchone()[0],
    )
    d.sql(
        """create or replace temp table p as select doc_id,community,title,reported_comments,
        is_truncated,body as post_text,created_utc as pt,author_key as poster from posts
        where community in ('robotvacuums','roborock','dreame_tech','ecovacs','mova_robotvacuum','roomba')"""
    )
    d.sql(
        f"""create temp table t{m[-2:]} as select '{m}' as m,p.*,c.*
        from p left join comments c on doc_id=post_doc_id"""
    )
d.sql(
    "create view t as select * from t08 union all select * from t09 union all select * from t10"
)
print("Read seconds", round(time.perf_counter() - start, 2))

d.sql(
    """create temp table threads as
 select m,doc_id,community,any_value(title) title,any_value(reported_comments) n,
 any_value(is_truncated) trunc,count(body) k,countif(is_op) op,
 lower(any_value(concat_ws(' ',title,post_text))) post,
 lower(string_agg(body,' ')) replies
 from t group by 1,2,3"""
)


def show(sql):
    for r in d.sql(sql).fetchall():
        print(*r)


print("community posts reported archived op empty no_peer truncated distinct_text")
show(
    "select coalesce(community,'ALL'),count(*),sum(n),sum(k),sum(op),countif(k=0),countif(k=op),sum(trunc),count(distinct post) from threads group by rollup(community) order by 2 desc"
)
patterns = [
    r"\b(return(s|ing|ed)?|refund\w*)\b",
    r"\b(hair|fur|tangl\w*)\b",
    r"\b(carpet\w*|rugs?)\b",
    r"\b(stuck|trapped)\b",
    r"\b(smell\w*|odor\w*|stink\w*)\b",
    r"\b(leak\w*)\b",
    r"\b(clog\w*|blockage\w*)\b",
    r"\b(threshold\w*)\b",
]
print(
    "union post replies replies_only general_forum / comments op author_keys peer_threads"
)
for pat in patterns:
    print(pat)
    show(
        f"""with x as (select *, regexp_matches(post,'{pat}') a,coalesce(regexp_matches(replies,'{pat}'),false) b from threads)
 select countif(a or b),sum(a),sum(b),countif(b and not a),countif(a or b) filter(community='robotvacuums') from x"""
    )
    show(
        f"""select count(*),sum(is_op),count(distinct author_key),count(distinct (m,doc_id)) filter(not is_op) from t where regexp_matches(lower(body),'{pat}')"""
    )

d.sql(
    r"""create temp table hits as select row_number() over(order by m,doc_id,created_utc,comment_id) as idx,* from t where regexp_matches(lower(body),'\breturned\b')"""
)

show(
    "select count(*),count(distinct (m,doc_id)),count(distinct author_key),sum(is_op) from hits"
)
show(
    "select count(distinct poster),count(distinct title) from t where m='2026-10' and doc_id in (2979148,7983343)"
)
show(
    "select count(distinct poster) from t where (m='2026-08' and doc_id in (6416959,6416966,8202315)) or (m='2026-10' and doc_id=7983162)"
)
show(
    """select m,count(*),sum(k),sum(op),countif(k=op) from threads group by m order by m"""
)
d.sql(
    r"""create temp table region as select * from threads where regexp_matches(concat_ws(' ',post,replies),'\b(region\w*|geo.?block\w*|mainland china|geo.?lock\w*|china version|chinese version)\b')"""
)
show("select count(*) from region")


sys.path.insert(0, "plugins/zst-archive/analytics_core")
from research.intents import classify

rows = []
for month, doc, cid, op, body in d.sql(
    "select m,doc_id,comment_id,is_op,body from t where body is not null order by m,doc_id,created_utc,comment_id"
).fetchall():
    hit = next((h for h in classify(body) if h["intent"] == "退货退款"), None)
    if not hit:
        continue
    rows.append((month, doc, cid, op, body))

print(
    "classified comments, threads, OP",
    len(rows),
    len(set(r[:2] for r in rows)),
    sum(r[3] for r in rows),
)
print(
    "returned subset classified",
    sum(bool(re.search(r"\breturned\b", r[4], re.I)) for r in rows),
)
# Manual labels apply only to this fixed archive. Verify order before reuse.
if d.sql("select count(*) from hits").fetchone()[0] == 35:
    show(
        r"""with ranked as (
        select m,doc_id,comment_id,row_number() over(order by score desc,created_utc,comment_id) as r
        from t where regexp_matches(lower(body),'\b(return(s|ing|ed)?|refund\w*)\b'))
        select idx,r,regexp_matches(lower(concat_ws(' ',title,post_text)),'\b(return(s|ing|ed)?|refund\w*)\b')
        from hits join ranked using(m,doc_id,comment_id)
        where idx in (7,8,10,14,18,21,22,28,30,31) order by r"""
    )
print("Total seconds", round(time.perf_counter() - start, 2))
# Optional local evidence review. Contains original text. Do not share the output.
if "--review" in sys.argv:
    show("select idx,m,doc_id,is_op,title,body from hits order by idx")
    show("select m,doc_id,title,post,replies from region order by m,doc_id")
