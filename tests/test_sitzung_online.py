"""Offline tests for the ALLRIS content monitor."""

from __future__ import annotations

import re
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import Mock, patch


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
FIXTURES = REPOSITORY_ROOT / "tests/fixtures/sitzung_online"
sys.path.insert(0, str(REPOSITORY_ROOT / "tools"))

from scan_sitzung_online import (  # noqa: E402
    CalendarMeeting,
    MonitorError,
    build_meeting_record,
    extract_timer_url,
    merge_queue,
    months_for_scan,
    parse_calendar,
    parse_document_page,
    parse_meeting,
    public_url,
    queue_report,
    scan,
)


class CalendarParsingTests(unittest.TestCase):
    def test_extracts_wicket_callback_and_stable_meeting_links(self) -> None:
        initial = (FIXTURES / "calendar_initial.html").read_text(encoding="utf-8")
        populated = (FIXTURES / "calendar_loaded.html").read_text(encoding="utf-8")

        self.assertEqual(
            "./si010?0-1.0-&MM=8&YY=2026",
            extract_timer_url(initial),
        )
        meetings = parse_calendar(
            populated,
            "https://www.papenteich.sitzung-online.de/public/",
        )

        self.assertEqual(["1000328", "1000999"], [item.meeting_id for item in meetings])
        self.assertEqual("2026-08-27", meetings[0].meeting_date)
        self.assertEqual("19:00", meetings[0].meeting_time)

    def test_calculates_months_across_year_boundaries(self) -> None:
        self.assertEqual(
            [(2025, 11), (2025, 12), (2026, 1)],
            months_for_scan(date(2026, 1, 5), 3),
        )


class MeetingParsingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.meeting_url = (
            "https://www.papenteich.sitzung-online.de/public/"
            "to010?SILFDNR=1000328&refresh=false"
        )
        document = (FIXTURES / "meeting.html").read_text(encoding="utf-8")
        self.parsed = parse_meeting(document, self.meeting_url)

    def test_reads_only_explicitly_public_agenda_sections(self) -> None:
        self.assertEqual("44", self.parsed.body_id)
        self.assertEqual(
            ["1007001", "1007002", "1007004"],
            [item.item_id for item in self.parsed.items],
        )
        self.assertNotIn("1007003", [item.item_id for item in self.parsed.items])
        self.assertEqual("1001097", self.parsed.items[1].proposal_id)
        self.assertEqual("5.1", self.parsed.items[1].number)

    def test_builds_review_candidates_and_matches_existing_topics(self) -> None:
        meeting = CalendarMeeting(
            meeting_id="1000328",
            title="Ratssitzung",
            meeting_date="2026-08-27",
            meeting_time="19:00",
            url=self.meeting_url,
        )
        record = build_meeting_record(
            meeting,
            self.parsed,
            {
                "name": "Rat der Gemeinde Rötgesbüttel",
                "area": "municipality-roetgesbuettel",
                "level": "municipality",
            },
            [re.compile(r"^Eröffnung", re.IGNORECASE)],
            {
                "TOLFDNR": {"1007002": {"glass-container-relocation"}},
                "VOLFDNR": {},
            },
        )

        self.assertEqual(["1007002", "1007004"], [item["id"] for item in record["agendaItems"]])
        self.assertEqual("tracked", record["agendaItems"][0]["reviewStatus"])
        self.assertEqual(
            ["glass-container-relocation"],
            record["agendaItems"][0]["matchedTopicIds"],
        )
        self.assertEqual("new", record["agendaItems"][1]["reviewStatus"])


class QueueTests(unittest.TestCase):
    def test_replaces_scanned_months_and_retains_older_meetings(self) -> None:
        previous = {
            "meetings": [
                {
                    "id": "1",
                    "date": "2026-07-10",
                    "time": "18:00",
                    "body": {"id": "44"},
                    "agendaItems": [],
                },
                {
                    "id": "2",
                    "date": "2026-08-10",
                    "time": "18:00",
                    "body": {"id": "44"},
                    "agendaItems": [],
                },
            ]
        }
        replacement = {
            "id": "3",
            "date": "2026-08-20",
            "time": "18:00",
            "body": {"id": "44"},
            "agendaItems": [],
        }

        queue = merge_queue(
            previous,
            [replacement],
            {(2026, 8)},
            "papenteich-sitzung-online",
            "https://www.papenteich.sitzung-online.de/public/",
        )

        self.assertEqual(["1", "3"], [meeting["id"] for meeting in queue["meetings"]])
        self.assertEqual(
            queue,
            merge_queue(
                queue,
                [replacement],
                {(2026, 8)},
                "papenteich-sitzung-online",
                queue["source"]["baseUrl"],
            ),
        )
        self.assertIn("New public agenda candidates: 0", queue_report(previous, queue))

    def test_failed_calendar_does_not_replace_queue(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "queue.yaml"
            output.write_text("meetings: []\n", encoding="utf-8")
            with patch("scan_sitzung_online.ContentMonitorClient") as client:
                client.return_value.calendar.side_effect = MonitorError("calendar unavailable")
                with self.assertRaisesRegex(MonitorError, "calendar unavailable"):
                    scan({
                        "baseUrl": "https://example.org/public/",
                        "lookbackMonths": 2,
                        "requestDelaySeconds": 0.25,
                        "requestTimeoutSeconds": 20,
                        "ignoredAgendaTitlePatterns": [],
                        "mayorReportTitlePatterns": [],
                    }, output, date(2026, 12, 9))
            self.assertEqual("meetings: []\n", output.read_text(encoding="utf-8"))


class PublicDocumentTests(unittest.TestCase):
    def test_mayor_report_overrides_exclusion_and_fingerprints_public_documents(self) -> None:
        meeting_url = "https://example.org/public/to010?SILFDNR=1"
        meeting = CalendarMeeting("1", "Ratssitzung", "2026-12-01", "18:00", meeting_url)
        parsed = parse_meeting("""
            <table id="toTreeTable">
              <tr><th>Öffentlicher Teil</th></tr>
              <tr><td><a id="betreff_2" href="./to020?TOLFDNR=2&amp;SILFDNR=1">Bericht der Bürgermeisterin</a></td></tr>
              <tr><th>Nicht öffentlicher Teil (entfällt)</th></tr>
              <tr><td><a id="betreff_3" href="./to020?TOLFDNR=3&amp;SILFDNR=1">Bericht der Bürgermeisterin</a></td></tr>
            </table>
            <table><tr><th>Öffentlicher Teil</th></tr>
              <tr><td><a id="betreff_4">Fremde Tabelle</a></td></tr>
            </table>
        """, meeting_url)
        client = Mock()
        document = """
            <aside id="anlagenHeaderPanel">
              <a class="attlink pdf" href="./report.pdf">Öffentlicher Bericht</a>
              <a class="attlink pdf" href="./private.pdf">Nichtöffentliche Anlage</a>
            </aside>
            <div class="docPart readOnly"><div><p>Version A.</p></div></div>
        """
        client.get.return_value = document

        def candidate():
            return build_meeting_record(
                meeting,
                parsed,
                {"name": "Rat", "level": "municipality", "area": "municipality-roetgesbuettel"},
                [re.compile("^Bericht")],
                {"TOLFDNR": {}, "VOLFDNR": {}},
                report_patterns=[re.compile("Bürgermeisterin")],
                client=client,
            )["agendaItems"][0]

        self.assertEqual(["2"], [item.item_id for item in parsed.items])
        original = candidate()
        self.assertTrue(original["mayorReport"])
        self.assertEqual(
            [{"title": "Öffentlicher Bericht", "url": "https://example.org/public/report.pdf"}],
            original["documents"],
        )
        client.get.assert_called_once_with("https://example.org/public/to020?TOLFDNR=2&SILFDNR=1")
        client.get.return_value = document.replace("Version A.", "Version B.")
        self.assertNotEqual(original["fingerprint"], candidate()["fingerprint"])
        client.get.return_value = document.replace("./report.pdf", "./updated-report.pdf")
        self.assertNotEqual(original["fingerprint"], candidate()["fingerprint"])

    def test_meeting_documents_are_limited_to_public_minutes_and_notices(self) -> None:
        parser = parse_document_page("""
            <aside id="dokumenteHeaderPanel">
              <a class="doclink" href="./private.pdf">Protokoll nicht öffentlich</a>
              <a class="doclink" href="./public.pdf">Protokoll öffentlich</a>
              <a class="doclink" href="./generic.pdf">Dokument</a>
            </aside>
        """, "https://example.org/public/to010", meeting=True)
        self.assertEqual(["Protokoll öffentlich"], [d["title"] for d in parser.documents()])

    def test_refuses_links_outside_the_public_origin_and_path(self) -> None:
        base = "https://example.org/public/"
        for url in ("http://example.org/public/", "https://other.example/public/", "../ratsinfo/", "%2e%2e/internal/"):
            with self.subTest(url=url), self.assertRaises(MonitorError):
                public_url(base, url)


if __name__ == "__main__":
    unittest.main()
