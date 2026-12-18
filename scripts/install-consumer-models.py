"""Install pinned, data-only ONNX models. No remote code or user data."""

import argparse, hashlib, pathlib, shutil, sys, tempfile, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugins/zst-archive"))
from zst_archive.consumer_retrieval import FILES, NLI_FILES, FP16


def install():
    parser = argparse.ArgumentParser()
    parser.add_argument("--gpu", action="store_true")
    parser.add_argument("--directory", type=pathlib.Path, default=ROOT / "output/models/consumer-e5")
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    for name, expected in {**FILES, **NLI_FILES, **(FP16 if args.gpu else {})}.items():
        path = args.directory / name
        if path.exists():
            with path.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() == expected:
                    print(name, "verified")
                    continue
        target = (
            "onnx-community/nli-deberta-v3-xsmall-ONNX/resolve/e8b96a58cbfed9e8d43932208db32a2a74a98e51"
            if name.startswith("nli-")
            else "Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78"
        )
        asset = name.removeprefix("nli-").replace("int8.onnx", "model_int8.onnx")
        if asset.endswith(".onnx"):
            asset = "onnx/" + asset
        with tempfile.TemporaryDirectory(dir=args.directory) as tmp:
            part = pathlib.Path(tmp) / name
            with urllib.request.urlopen(
                "https://huggingface.co/" + target + "/" + asset + "?download=true", timeout=300
            ) as response, part.open("wb") as f:
                shutil.copyfileobj(response, f)
            with part.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                    raise ValueError("checksum failed " + name)
            part.replace(path)
            print(name, "installed")


if __name__ == "__main__":
    install()
