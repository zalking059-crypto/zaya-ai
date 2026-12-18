#!/usr/bin/env python3
"""
Publish the project to GitHub through the REST Contents API.
(the sandbox blocks git remotes, and the Git Data API refuses an empty repo)

Usage: GH_TOKEN=... python3 scripts/gh-push.py [folder] [owner/repo]
"""
import base64
import os
import sys

import requests

TOKEN = os.environ.get("GH_TOKEN", "").strip()
FOLDER = sys.argv[1] if len(sys.argv) > 1 else "deploy-repo"
REPO = sys.argv[2] if len(sys.argv) > 2 else "zalking059-crypto/zaya-ai"
BRANCH = "main"

if not TOKEN:
    sys.exit("GH_TOKEN required")

API = "https://api.github.com"
HEADERS = {
    "Authorization": f"Bearer {TOKEN}",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}

SKIP_DIRS = {".git", "node_modules", "data", "screenshots", "hf-space", "deploy-repo"}
SKIP_FILES = {".env"}


def walk(root):
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if name in SKIP_FILES or name.endswith((".log", ".zip", ".db", ".db-wal", ".db-shm")):
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            out.append((rel, full))
    # README first so the very first commit creates the branch cleanly
    out.sort(key=lambda item: (item[0] != "README.md", item[0]))
    return out


files = walk(FOLDER)
print(f"uploading {len(files)} files to {REPO}")

ok = 0
for rel, full in files:
    with open(full, "rb") as fh:
        content = base64.b64encode(fh.read()).decode()

    payload = {"message": f"Add {rel}", "content": content, "branch": BRANCH}
    existing = requests.get(f"{API}/repos/{REPO}/contents/{rel}", headers=HEADERS, params={"ref": BRANCH}, timeout=30)
    if existing.status_code == 200:
        payload["sha"] = existing.json().get("sha")

    res = requests.put(f"{API}/repos/{REPO}/contents/{rel}", headers=HEADERS, json=payload, timeout=60)
    if res.status_code not in (200, 201):
        sys.exit(f"failed for {rel}: {res.status_code} {res.text[:200]}")
    ok += 1

print(f"done: {ok} files committed to {BRANCH}")
print("repo:", f"https://github.com/{REPO}")
