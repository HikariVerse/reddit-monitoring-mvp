ARG ARCHIVE_IMAGE=siftline-v3-archive:299b50e8-insights-1215
FROM ${ARCHIVE_IMAGE}
USER root
WORKDIR /opt/atlas
COPY *.py ./
ENV ATLAS_STORE=/tmp/state ATLAS_MODEL=/model ATLAS_EMBED=CPUExecutionProvider PYTHONUTF8=1 ATLAS_PARALLEL=4 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
RUN python -B -c "import numpy, sklearn, pydantic, filelock, requests, tokenizers, duckdb, onnxruntime"
USER 65534:65534
ENTRYPOINT ["python","-B","worker.py"]
CMD []
