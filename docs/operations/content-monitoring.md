# Content change monitoring

Start an editorial check with the [source-review runbook](source-review.md).
The ALLRIS monitor discovers changes in the public Papenteich meeting calendar
and related agenda and document links. Its generated candidate queue
[`content/review/sitzung-online.yaml`](../../content/review/sitzung-online.yaml)
and human [decision ledger](../../content/review/decisions/sitzung-online.yaml)
stay outside the published data. The scanner writes only its queue and optional
report. It has no write path to topics, editorial decisions, or the portal's
last-complete source review.

## Run locally

From the repository root with the documented [development environment](../PROJECT.md#validation-commands):

```bash
python tools/scan_sitzung_online.py --report /tmp/roetgesportal-content-monitor.md
python tools/validate_content.py
git diff -- content/review/sitzung-online.yaml
```

The [configuration](../../config/content-monitor.yaml) selects municipal and
joint-municipality bodies by ID, sets the scan window and excludes procedural
items without a proposal. Report-like agenda titles override those exclusions.
Factions and groups are outside the configured scope. The current and previous
calendar month are scanned by default using the Berlin date. Pass `--months N`
to cover longer gaps or include an older meeting with outstanding minutes. Each
scanned month replaces that slice of the queue only after the scan succeeds.
Older records are retained. The queue contains no scan timestamp.

The scanner starts with items under an explicit public agenda heading, follows
available public item and proposal pages, and records visible document and
attachment links. On meeting pages it keeps explicitly public minutes and
meeting notices. Requests and redirects are confined to the configured HTTPS
origin and public path. No document bodies or attachment files are exported.
Changes in the queue cover agenda metadata, observed links and fingerprints of
recognized public proposal and minutes text. A file replaced
at the same URL, a publication outside the calendar window, an unexpected
source layout, or a report under an unexpected agenda title can escape
detection. Review the official calendar independently and open the primary
documents for every material claim, including public reports and annexes.
Open Wicket attachments from their public item page in the same browser
session. A copied attachment link can return HTML instead of the file.
Missing links, removals and empty results establish no political outcome.

The queue compares stable ALLRIS agenda and proposal IDs with existing topic
sources to mark candidates as `tracked` or `new`. Reports and updates can affect
more topics than a candidate's matched ID suggests. The summary surfaces
changed meeting document links, new/changed/removed agenda candidates, and
the status of human decisions.

## Record a decision

Add entries to the separate human ledger. Copy the candidate ID and fingerprint
from the queue and cite the official document/section in the reason where useful.

```yaml
- candidateId: 1000427/1008064
  decision: create-topic
  topicId: papenteich-town-hall-feasibility-study
  reason: The proposal concerns a durable joint-municipality project.
  reviewedFingerprint: sha256:...
  reviewedAt: "2026-09-04"
```

Use `create-topic` or `update-topic` with the topic ID for an editorial change,
`no-topic` for a candidate outside scope or without a material development, and
`defer` when more editorial work or evidence is needed. A changed fingerprint
makes an earlier decision stale. Keep relevant notices, report sections without
candidate IDs, removals, and unresolved sources in the dated review record.
The scanner never edits the ledger.

## GitHub preview

[Preview content monitor](../../.github/workflows/content-monitor-preview.yml)
runs manually and is scheduled weekly on Tuesday at 06:23 UTC on the default
branch. Scheduled runs use the two-month window. Check the Actions runs if the
schedule or an individual run is delayed, disabled, or failed. The job has
read-only repository permissions and uploads the proposed queue, current
ledger, summary and queue diff for 14 days. The scheduled job only discovers
candidates. It cannot certify coverage, update a date, push, open a pull request,
or deploy.
