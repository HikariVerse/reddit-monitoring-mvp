"""Read-only cross-category benchmark. Emits aggregate diagnostics, no raw text."""

from pathlib import Path
import sys, time, os, json
from types import SimpleNamespace
import duckdb

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root / "analytics_core")]
from zst_archive.consumer import extract
from model_runtime import PotionINT8Encoder
from zst_archive.consumer_retrieval import device


def run():
    d = duckdb.connect()
    d.execute("set threads=5; set memory_limit='2GB'")
    print("devices", device(), device("nli-"), flush=True)
    enc = PotionINT8Encoder(os.environ["EXPLORE_POTION_MODEL_DIR"])
    root = Path(os.environ["ARCHIVE_ROOT"])
    batches = []
    for f in sorted(root.glob("*/corpus/comments.parquet")):
        posts = str(f.with_name("posts.parquet"))
        batches.extend(
            d.execute(
                """select community,post_doc_id,author_key,c.body,c.created_utc
          from read_parquet(?) c join (select doc_id,community from read_parquet(?) where community in
          ('robotvacuums','roborock','dreame_tech','ecovacs','mova_robotvacuum','roomba',
           'headphones','earbuds','runningshoegeeks','askrunningshoegeeks','ecoflow_community','jackery','bluetti')) p
           on p.doc_id=c.post_doc_id where c.body is not null order by c.comment_id""",
                [str(f), posts],
            ).fetchall()
        )
    for topic, groups, purposes in [
        (
            "扫地机器人",
            {"robotvacuums", "roborock", "dreame_tech", "ecovacs", "mova_robotvacuum", "roomba"},
            ["为什么退货", "why were products sent back?"],
        ),
        ("耳机", {"headphones", "earbuds"}, ["购买取舍", "换品牌的原因"]),
        ("跑鞋", {"runningshoegeeks", "askrunningshoegeeks"}, ["为什么退货", "需求"]),
        ("便携电源", {"ecoflow_community", "jackery", "bluetti"}, ["售后处理是否有效", "兼容风险"]),
    ]:
        rows = [
            dict(text=t, kind="comment", thread_id=(g, p), group=g, created_utc=stamp, author_key=a)
            for g, p, a, t, stamp in batches
            if g in groups
        ]
        if not rows:
            continue
        study = SimpleNamespace(
            rows=rows,
            core=range(len(rows)),
            encoder=enc,
            embed=lambda x, n: enc.encode(x, batch_size=128, max_tokens=n),
            evidence=lambda ids, **kwargs: dict(id=str(ids[0]), member_count=len(ids)),
        )
        for q in purposes:
            start = time.perf_counter()
            out = extract(study, dict(query=topic, purpose=q))
            trace = out["trace"]
            assert all(
                e["quote"] in rows[int(e["ref"]["id"])]["text"] for e in out["examples"] + trace["matches"]
            )
            print(
                json.dumps(
                    dict(
                        product=topic,
                        purpose=q,
                        task=out["task"],
                        n=len(rows),
                        seconds=round(time.perf_counter() - start, 2),
                        evidence=len(out["examples"]),
                        claims=out["counts"],
                        topics=[c["term"] for c in trace["clusters"]],
                        retrieval={k: v for k, v in trace.items() if k not in ("matches", "clusters")},
                    ),
                    ensure_ascii=False,
                ),
                flush=True,
            )


if __name__ == "__main__":
    run()
