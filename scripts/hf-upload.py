#!/usr/bin/env python3
"""
Publish ZAYA AI to a Hugging Face Space (Docker SDK).

Runs only after the Space owner has verified their email and a write token
exists. Nothing here contains a secret: values come from the environment.

  HF_TOKEN=hf_...  DATABASE_URL=postgresql://...  [GEMINI_API_KEY=...]  \
    python3 scripts/hf-upload.py

What it does:
  1. creates (or reuses) a public Docker Space "<user>/zaya-ai"
  2. uploads ./hf-space
  3. sets the Space secrets: DATABASE_URL, NODE_ENV=production, and GEMINI_API_KEY if given
  4. waits for the build and prints the public URL + the settings page
"""
import os
import sys
import time

from huggingface_hub import HfApi
from huggingface_hub.utils import HfHubHTTPError

TOKEN = os.environ.get("HF_TOKEN", "").strip()
DB_URL = os.environ.get("DATABASE_URL", "").strip()
GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
SPACE_NAME = os.environ.get("SPACE_NAME", "zaya-ai")
FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "hf-space")

if not TOKEN:
    sys.exit("HF_TOKEN is required")
if not DB_URL.startswith("postgres"):
    sys.exit("DATABASE_URL (postgres:// or postgresql://) is required")

api = HfApi(token=TOKEN)
me = api.whoami()
user = me.get("name") or me.get("user", {}).get("name")
repo_id = f"{user}/{SPACE_NAME}"
print(f"publishing to {repo_id}")

try:
    api.create_repo(
        repo_id=repo_id,
        repo_type="space",
        space_sdk="docker",
        private=False,
        exist_ok=True,
    )
    print("space ready")
except HfHubHTTPError as err:
    sys.exit(f"could not create the space: {err}")

api.upload_folder(
    folder_path=os.path.abspath(FOLDER),
    repo_id=repo_id,
    repo_type="space",
    commit_message="ZAYA AI: bilingual assistant with Postgres storage",
)
print("files uploaded")

secrets = {"DATABASE_URL": DB_URL, "NODE_ENV": "production"}
if GEMINI_KEY:
    secrets["GEMINI_API_KEY"] = GEMINI_KEY
for key, value in secrets.items():
    api.add_space_secret(repo_id=repo_id, key=key, value=value)
    print(f"secret set: {key}")

WAIT_MIN = int(os.environ.get("WAIT_MINUTES", "15"))
print(f"\nwaiting for the build (up to {WAIT_MIN} minutes) ...")
deadline = time.time() + WAIT_MIN * 60
stage = "UNKNOWN"
while time.time() < deadline:
    try:
        runtime = api.get_space_runtime(repo_id=repo_id)
        stage = runtime.stage
    except Exception as err:  # noqa: BLE001 - transient while building
        stage = f"pending ({err.__class__.__name__})"
    print(f"  stage: {stage}")
    if stage in ("RUNNING", "BUILD_ERROR", "RUNTIME_ERROR", "CONFIG_ERROR"):
        break
    time.sleep(15)

print("\nSpace URL      :", f"https://huggingface.co/spaces/{repo_id}")
print("Live app URL   :", f"https://{user}-{SPACE_NAME.replace('_', '-')}.hf.space")
print("Secrets page   :", f"https://huggingface.co/spaces/{repo_id}/settings")
print("Final stage    :", stage)
if stage != "RUNNING":
    sys.exit(f"space did not reach RUNNING (last stage: {stage})")
