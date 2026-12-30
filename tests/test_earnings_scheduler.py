from datetime import datetime, timedelta, timezone
from io import StringIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import check_earnings_scheduler as monitor

NOW = datetime(2026, 12, 30, 12, tzinfo=timezone.utc)


def run(minutes, conclusion="success", status="completed", event="schedule", duration=5):
    def ago(n):
        return (NOW - timedelta(minutes=n)).isoformat()

    return {
        "status": status, "event": event, "conclusion": conclusion,
        "created_at": ago(minutes + duration), "updated_at": ago(minutes), "run_started_at": ago(minutes + duration),
    }


class SchedulerTests(unittest.TestCase):
    def test_updated_time_and_success_determine_health(self):
        recent = monitor.assess([run(90, duration=25)], NOW)
        self.assertEqual(recent["state"], "healthy")
        self.assertFalse(recent["alert"])
        self.assertTrue(monitor.assess([run(91)], NOW)["can_recover"])
        self.assertTrue(monitor.assess([], NOW)["can_recover"])
        failure = monitor.assess([run(1, "failure"), run(101)], NOW)
        self.assertEqual(failure["minutes_since_success"], 101)
        self.assertEqual(failure["state"], "failed")
        self.assertTrue(failure["can_recover"])

    def test_active_check_blocks_dispatch_and_stalls_are_visible(self):
        for status, label in [("queued", "queued"), ("pending", "queued"), ("in_progress", "running")]:
            for duration, prefix in [(8, ""), (31, "stuck-")]:
                result = monitor.assess([run(0, None, status, duration=duration), run(5)], NOW)
                self.assertEqual(result["state"], prefix + label)
                self.assertEqual(result["alert"], bool(prefix))
                self.assertFalse(result["can_recover"])
            self.assertFalse(monitor.assess([run(0, None, status), run(300)], NOW)["can_recover"])

    def test_failed_dispatch_does_not_trigger_an_unbounded_chain(self):
        failed = run(2, "failure", event="workflow_dispatch")
        result = monitor.assess([failed, run(110)], NOW)
        self.assertTrue(result["alert"])
        self.assertTrue(result["cooldown"])
        self.assertFalse(result["can_recover"])
        self.assertTrue(monitor.assess([failed, run(110)], NOW + timedelta(minutes=91))["can_recover"])

    def test_default_and_external_mode_never_dispatch(self):
        with patch.object(monitor, "read_runs", return_value=[]), patch.object(monitor.subprocess, "run") as gh, \
                patch("sys.stdout", new_callable=StringIO):
            self.assertEqual(monitor.main([]), 1)
            self.assertEqual(monitor.main(["--check-only"]), 1)
            gh.assert_not_called()
            self.assertEqual(monitor.main(["--recover"]), 1)
            gh.assert_called_once()

    def test_tokenless_get_only_and_api_failure_reporting(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(monitor, "urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value = StringIO('{"workflow_runs":[]}')
            self.assertEqual(monitor.read_runs("coattail/tech-analysis", "earnings-watch.yml"), [])
            request = urlopen.call_args.args[0]
            self.assertEqual(request.get_method(), "GET")
            self.assertNotIn("Authorization", request.headers)
        with tempfile.TemporaryDirectory() as directory:
            summary = Path(directory) / "summary.md"
            with patch.dict(os.environ, {"GITHUB_ACTIONS": "true", "GITHUB_STEP_SUMMARY": str(summary)}), \
                    patch.object(monitor, "read_runs", side_effect=OSError("offline")), \
                    patch("sys.stdout", new_callable=StringIO) as stdout, patch.object(monitor.subprocess, "run") as gh:
                self.assertEqual(monitor.main(["--recover"]), 2)
                gh.assert_not_called()
                self.assertIn("::error::", stdout.getvalue())
                self.assertIn("offline", summary.read_text())
