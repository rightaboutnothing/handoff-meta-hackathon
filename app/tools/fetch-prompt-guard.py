#!/usr/bin/env python3
"""Fetch Prompt Guard 2 weights from Hugging Face into the local hub cache.

Reads the model ids and revisions from the engine's
config/prompt-guard-artifacts.json so only approved snapshots download.
The token comes from the HF_TOKEN environment variable only, never from
argv, logs or the repo. Downloads resume automatically. Nothing here calls
any model API: it is a weight download, not an evaluation.
"""
import json
import os
import sys
from pathlib import Path

VARIANTS = ("86m", "22m")
WANT_FILES = ("config.json", "tokenizer.json", "tokenizer_config.json",
              "special_tokens_map.json", "model.safetensors")


def fail(msg, code=1):
    print(json.dumps({"status": "error", "error": msg}), flush=True)
    return code


def main():
    try:
        engine_dir = Path(sys.argv[sys.argv.index("--engine-dir") + 1])
    except (ValueError, IndexError):
        return fail("missing --engine-dir")
    manifest_path = engine_dir / "config" / "prompt-guard-artifacts.json"
    if not manifest_path.is_file():
        return fail("engine artifacts manifest not found")
    manifest = json.loads(manifest_path.read_text("utf-8"))
    try:
        from huggingface_hub import snapshot_download
    except ImportError:
        return fail("python package huggingface_hub is missing; run: python -m pip install huggingface_hub", 2)
    token = os.environ.get("HF_TOKEN") or ""
    if not token:
        return fail("HF_TOKEN is not set; save it in the app first", 3)
    for variant in VARIANTS:
        spec = manifest["variants"][variant]
        repo = spec["modelId"]
        print(json.dumps({"status": "downloading", "variant": variant, "repo": repo}), flush=True)
        try:
            dest = snapshot_download(
                repo_id=repo, revision=spec["revision"],
                allow_patterns=list(WANT_FILES), token=token,
                resume_download=True,
            )
        except Exception as ex:  # auth, gated repo, network
            text = str(ex)
            if "401" in text or "403" in text or "gated" in text.lower() or "access" in text.lower():
                return fail("Hugging Face refused the download for " + repo +
                            "; accept the licence at https://huggingface.co/" + repo, 3)
            return fail("download failed for " + repo + ": " + text[:200])
        missing = [n for n in WANT_FILES if not (Path(dest) / n).is_file()]
        if missing:
            return fail("incomplete download for " + repo + ": missing " + ", ".join(missing))
        print(json.dumps({"status": "done", "variant": variant, "dir": dest}), flush=True)
    print(json.dumps({"status": "ready"}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
