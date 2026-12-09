"""Verify that only a documented complete review reaches public artifacts."""

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPOSITORY_ROOT / "tools"))

from build_portal import build_portal  # noqa: E402
from validate_content import validate_repository  # noqa: E402


class SourceReviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for directory in ("content", "config", "schemas"):
            shutil.copytree(REPOSITORY_ROOT / directory, self.root / directory)
        self.output = self.root / "output"
        self.artifact = self.output / "source-review.json"
        self.metadata = self.root / "content/editorial/source-review.yaml"
        self.record = self.root / "docs/reviews/source-review-2026-10-12.md"
        self.record.parent.mkdir(parents=True)

    def write_review(self, review):
        self.metadata.write_text(
            yaml.safe_dump({"id": "source-review", "version": 1, "latestComplete": review}),
            encoding="utf-8",
        )

    def review(self, outcome="no-new-publications"):
        self.record.write_text("# Fixture review\n", encoding="utf-8")
        return {
            "date": "2026-10-12",
            "outcome": outcome,
            "scope": {"from": "2026-10-01", "through": "2026-10-12", "description": "Öffentliche Sitzungen"},
            "sources": [{"title": "Bürgerinformationssystem", "url": "https://example.org/public/"}],
            "record": self.record.relative_to(self.root).as_posix(),
        }

    def test_initial_state_and_successful_review_without_topic_changes(self):
        self.write_review(None)
        build_portal(self.root, self.output)
        self.assertIsNone(json.loads(self.artifact.read_text())["latestComplete"])
        activities = (self.output / "latest-activity.json").read_bytes()
        topics = (self.output / "datasets/topics.json").read_bytes()

        review = self.review()
        self.write_review(review)
        build_portal(self.root, self.output)
        first = self.artifact.read_bytes()
        public = json.loads(first)["latestComplete"]
        self.assertEqual("2026-10-12", public["date"])
        self.assertEqual("no-new-publications", public["outcome"])
        self.assertEqual(review["scope"], public["scope"])
        self.assertEqual(review["sources"], public["sources"])
        self.assertNotIn("record", public)
        build_portal(self.root, self.output)
        self.assertEqual(first, self.artifact.read_bytes())
        self.assertEqual(activities, (self.output / "latest-activity.json").read_bytes())
        self.assertEqual(topics, (self.output / "datasets/topics.json").read_bytes())

    def test_review_with_topic_changes_keeps_independent_dates(self):
        self.write_review(self.review("incorporated"))
        path = self.root / "content/topics/aukenroth-residential-development.yaml"
        topic = yaml.safe_load(path.read_text(encoding="utf-8"))
        topic["summary"] = "Geänderter redaktioneller Testtext."
        topic["dates"]["updatedAt"] = "2026-10-13"
        path.write_text(yaml.safe_dump(topic), encoding="utf-8")
        build_portal(self.root, self.output)
        public = json.loads(self.artifact.read_text())["latestComplete"]
        self.assertEqual("incorporated", public["outcome"])
        self.assertEqual("2026-10-12", public["date"])
        generated_topic = self.output / "topics/aukenroth-residential-development.json"
        self.assertEqual(topic, {
            key: value for key, value in json.loads(generated_topic.read_text())["topic"].items()
            if key != "relevantAreaIds"
        })

    def test_pending_editorial_work_is_valid_but_its_details_are_private(self):
        review = self.review("pending-editorial")
        self.write_review(review)
        self.assertTrue(validate_repository(self.root)[1])
        review["pending"] = [{"title": "Offene redaktionelle Bearbeitung", "url": "https://example.org/item"}]
        self.write_review(review)
        build_portal(self.root, self.output)
        public = json.loads(self.artifact.read_text())["latestComplete"]
        self.assertEqual("pending-editorial", public["outcome"])
        self.assertNotIn("pending", public)
        self.assertNotIn("Offene redaktionelle Bearbeitung", self.artifact.read_text())

    def test_incomplete_review_preserves_last_complete_output(self):
        review = self.review()
        self.write_review(review)
        build_portal(self.root, self.output)
        last_complete = self.artifact.read_bytes()

        # A failed attempt can add a dated note while leaving the last complete entry alone.
        failed_record = self.record.with_name("source-review-2026-10-20.md")
        failed_record.write_text("# Incomplete: public minutes inaccessible\n", encoding="utf-8")
        build_portal(self.root, self.output)
        self.assertEqual(last_complete, self.artifact.read_bytes())

        self.write_review({**review, "date": "2026-10-20", "outcome": "incomplete"})
        with self.assertRaisesRegex(ValueError, "latestComplete.outcome"):
            build_portal(self.root, self.output)
        self.assertEqual(last_complete, self.artifact.read_bytes())

    def test_review_requires_a_dated_record_and_coherent_scope(self):
        review = self.review()
        review["scope"]["through"] = "2026-10-13"
        self.record.unlink()
        self.write_review(review)
        _, errors = validate_repository(self.root)
        self.assertTrue(any("scope.from <= scope.through <= date" in error for error in errors))
        self.assertTrue(any("record must point to the dated review file" in error for error in errors))
