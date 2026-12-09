"""Compare independently pinned structures. This tool never authorizes release."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

BOOKS = "bukhari muslim abudawud tirmidhi nasai ibnmajah".split()
GROUPS = ["quran", *BOOKS, "masail"]
COUNT_PIN = "5cbe99138b0f8607993cfaffd4c5b08ac80fda51e1fe57059c406f8a01b1ce0b"
FIELDS = {"id", "sha256", "revision", "locator", "rights", "approval", "state"}
HEX = re.compile("[0-9a-f]{64}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    obj = {}
    for key, value in pairs:
        require(key not in obj, "duplicate JSON key")
        obj[key] = value
    return obj


def parse(raw):
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


def pinned(path, expected):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == expected, "untrusted input digest")
    return parse(data)


def valid(s):
    return (isinstance(s, str) and 0 < len(s) <= 512 and s.isprintable()
            and s == s.strip() and s.lower() not in
            {"unknown", "pending", "null", "n/a", "todo", "synthetic", "placeholder"})


def exact(obj, keys, label):
    require(type(obj) is dict and set(obj) == set(keys), "bad fields in " + label)


def quran_keys():
    counts = pinned(Path(__file__).with_name("quran_counts.json"), COUNT_PIN)
    return [f"{s}:{a}" for s, count in enumerate(counts, 1) for a in range(1, count + 1)]


def book_order(book, manifest):
    exact(manifest, ["edition", "total", "chapters"], book)
    edition, total, chapters = (manifest[k] for k in ("edition", "total", "chapters"))
    require(valid(edition) and type(total) is int and total >= 1000, "sample or invalid inventory in " + book)
    require(type(chapters) is list and len(chapters) >= 2, "missing chapter inventory in " + book)
    seen = set()
    ordered = []
    for chapter in chapters:
        exact(chapter, ["key", "ids"], book)
        key, ids = chapter["key"], chapter["ids"]
        require(valid(key) and key not in seen and type(ids) is list, "invalid chapter in " + book)
        seen.add(key)
        prefix = f"{book}/{edition}/{key}/"
        require(all(valid(i) and i.startswith(prefix) and len(i) > len(prefix) for i in ids),
                "wrong chapter or edition in " + book)
        ordered.extend(ids)
    require(len(ordered) == len(set(ordered)) == total, "duplicate or missing inventory ID in " + book)
    return ordered


def evaluate(reference, inventory, export):
    exact(reference, GROUPS, "reference")
    exact(export, GROUPS, "export")
    exact(inventory, BOOKS, "inventory")
    result = {}
    for group in GROUPS:
        expected = reference[group]
        rows = export[group]
        require(type(expected) is dict and type(rows) is list, "invalid group " + group)
        if group == "quran":
            order = quran_keys()
        elif group in BOOKS:
            order = book_order(group, inventory[group])
        else:
            order = sorted(expected)
            require(len(order) >= 2000, "fewer than 2000 Masail in reference")
        require(set(order) == set(expected), "reference differs from independent inventory in " + group)
        digests = set()
        for key, value in expected.items():
            exact(value, FIELDS - {"id", "state"}, group)
            require(valid(key) and all(valid(v) for v in value.values()) and HEX.fullmatch(value["sha256"]),
                    "bad reference in " + group)
            digests.add(value["sha256"])
        if group == "masail":
            require(len(digests) == len(order), "duplicate issue payload in reference")
        observed = []
        seen, bad = set(), set()
        for row in rows:
            exact(row, FIELDS, group)
            key = row["id"]
            require(valid(key), "invalid export ID in " + group)
            observed.append(key)
            if (key in seen or key not in expected or row["state"] != "verified"
                    or any(row[k] != v for k, v in expected[key].items())):
                bad.add(key)
            seen.add(key)
        good = seen - bad
        result[group] = {"expected": len(order), "matched": len(good),
                         "missing_or_invalid": sorted(set(order) - good),
                         "invalid_or_extra": sorted(bad),
                         "order_match": observed == order}
    return {"structure_match": all(x["order_match"] and not x["missing_or_invalid"]
                                    and not x["invalid_or_extra"] for x in result.values()),
            "approval_assessed": False, "groups": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("reference", "inventory", "export"):
        parser.add_argument(name)
    parser.add_argument("--reference-sha256", required=True)
    parser.add_argument("--inventory-sha256", required=True)
    args = parser.parse_args()
    try:
        result = evaluate(pinned(args.reference, args.reference_sha256),
                          pinned(args.inventory, args.inventory_sha256),
                          parse(Path(args.export).read_bytes()))
        print(json.dumps(result, indent=2))
        return 0 if result["structure_match"] else 1
    except (OSError, TypeError, ValueError, RecursionError) as exc:
        print(json.dumps({"structure_match": False, "approval_assessed": False, "error": str(exc)}))
        return 2


if __name__ == "__main__":
    sys.exit(main())
