"""Ordered CPU-bound batches. Worker processes never launch native teams."""

from concurrent.futures import ProcessPoolExecutor, wait
from concurrent.futures.process import BrokenProcessPool
from math import ceil
from multiprocessing import get_context
from os import name
from threading import Lock

from cpu_runtime import check_cancelled, cpu_policy, cpu_workers, managed_job, operator


_pool = None
_pool_lock = Lock()
MIN_PARALLEL_DOCUMENTS = 1600


def _worker_start():
    from threadpoolctl import threadpool_limits

    threadpool_limits(limits=1)


def _executor():
    # One lazily grown executor. A change in one lease must not shut down another caller's pool.
    global _pool
    with _pool_lock:
        if _pool is None:
            size = min(61, cpu_policy().workers) if name == "nt" else cpu_policy().workers
            _pool = ProcessPoolExecutor(max_workers=size, mp_context=get_context("spawn"), initializer=_worker_start)
        return _pool


@managed_job("ordered_rules")
def ordered_map(worker, rows, *args, label, parallel=True, on_batch=None):
    """Bound submissions by batch count and wait for work before releasing its lease."""
    global _pool
    n = len(rows)
    limit = min(cpu_workers(), 61) if name == "nt" else cpu_workers()
    workers = min(limit, ceil(n / 480)) if parallel and n >= MIN_PARALLEL_DOCUMENTS else 1
    if workers <= 1:
        with operator(label):
            return [worker(rows, *args)]
    results = []
    with operator(label, workers) as granted:
        pool = _executor()
        width = max(192, ceil(n / (granted * 3)))
        submitted = []
        try:
            for offset in range(0, n, granted * width):
                check_cancelled()
                submitted = []
                for i in range(offset, min(n, offset + granted * width), width):
                    submitted.append(pool.submit(worker, rows[i:i + width], *args))
                for index, item in enumerate(submitted):
                    check_cancelled()
                    results.append(item.result())
                    if on_batch:
                        on_batch(min(offset + (index + 1) * width, n), n)
            check_cancelled()
        except BaseException as exc:
            for future in submitted:
                future.cancel()
            wait(submitted)
            if isinstance(exc, BrokenProcessPool):
                with _pool_lock:
                    if _pool is pool:
                        _pool = None
                pool.shutdown(cancel_futures=True)
            raise
    return results
