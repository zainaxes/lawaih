"""Read-only local package checks. Never contacts external services."""
import csv
import hashlib
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent


def require(ok, reason):
    if not ok:
        raise SystemExit(reason)


def read(name):
    return (root / name).read_text(encoding="utf-8")


def table(name):
    with (root / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


pins = {}
for line in read("SHA256SUMS").splitlines():
    digest, name = line.split("  ", 1)
    require(name not in pins and Path(name).name == name, "Invalid manifest")
    pins[name] = digest
    path = root / name
    require(path.is_file() and not path.is_symlink() and hashlib.sha256(path.read_bytes()).hexdigest() == digest,
            "Missing or modified file " + name)
require(set(pins) == {f.name for f in root.iterdir() if f.is_file() and f.name != "SHA256SUMS"},
        "Unexpected file in instruction folder")
for f in root.glob("*.md"):
    for dest in re.findall(r'\]\(([^)]+)\)', read(f.name)):
        require(dest.startswith("https://") or dest in pins, "Unresolved reference " + dest)
for i in range(8):
    matches = list(root.glob(f"{i:02}_*.md"))
    require(len(matches) == 1 and matches[0].name in read("START_HERE.md"), "Phase missing or ambiguous")
    if 1 < i:
        prev = next(root.glob(f"{i-1:02}_*.md"))
        require(matches[0].name in read(prev.name), "Broken transition " + prev.name)
counts = json.loads(read("quran_counts.json"))
q = table("surah_queue.csv")
ids = [int(r["surah"]) for r in q]
require(ids == list(dict.fromkeys([1,*range(78,115),36,18,55,56,67,12,31,49,2,*range(1,115)])), "Queue mismatch")
require(Counter(r["stage"] for r in q) == {"pilot":1,"juz_amma":37,"priority":9,"remaining":67}, "Wave mismatch")
require(sum(counts) == 6236 and sum(counts[77:]) == 564 and len(counts) == 114, "Counts mismatch")
require(all(int(r["sequence"]) == i and counts[int(r["surah"])-1] == int(r["expected_ayahs"])
            for i,r in enumerate(q,1)), "Bad queue count")
a = table("acceptance.csv")
want = {f"A{i:02}" for i in range(1,16)} | {f"B{i}" for i in range(1,10)} | {f"P{p}-{i:02}" for p in range(6) for i in range(1,7)}
require(len(a) == len(want) and {r["id"] for r in a} == want and all(r["status"] == "PENDING" for r in a), "Ledger mismatch")
sources = table("sources.csv")
require(len(sources) == len(set(r["url"] for r in sources)) and all(r["url"] in read(r["instructions"]) and
        r["status"] == "discovery_only" for r in sources), "Source registry mismatch")
print(f"{len(pins)} pinned files, {len(a)} acceptance checks, {len(sources)} source links, {len(q)} chapters. No remote calls.")
subprocess.run([sys.executable, "-B", str(root / "test_coverage.py")], cwd=root, check=True)
print("Packet checks passed. Application and corpus approval have not been assessed.")
