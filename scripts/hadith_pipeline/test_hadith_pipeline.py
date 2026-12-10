#!/usr/bin/env python3
"""Unit tests for Phase 5 Classical Sunni Hadith Pipeline."""

from __future__ import annotations

import sqlite3
import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_DIR.parents[1]
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from apply_curated_tags import CuratedHadithTagger, load_seeded_hadith_topics
from audit_translations import audit_english_translation
from run_hadith_ingest import transform_book_editions
from sunni_grading_lock import (
    DENYLIST_SQL_AUDIT_QUERY,
    assert_zero_denylisted_entries,
    is_denylisted_grader,
    lock_arabic_verbatim,
    sanitize_hadith_grading,
)


class HadithPipelineTests(unittest.TestCase):
    def test_denylist_stripper_and_classical_grading_policy(self) -> None:
        for bad in [
            "Al-Albani",
            "Shaykh al-Albānī",
            "Zubair Ali Zai",
            "Darussalam",
            "Shuaib Al Arnaut",
            "Salafi Research",
            "Wahhabi Edit",
        ]:
            self.assertTrue(is_denylisted_grader(bad), f"Must reject {bad}")

        # Sahihayn always locked to ('Sahih', 'Sahihayn Consensus') even if noisy grades present
        self.assertEqual(
            sanitize_hadith_grading("sahih-bukhari", [{"name": "Al-Albani", "grade": "Sahih"}]),
            ("Sahih", "Sahihayn Consensus"),
        )
        self.assertEqual(
            sanitize_hadith_grading("sahih-muslim", [{"name": "Darussalam", "grade": "Sahih"}]),
            ("Sahih", "Sahihayn Consensus"),
        )

        # Wave 2 Sunan strips modern graders and keeps ONLY classical Sunni Muhaddithun
        self.assertEqual(
            sanitize_hadith_grading(
                "jami-tirmidhi",
                [
                    {"name": "Al-Albani", "grade": "Sahih"},
                    {"name": "Zubair Ali Zai", "grade": "Hasan"},
                    {"name": "Imam al-Tirmidhi", "grade": "Hasan Sahih"},
                ],
            ),
            ("Sahih", "Imam al-Tirmidhi"),
        )

        # Wave 2 Sunan with ONLY denylisted graders must yield (None, None)
        self.assertEqual(
            sanitize_hadith_grading(
                "sunan-abi-dawud",
                [
                    {"name": "Al-Albani", "grade": "Sahih"},
                    {"name": "Shuaib Al Arnaut", "grade": "Hasan"},
                ],
            ),
            (None, None),
        )

    def test_translation_audit_holds_polemical_brackets_in_draft(self) -> None:
        clean = audit_english_translation(
            "Narrated Umar: The Prophet [peace be upon him] said: Actions are judged by intentions."
        )
        self.assertTrue(clean.is_clean)
        self.assertEqual(clean.verification_status, "published")

        flagged = audit_english_translation(
            "Allah descends [literally in a manner that suits His majesty] to the lowest heaven."
        )
        self.assertFalse(flagged.is_clean)
        self.assertEqual(flagged.verification_status, "draft")
        self.assertGreaterEqual(len(flagged.flags), 1)

        flagged_albani = audit_english_translation(
            "The Prophet said [Note by Al-Albani: weak chain] ..."
        )
        self.assertFalse(flagged_albani.is_clean)
        self.assertEqual(flagged_albani.verification_status, "draft")

    def test_curated_maps_match_seeded_d1_topics_strictly(self) -> None:
        seeded = load_seeded_hadith_topics()
        p1_seeded = {k for k, v in seeded.items() if v == "aqeedah_foundations"}
        p2_seeded = {k for k, v in seeded.items() if v == "everyday_sunnah"}
        self.assertEqual(len(p1_seeded), 4)
        self.assertEqual(len(p2_seeded), 8)

        tagger = CuratedHadithTagger()
        self.assertEqual(tagger.covered_portion1_slugs(), p1_seeded)
        self.assertEqual(tagger.covered_portion2_slugs(), p2_seeded)

        # Deterministic exact canonical ID check
        p_tag, t_slug, featured, _ = tagger.tag_entry("sahih-bukhari:15", "Belief")
        self.assertEqual((p_tag, t_slug, featured), ("aqeedah_foundations", "azmat-e-mustafa", 1))

        p_tag2, t_slug2, featured2, _ = tagger.tag_entry("sahih-bukhari:1", "Revelation")
        self.assertEqual((p_tag2, t_slug2, featured2), ("everyday_sunnah", "iman-and-niyyah", 1))

    def test_transform_and_sqlite_d1_denylist_sql_audit(self) -> None:
        tagger = CuratedHadithTagger()
        ar_text_raw = "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ"
        ar_locked, sha = lock_arabic_verbatim(ar_text_raw)
        self.assertEqual(len(sha), 64)

        ar_data = {
            "metadata": {"sections": {"1": "بدء الوحي", "2": "الإيمان"}},
            "hadiths": [
                {"hadithnumber": 1, "text": ar_text_raw, "reference": {"book": 1, "hadith": 1}},
                {"hadithnumber": 15, "text": "لَا يُؤْمِنُ أَحَدُكُمْ حَتَّى أَكُونَ أَحَبَّ إِلَيْهِ", "reference": {"book": 2, "hadith": 8}},
            ],
        }
        en_data = {
            "metadata": {"sections": {"1": "Revelation", "2": "Belief"}},
            "hadiths": [
                {
                    "hadithnumber": 1,
                    "text": "Narrated 'Umar bin Al-Khattab: The reward of deeds depends upon the intentions.",
                    "grades": [{"name": "Al-Albani", "grade": "Sahih"}],
                    "reference": {"book": 1, "hadith": 1},
                },
                {
                    "hadithnumber": 15,
                    "text": "Narrated Anas: None of you will have faith till he loves me more than his father, his children and all mankind.",
                    "grades": [{"name": "Darussalam", "grade": "Sahih"}],
                    "reference": {"book": 2, "hadith": 8},
                },
            ],
        }
        ur_data = {
            "metadata": {"sections": {"1": "وحی کا بیان", "2": "ایمان کا بیان"}},
            "hadiths": [
                {"hadithnumber": 1, "text": "اعمال کا دارومدار نیتوں پر ہے۔"},
                {"hadithnumber": 15, "text": "تم میں سے کوئی اس وقت تک مومن نہیں ہو سکتا جب تک میں اسے سب سے زیادہ محبوب نہ ہو جاؤں۔"},
            ],
        }

        chapters, entries, stats = transform_book_editions("sahih-bukhari", ar_data, en_data, ur_data, tagger)
        self.assertEqual(len(chapters), 2)
        self.assertEqual(len(entries), 2)
        self.assertEqual(stats["published"], 2)
        self.assertEqual(entries[0].id, "sahih-bukhari:1")
        self.assertEqual(entries[0].arabic_sha256, sha)
        self.assertEqual(entries[0].classical_grader, "Sahihayn Consensus")
        assert_zero_denylisted_entries([e.__dict__ for e in entries])

        # Load into real in-memory SQLite with migrations/0001 + 0002 & execute DENYLIST_SQL_AUDIT_QUERY
        conn = sqlite3.connect(":memory:")
        conn.executescript((REPO_ROOT / "migrations" / "0001_tadabbur_d1.sql").read_text(encoding="utf-8"))
        conn.executescript((REPO_ROOT / "migrations" / "0002_tadabbur_seeds.sql").read_text(encoding="utf-8"))

        for ch in chapters:
            conn.execute(
                "INSERT INTO hadith_chapters (id, book_slug, chapter_number, title_en, title_ur, title_ar, hadith_count) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (ch.id, ch.book_slug, ch.chapter_number, ch.title_en, ch.title_ur, ch.title_ar, ch.hadith_count),
            )
        for e in entries:
            conn.execute(
                """INSERT INTO hadith_entries (
                  id, book_slug, chapter_id, hadith_number, hadith_number_int,
                  narrator_en, narrator_ur, text_arabic, text_urdu, text_english,
                  classical_grade, classical_grader, portion_tag, topic_slug,
                  is_featured, user_queries_text, arabic_sha256, verification_status, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    e.id, e.book_slug, e.chapter_id, e.hadith_number, e.hadith_number_int,
                    e.narrator_en, e.narrator_ur, e.text_arabic, e.text_urdu, e.text_english,
                    e.classical_grade, e.classical_grader, e.portion_tag, e.topic_slug,
                    e.is_featured, e.user_queries_text, e.arabic_sha256, e.verification_status, e.updated_at,
                ),
            )

        audit_rows = conn.execute(DENYLIST_SQL_AUDIT_QUERY).fetchall()
        self.assertEqual(len(audit_rows), 0, "Zero denylisted graders may exist in D1 hadith_entries")
        conn.close()


if __name__ == "__main__":
    unittest.main()
