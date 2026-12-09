"""Nonreligious local fixtures. No publication or provider calls."""
import hashlib
import unittest
from check_coverage import BOOKS, evaluate, parse, pinned, quran_keys
from pathlib import Path


def fixture():
    inventory, reference, rows = {}, {}, {}
    keys = {"quran": quran_keys(), "masail": [f"issue{i:04}" for i in range(2000)]}
    for book in BOOKS:
        chapters = [{"key": str(c), "ids": [f"{book}/demo/{c}/{i}" for i in range(500)]}
                    for c in (1, 2)]
        inventory[book] = {"edition": "demo", "total": 1000, "chapters": chapters}
        keys[book] = sum((c["ids"] for c in chapters), [])
    for g, ids in keys.items():
        reference[g] = {k: dict(sha256=hashlib.sha256(k.encode()).hexdigest(), locator=k,
                                revision="demo1", approval="test-A", rights="test-R") for k in ids}
        rows[g] = [dict(id=k, state="verified", **v) for k, v in reference[g].items()]
    return reference, inventory, rows


class Comparison(unittest.TestCase):
    def setUp(self):
        self.ref, self.inv, self.rows = fixture()

    def check(self):
        return evaluate(self.ref, self.inv, self.rows)["structure_match"]

    def test_match(self):
        self.assertTrue(self.check())

    def test_missing_verse(self):
        self.rows["quran"].pop()
        self.assertFalse(self.check())

    def test_changed_digest(self):
        self.rows["quran"][0]["sha256"] = "0" * 64
        self.assertFalse(self.check())

    def test_order(self):
        self.rows["muslim"].reverse()
        self.assertFalse(self.check())

    def test_incomplete_book(self):
        self.rows["bukhari"] = []
        self.assertFalse(self.check())

    def test_swapped_chapter(self):
        self.inv["nasai"]["chapters"][0]["key"] = "wrong"
        with self.assertRaises(ValueError):
            self.check()

    def test_short_reference(self):
        self.ref["nasai"].pop(next(iter(self.ref["nasai"])))
        with self.assertRaises(ValueError):
            self.check()

    def test_tiny_book(self):
        self.inv["tirmidhi"]["total"] = 2
        with self.assertRaises(ValueError):
            self.check()

    def test_duplicate_issue(self):
        self.rows["masail"].append(self.rows["masail"][0])
        self.assertFalse(self.check())

    def test_missing_issue(self):
        self.rows["masail"].pop()
        self.assertFalse(self.check())

    def test_short_issue_ref(self):
        self.ref["masail"].pop("issue0000")
        with self.assertRaises(ValueError):
            self.check()

    def test_duplicate_issue_payload(self):
        self.ref["masail"]["issue0000"] = self.ref["masail"]["issue0001"]
        with self.assertRaises(ValueError):
            self.check()

    def test_withdrawn(self):
        self.rows["ibnmajah"][0]["state"] = "withdrawn"
        self.assertFalse(self.check())

    def test_altered_approval(self):
        self.rows["abudawud"][0]["approval"] = "wrong"
        self.assertFalse(self.check())

    def test_rights(self):
        self.rows["quran"][0]["rights"] = ""
        self.assertFalse(self.check())

    def test_extra(self):
        self.rows["quran"].append(dict(self.rows["quran"][0], id="115:1"))
        self.assertFalse(self.check())

    def test_duplicate_json(self):
        with self.assertRaises(ValueError):
            parse(b'{"a":1,"a":2}')

    def test_untrusted(self):
        with self.assertRaises(ValueError):
            pinned(Path(__file__), "0" * 64)


if __name__ == "__main__":
    unittest.main()
