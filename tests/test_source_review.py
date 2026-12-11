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
        self.record = self.root / "docs/reviews/source-review-2026-10-12.md"
        self.record.parent.mkdir(parents=True)

    def write_review(self, review, record=None):
        (record or self.record).write_text(
            f"---\n{yaml.safe_dump(review, allow_unicode=True)}---\n\n# Fixture review\n",
            encoding="utf-8",
        )

    def review(self, outcome="no-new-publications"):
        return {
            "outcome": outcome,
            "scope": {"from": "2026-10-01", "through": "2026-10-12", "description": "Öffentliche Sitzungen"},
            "sources": [{"title": "Bürgerinformationssystem", "url": "https://example.org/public/"}],
        }

    def test_initial_state_and_successful_review_without_topic_changes(self):
        self.write_review({"outcome": "incomplete"})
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

    def test_pending_editorial_work_is_valid_but_its_details_are_excluded_from_export(self):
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

        failed_record = self.record.with_name("source-review-2026-10-20.md")
        self.write_review({"outcome": "incomplete"}, failed_record)
        build_portal(self.root, self.output)
        self.assertEqual(last_complete, self.artifact.read_bytes())

        self.write_review({"outcome": "incorporated"}, failed_record)
        with self.assertRaisesRegex(ValueError, "source-review-2026-10-20.md:.*'scope' is a required property"):
            build_portal(self.root, self.output)
        self.assertEqual(last_complete, self.artifact.read_bytes())

    def test_newest_complete_report_is_selected_by_inspection_date(self):
        newest_record = self.record.with_name("source-review-2026-10-14.md")
        newest_review = self.review("incorporated")
        newest_review["scope"]["through"] = "2026-10-13"
        self.write_review(newest_review, newest_record)
        self.write_review(self.review())
        build_portal(self.root, self.output)
        public = json.loads(self.artifact.read_text())["latestComplete"]
        self.assertEqual("2026-10-14", public["date"])
        self.assertEqual(newest_review["scope"], public["scope"])
        self.assertEqual("incorporated", public["outcome"])

    def test_report_requires_valid_filename_and_coherent_scope(self):
        review = self.review()
        review["scope"]["through"] = "2026-10-13"
        self.write_review(review)
        self.write_review({"outcome": "incomplete"}, self.record.with_name("source-review-latest.md"))
        _, errors = validate_repository(self.root)
        self.assertTrue(any("scope.from <= scope.through <= report date" in error for error in errors))
        self.assertTrue(any("expected a report named" in error for error in errors))

    def test_report_requires_front_matter_and_a_body(self):
        self.record.write_text("# Fixture review without metadata\n", encoding="utf-8")
        empty_record = self.record.with_name("source-review-2026-10-13.md")
        empty_record.write_text("---\noutcome: incomplete\n---\n", encoding="utf-8")
        _, errors = validate_repository(self.root)
        self.assertTrue(any("expected YAML front matter" in error for error in errors))
        self.assertTrue(any("expected an editorial report" in error for error in errors))
