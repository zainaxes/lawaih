#!/usr/bin/env python3
"""Unit tests for Phase 0 & Phase 1 5-Gate Hadith Gatekeeper + D1 Migration."""

from __future__ import annotations

import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parents[1]
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from hadith_gatekeeper import (
    PHASE_1_CATALOG,
    gate1_check_container_filename,
    gate1_pre_stage_check,
    gate5_second_pass_verify,
    load_denylist,
    run_denylist_self_test,
    sanitize_and_normalize,
    strip_diacritics,
)


class HadithGatekeeperTests(unittest.TestCase):
    def setUp(self) -> None:
        self.denylist = load_denylist(PIPELINE_DIR / "rejected_sources_log.json")

    def test_denylist_self_test_and_phase1_catalog_count(self) -> None:
        run_denylist_self_test(self.denylist)
        self.assertEqual(len(PHASE_1_CATALOG), 24)
        ar = [e for e in PHASE_1_CATALOG if e["lang"] == "ar"]
        en = [e for e in PHASE_1_CATALOG if e["lang"] == "en"]
        tr = [e for e in PHASE_1_CATALOG if e["lang"] == "tr"]
        self.assertEqual(len(ar), 17)
        self.assertEqual(len(en), 6)
        self.assertEqual(len(tr), 1)
        for entry in PHASE_1_CATALOG:
            ok, msg = gate1_pre_stage_check(entry, self.denylist)
            self.assertTrue(ok, f"Catalog entry {entry['edition_id']} failed Gate 1: {msg}")

    def test_gate1_container_isolation_blocks_banned_pdfs(self) -> None:
        for bad in [
            "Sahih_Al_Bukhari_Tawheed_Publication_Part_01.pdf",
            "Bukhari_Adhunik_Prokashoni_Vol_2.pdf",
            "Sahih_Bukhari_Darussalam_Muhsin_Khan.pdf",
            "Tirmidhi_Mufti_Saeed_Ahmad_Palanpuri.pdf",
        ]:
            ok, _ = gate1_check_container_filename(bad, self.denylist)
            self.assertFalse(ok, f"Must reject banned container file: {bad}")

        ok_ifb, _ = gate1_check_container_filename(
            "Sahih Al Bukhari (Islamic Foundation Arabic Bengali) Part 09.pdf",
            self.denylist,
        )
        self.assertTrue(ok_ifb)

    def test_gate2_grader_strip_and_pass2_rescan(self) -> None:
        entry = {
            "edition_id": "ar_abudawud",
            "book_slug": "abudawud",
            "lang": "ar",
            "provider": "fawazahmed0",
            "source_code": "ara-abudawud",
            "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-abudawud.min.json",
            "title_native": "سنن أبي داود",
            "title_en": "Sunan Abi Dawud",
            "translator": "Original Arabic Matn (Imam Abu Dawud al-Sijistani)",
            "publisher": "Classical Sunni Primary Corpus",
            "aqeedah_school": "Classical Sunni",
        }
        raw = {
            "metadata": {"sections": {"1": "كتاب الطهارة"}},
            "hadiths": [
                {
                    "hadithnumber": 1,
                    "text": "حَدَّثَنَا عَبْدُ اللَّهِ بْنُ مَسْلَمَةَ",
                    "reference": {"book": 1, "hadith": 1},
                    "grades": [
                        {"name": "Al-Albani", "grade": "Sahih"},
                        {"name": "Zubair Ali Zai", "grade": "Hasan"},
                        {"name": "Salim al-Hilali", "grade": "Sahih"},
                        {"name": "Abu Ghuddah", "grade": "Sahih"},
                    ],
                },
                {"hadithnumber": 2, "text": "   ", "grades": []},
            ],
        }
        pack, stats = sanitize_and_normalize(entry, raw, self.denylist)
        self.assertEqual(stats["banned_graders_wiped"], 3)
        self.assertEqual(stats["non_empty_records"], 1)
        self.assertEqual(stats["empty_skipped"], 1)
        self.assertEqual(pack["hadiths"][0]["grades"], [{"name": "Abu Ghuddah", "grade": "Sahih"}])
        self.assertEqual(
            pack["hadiths"][0]["text_search"],
            strip_diacritics("حَدَّثَنَا عَبْدُ اللَّهِ بْنُ مَسْلَمَةَ", "ar"),
        )

        with tempfile.TemporaryDirectory() as tmp:
            staged = Path(tmp) / "abudawud.json"
            staged.write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
            ok2, digest, msg2, _ = gate5_second_pass_verify(staged, self.denylist)
            self.assertTrue(ok2, msg2)
            self.assertEqual(len(digest), 64)

            # Tamper with staged pack to inject a banned grader and verify Pass 2 blocks it
            pack["hadiths"][0]["grades"].append({"name": "Nasiruddin al-Albani", "grade": "Sahih"})
            staged.write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
            ok_tampered, _, msg_tampered, _ = gate5_second_pass_verify(staged, self.denylist)
            self.assertFalse(ok_tampered)
            self.assertIn("Banned grader leaked", msg_tampered)

    def test_gate2_aqeedah_sentinel_blocks_anthropomorphic_interpolation(self) -> None:
        entry = {
            "edition_id": "en_test_bukhari",
            "book_slug": "bukhari",
            "lang": "en",
            "provider": "fawazahmed0",
            "source_code": "eng-nawawi",
            "url": "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-nawawi.min.json",
            "title_native": "Test",
            "title_en": "Test",
            "translator": "Verified Translator",
            "publisher": "Verified Sunni Press",
            "aqeedah_school": "Classical Sunni",
        }
        poisoned_raw = {
            "hadiths": [
                {
                    "hadithnumber": 1145,
                    "text": "Our Lord descends [literally in person above the Throne] in the last third of the night.",
                    "grades": [],
                }
            ]
        }
        with self.assertRaises(ValueError) as ctx:
            sanitize_and_normalize(entry, poisoned_raw, self.denylist)
        self.assertIn("GATE2_SENTINEL_REJECT", str(ctx.exception))

    def test_d1_migration_0003_executes_and_syncs_fts5(self) -> None:
        migration_sql = (REPO_ROOT / "migrations/d1_hadith_i18n_migration.sql").read_text(
            encoding="utf-8"
        )
        conn = sqlite3.connect(":memory:")
        conn.executescript(migration_sql)
        conn.execute(
            """
            INSERT INTO hadith_editions (
              edition_id, book_slug, lang, title_native, title_en, translator, publisher,
              aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
              audit_pass, sha256, verified_at
            ) VALUES (
              'en_nawawi40', 'nawawi40', 'en', 'An-Nawawi Forty', 'An-Nawawi Forty',
              'Dr. Ezzeddin Ibrahim & Denys Johnson-Davies', 'Islamic Texts Society',
              'Shafi''i/Ash''ari', 'hadith/v1/live/packs/en/nawawi40.json',
              'hadith/v1/audits/en_nawawi40_audit.json', 42, 42, '2/2', 'abc123',
              '2026-12-11T00:00:00Z'
            )
            """
        )
        conn.execute(
            """
            INSERT INTO hadith_translations (
              canonical_id, book_slug, hadith_number, edition_id, lang,
              narrator, text_display, text_search, sunni_grades_json
            ) VALUES (
              'nawawi40:1', 'nawawi40', '1', 'en_nawawi40', 'en',
              'Umar ibn al-Khattab', 'Actions are but by intentions.', 'Actions are but by intentions.', '[]'
            )
            """
        )
        rows = conn.execute(
            "SELECT canonical_id FROM hadith_translations_fts WHERE hadith_translations_fts MATCH 'intentions'"
        ).fetchall()
        self.assertEqual(rows, [("nawawi40:1",)])

        # Enforce CHECK (audit_pass = '2/2') constraint
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute(
                """
                INSERT INTO hadith_editions (
                  edition_id, book_slug, lang, title_native, title_en, translator, publisher,
                  aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
                  audit_pass, sha256, verified_at
                ) VALUES (
                  'bad_ed', 'bukhari', 'ur', 'bad', 'bad', 'x', 'y', 'z',
                  'hadith/v1/live/packs/ur/bad.json', 'hadith/v1/audits/bad.json',
                  1, 1, '1/2', 'def456', '2026-12-11T00:00:00Z'
                )
                """
            )
        conn.close()


if __name__ == "__main__":
    unittest.main()
