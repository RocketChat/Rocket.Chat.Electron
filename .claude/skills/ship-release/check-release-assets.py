#!/usr/bin/env python3
"""Download every file of a GitHub release and check that clients can read it.

GitHub can list a file as "uploaded", with the right size and digest, while
its download stops partway. The list of names cannot show that.

For each file: the SHA-256 of the full download must match the digest that
GitHub reports. For each update feed (latest*.yml): the version must be the
release version, and each file that it names must exist with the same sha512.

Works on a draft. Downloads about 3 GB, one file at a time, and keeps none.
Exits 1 if a file or a feed fails. Needs an authenticated gh.

Usage:
  .claude/skills/ship-release/check-release-assets.py <version>
"""

import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile

ATTEMPTS = 3
TIMEOUT_SECONDS = 600


def hashes(path):
    sha256, sha512 = hashlib.sha256(), hashlib.sha512()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            sha256.update(chunk)
            sha512.update(chunk)
    return sha256.hexdigest(), base64.b64encode(sha512.digest()).decode()


def download(version, name, folder):
    """Return (sha256, sha512, text of a feed) or raise RuntimeError."""
    path = os.path.join(folder, name)
    error = ""
    for _ in range(ATTEMPTS):
        try:
            subprocess.run(
                ["gh", "release", "download", version, "-p", name, "-D", folder, "--clobber"],
                check=True, capture_output=True, text=True, timeout=TIMEOUT_SECONDS,
            )
            sha256, sha512 = hashes(path)
            text = ""
            if name.endswith(".yml"):
                with open(path) as f:
                    text = f.read()
            return sha256, sha512, text
        except subprocess.TimeoutExpired:
            error = f"no full download in {TIMEOUT_SECONDS} s"
        except subprocess.CalledProcessError as e:
            error = e.stderr.strip()[:200]
        finally:
            if os.path.exists(path):
                os.remove(path)
    raise RuntimeError(f"{error} ({ATTEMPTS} attempts)")


def feed_errors(version, text, sha512):
    found = re.search(r"^version: (\S+)", text, re.M)
    if not found or found[1] != version:
        yield f"version is {found[1] if found else 'missing'}"
    entries = re.findall(r"url: (\S+)\s+sha512: (\S+)", text)
    if not entries:
        yield "names no files"
    if len(entries) != len(re.findall(r"^\s*- ", text, re.M)):
        yield "has a file entry without a url or a sha512"
    for name, expected in entries:
        if name not in sha512:
            yield f"{name} is not a readable file of the release"
        elif sha512[name] != expected:
            yield f"{name} has a different sha512"


def main():
    if len(sys.argv) != 2 or sys.argv[1].startswith("-"):
        sys.exit(__doc__)
    version = sys.argv[1]
    out = subprocess.run(
        ["gh", "release", "view", version, "--json", "assets"],
        check=True, capture_output=True, text=True,
    ).stdout
    assets = json.loads(out)["assets"]
    sha512, feeds, failed = {}, {}, 0
    with tempfile.TemporaryDirectory() as folder:
        for asset in sorted(assets, key=lambda a: a["name"]):
            name = asset["name"]
            try:
                if asset["state"] != "uploaded":
                    raise RuntimeError(f"state is {asset['state']}")
                sha256, sha512_value, text = download(version, name, folder)
                if f"sha256:{sha256}" != asset["digest"]:
                    raise RuntimeError("SHA-256 does not match the digest")
                sha512[name] = sha512_value
                if re.fullmatch(r"latest.*\.yml", name):
                    feeds[name] = text
                print(f"OK      {name}", flush=True)
            except RuntimeError as e:
                failed += 1
                print(f"FAILED  {name}: {e}", flush=True)
    for name, text in feeds.items():
        errors = list(feed_errors(version, text, sha512))
        failed += len(errors)
        for error in errors:
            print(f"FAILED  {name}: {error}")
    if not assets or not feeds:
        failed += 1
        print("FAILED  the release has no files or no update feed")
    print(f"{len(assets)} files, {len(feeds)} feeds, {failed} failures")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
