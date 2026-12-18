from pathlib import Path
import numpy as np,onnxruntime as ort,time,threading
from tokenizers import Tokenizer
from functools import lru_cache
tok=Tokenizer.from_file(str(Path(__import__('os').environ['ATLAS_MODEL'])/'tokenizer.json'))
tok.enable_truncation(max_length=128)
tok.enable_padding(pad_to_multiple_of=8)
lock=threading.Lock()
@lru_cache
def session(provider):
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=6
    opts.enable_mem_pattern=False
    opts.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
    return ort.InferenceSession(str(Path(__import__('os').environ['ATLAS_MODEL'])/'e5.onnx'),sess_options=opts,providers=[provider])
def embed(texts,batch=32,provider='CPUExecutionProvider'):
    with lock:
        s=session(provider)
        vec=[]
        for j in range(0,len(texts),batch):
            ids=np.array([x.ids for x in tok.encode_batch(texts[j:j+batch])],dtype=np.int64)
            mask=(ids!=0).astype(np.int64)
            x=s.run(None,dict(input_ids=ids,attention_mask=mask,token_type_ids=np.zeros_like(ids)))[0]
            z=(x*mask[:,:,None].astype(np.float32)).sum(1)
            vec.append(z/np.linalg.norm(z,axis=1,keepdims=True))
        return np.vstack(vec)
