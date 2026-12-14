"""Optional sparse reads from the verified archive, before ranking or phrase checks.

Unlike posts, a thread can span several compressed batches (and IDs may skip).
Keep the inclusive first/last thread of each batch in its Arrow file metadata.
No per-thread truncation is permitted here: verification and top-k require all replies.
"""
from bisect import bisect_left, bisect_right
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

BLOCK = 512
_FORMAT = b"comment-rows-v1"


def _identity(pkg):
    entry = pkg.manifest.get("files", {}).get("corpus/comments.parquet", {})
    digest = entry.get("sha256", "")
    if re.fullmatch("[a-f0-9]{64}", digest) and entry.get("bytes") == pkg.comments_parquet.stat().st_size:
        return digest
    return None


def _filename(folder, digest):
    return Path(folder) / f"comments-{digest}-{BLOCK}.arrow"


def _spans(source):
    bounds = []
    previous = -1
    for batch in source.iter_batches(columns=["post_doc_id"], batch_size=65536):
        ids = batch.column(0).to_numpy()
        if (batch.column(0).null_count or ids[0] < previous or ids[-1] > 0xffffffff
                or np.any(ids[1:] < ids[:-1])):
            raise ValueError("Comment lookup requires ordered, non-null UInt32 thread IDs")
        previous = int(ids[-1])
        bounds.extend((ids[i], ids[min(i+BLOCK, len(ids))-1]) for i in range(0, len(ids), BLOCK))
    return np.asarray(bounds, dtype="<u4").tobytes()


def build(pkg, folder):
    digest = _identity(pkg)
    if not digest:
        raise ValueError("A verified comments manifest is required")
    target = _filename(folder, digest)
    if target.is_file():
        return
    h = sha256()
    with pkg.comments_parquet.open("rb") as f:
        for chunk in iter(lambda: f.read(4 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != digest:
        raise ValueError("Comments checksum mismatch")
    source = pq.ParquetFile(pkg.comments_parquet)
    bounds = _spans(source)
    schema = source.schema_arrow.with_metadata({b"comments":digest.encode(), b"format":_FORMAT, b"spans":bounds})
    opts = pa.ipc.IpcWriteOptions(compression="zstd", use_threads=False)
    with NamedTemporaryFile(dir=folder, delete=False) as tmp:
        pending = Path(tmp.name)
    try:
        count = 0
        with pending.open("wb") as sink, pa.ipc.new_file(sink, schema, options=opts) as writer:
            for batch in source.iter_batches(batch_size=65536):
                for i in range(0, len(batch), BLOCK):
                    part = batch.slice(i, BLOCK)
                    writer.write_batch(part)
                    count += len(part)
        with pending.open("rb") as mm:
            reader = pa.ipc.open_file(mm)
            if (reader.num_record_batches * 8 != len(bounds)
                    or count != source.metadata.num_rows or reader.schema.metadata[b"spans"] != bounds):
                raise ValueError("Invalid comment lookup boundaries")
        del reader
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print(pkg.month, "comments", count, target.stat().st_size, flush=True)


def _read_month(pkg, folder, ids):
    digest = _identity(pkg)
    if not digest:
        return None
    target = _filename(folder, digest)
    if not target.is_file():
        return None
    with pa.memory_map(str(target), "r") as mm:
        reader = pa.ipc.open_file(mm, options=pa.ipc.IpcReadOptions(use_threads=False))
        meta = reader.schema.metadata or {}
        if (meta.get(b"comments") != digest.encode() or meta.get(b"format") != _FORMAT
                or len(meta.get(b"spans", b"")) != 8 * reader.num_record_batches):
            return None
        spans = np.frombuffer(meta[b"spans"], dtype="<u4").reshape(-1, 2)
        starts, ends = spans[:, 0], spans[:, 1]
        if (np.any(ends[:-1] > starts[1:]) or np.any(starts > ends)):
            return None
        blocks = defaultdict(list)
        for doc_id in ids:
            for block in range(bisect_left(ends, doc_id), bisect_right(starts, doc_id)):
                blocks[block].append(doc_id)
        batches = []
        for block, targets in sorted(blocks.items()):
            batch = reader.get_batch(block)
            column = batch.column("post_doc_id")
            if not len(column) or column[0].as_py()!=starts[block] or column[-1].as_py()!=ends[block]:
                return None
            selected = pc.is_in(column, value_set=pa.array(targets,type=column.type))
            if pc.any(selected).as_py():
                batches.append(batch.filter(selected))
        table = pa.Table.from_batches(batches, schema=reader.schema.remove_metadata()).combine_chunks()
        return table.append_column("month", pa.repeat(pa.scalar(pkg.month), len(table)))


def fetch(packages, by_month, workers):
    """Return an Arrow table with every reply for the requested threads, or use Parquet."""
    folder = os.getenv("ARCHIVE_POST_LOOKUP")
    if not folder or not by_month:
        return None

    def read(item):
        month, ids = item
        return _read_month(packages[month], folder, ids)

    try:
        with ThreadPoolExecutor(max_workers=max(1, min(workers, len(by_month)))) as pool:
            batches = list(pool.map(read, by_month.items()))
        if any(b is None for b in batches):
            return None
        return pa.concat_tables(batches)
    except (OSError, ValueError, IndexError, KeyError, pa.ArrowException):
        return None
