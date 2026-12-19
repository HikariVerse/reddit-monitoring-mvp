from pathlib import Path
import os
import threading
from functools import lru_cache
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_DIR = Path(os.environ['ATLAS_MODEL'])
tok = Tokenizer.from_file(str(MODEL_DIR / 'tokenizer.json'))
tok.enable_truncation(max_length=128)
tok.enable_padding(pad_to_multiple_of=8)
lock = threading.Lock()


def pick_providers(requested='auto'):
    avail = ort.get_available_providers()
    if requested and requested != 'auto':
        if requested in avail:
            return [requested, 'CPUExecutionProvider'] if requested != 'CPUExecutionProvider' else ['CPUExecutionProvider']
    for cand in ('CUDAExecutionProvider', 'DmlExecutionProvider', 'CPUExecutionProvider'):
        if cand in avail:
            return [cand, 'CPUExecutionProvider'] if cand != 'CPUExecutionProvider' else ['CPUExecutionProvider']
    return ['CPUExecutionProvider']


@lru_cache(maxsize=4)
def session(provider='auto'):
    opts = ort.SessionOptions()
    cpus = os.cpu_count() or 8
    opts.intra_op_num_threads = max(4, min(12, int(os.getenv('OMP_NUM_THREADS', str(min(10, cpus))))))
    opts.inter_op_num_threads = 2
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    opts.enable_mem_pattern = False
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    providers = pick_providers(provider)
    try:
        sess = ort.InferenceSession(str(MODEL_DIR / 'e5.onnx'), sess_options=opts, providers=providers)
    except Exception:
        sess = ort.InferenceSession(str(MODEL_DIR / 'e5.onnx'), sess_options=opts, providers=['CPUExecutionProvider'])
    return sess


def active_provider(provider='auto'):
    try:
        return session(provider).get_providers()[0]
    except Exception:
        return 'CPUExecutionProvider'


def embed(texts, batch=None, provider='auto'):
    if not texts:
        return np.zeros((0, 384), dtype=np.float32)
    with lock:
        s = session(provider)
        actual = s.get_providers()[0]
        bs = batch or (96 if actual in ('CUDAExecutionProvider', 'DmlExecutionProvider') else 48)
        vec = []
        for j in range(0, len(texts), bs):
            ids = np.array([x.ids for x in tok.encode_batch(texts[j:j + bs])], dtype=np.int64)
            mask = (ids != 0).astype(np.int64)
            x = s.run(None, dict(input_ids=ids, attention_mask=mask, token_type_ids=np.zeros_like(ids)))[0]
            z = (x * mask[:, :, None].astype(np.float32)).sum(1)
            norm = np.maximum(np.linalg.norm(z, axis=1, keepdims=True), 1e-12)
            vec.append((z / norm).astype(np.float32))
        return np.vstack(vec)
