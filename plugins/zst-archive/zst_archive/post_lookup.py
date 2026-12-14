"""Optional, immutable Arrow lookup for sparse post detail reads after sampling.

Build offline from verified monthly packages. Never changes the archive, counts,
filtering or sampling. Mount the output read-only on the worker only.
"""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from .packages import discover_packages

BLOCK = 256


def _identity(pkg):
    row = pkg.manifest.get("files", {}).get("corpus/posts.parquet", {})
    digest = row.get("sha256", "")
    if re.fullmatch("[a-f0-9]{64}", digest) and row.get("bytes") == pkg.posts_parquet.stat().st_size:
        return digest
    return None


def _filename(folder, digest):
    return Path(folder) / f"{digest}-{BLOCK}.arrow"


def build(pkg, folder):
    digest = _identity(pkg)
    if not digest:
        raise ValueError("A verified posts manifest is required")
    target = _filename(folder, digest)
    if target.is_file():
        return
    h = sha256()
    with pkg.posts_parquet.open("rb") as f:
        for chunk in iter(lambda: f.read(4 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != digest:
        raise ValueError("Posts checksum mismatch")
    source = pq.ParquetFile(pkg.posts_parquet)
    schema = source.schema_arrow.with_metadata({b"posts": digest.encode()})
    opts = pa.ipc.IpcWriteOptions(compression="zstd", use_threads=False)
    count = 0
    with NamedTemporaryFile(dir=folder, delete=False) as tmp:
        pending = Path(tmp.name)
    try:
        with pending.open("wb") as sink, pa.ipc.new_file(sink, schema, options=opts) as writer:
            for batch in source.iter_batches(batch_size=65536):
                if not batch.column("doc_id").equals(pa.array(range(count, count + len(batch)), type=batch.column("doc_id").type)):
                    raise ValueError("Sparse lookup requires ordered dense doc IDs starting at zero")
                for i in range(0, len(batch), BLOCK):
                    writer.write_batch(batch.slice(i, BLOCK))
                count += len(batch)
        with pending.open("rb") as mm:
            f = pa.ipc.open_file(mm)
            if f.num_record_batches != (count + BLOCK - 1) // BLOCK:
                raise ValueError("Unexpected block boundaries")
        del f
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print(pkg.month, count, target.stat().st_size, flush=True)


def fetch(packages, by_month, workers, *, as_arrow=False):
    folder = os.getenv("ARCHIVE_POST_LOOKUP")
    if not folder:
        return None

    def read(item):
        month, ids = item
        digest = _identity(packages[month])
        if not digest:
            return None
        target = _filename(folder, digest)
        if not target.is_file():
            return None
        blocks = defaultdict(list)
        for doc_id in ids:
            blocks[doc_id // BLOCK].append(doc_id)
        rows = []
        with pa.memory_map(str(target), "r") as mm:
            reader = pa.ipc.open_file(mm, options=pa.ipc.IpcReadOptions(use_threads=False))
            if (reader.schema.metadata or {}).get(b"posts") != digest.encode():
                return None
            for block, keys in sorted(blocks.items()):
                batch = reader.get_batch(block)
                part = pc.take(batch, pa.array([k % BLOCK for k in keys]))
                if as_arrow:
                    if part.column("doc_id").to_pylist() != keys:
                        return None
                    rows.append(part)
                    continue
                for key, row in zip(keys, part.to_pylist(), strict=True):
                    if row["doc_id"] != key:
                        return None
                    rows.append(dict(row, month=month, is_truncated=bool(row.get("is_truncated"))))
        if as_arrow:
            table = pa.Table.from_batches(rows).combine_chunks()
            return table.append_column("month", pa.repeat(pa.scalar(month), len(table)))
        return rows

    try:
        with ThreadPoolExecutor(max_workers=max(1, min(workers, len(by_month)))) as pool:
            batches = list(pool.map(read, by_month.items()))
        if any(b is None for b in batches):
            return None
        if as_arrow:
            return pa.concat_tables(batches)
        return sorted((row for b in batches for row in b),
                      key=lambda r:(r["created_utc"] is None, -(r["created_utc"] or 0), r["month"], r["doc_id"]))
    except (OSError, ValueError, IndexError, KeyError, pa.ArrowException):
        return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--with-comments", action="store_true", help="Also index all replies for sparse thread reads")
    args = parser.parse_args()
    args.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    for package in discover_packages(args.archive, contain_paths=True):
        build(package, args.folder)
        if args.with_comments:
            from .comment_lookup import build as build_comments
            build_comments(package, args.folder)
