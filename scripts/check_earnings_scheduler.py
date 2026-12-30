"""Observe completed earnings checks. Recovery requires an explicit --recover."""
import argparse
from datetime import datetime, timezone
import json
import os
import re
import subprocess
import sys
from urllib.request import Request, urlopen

MAX_SUCCESS_AGE = 90
STUCK_AFTER = 30
RECOVERY_COOLDOWN = 90
ACTIVE = {"queued", "requested", "in_progress", "waiting", "pending"}


def timestamp(run, key):
    return datetime.fromisoformat(run[key].replace("Z", "+00:00"))


def assess(runs, now):
    def age(instant):
        return (now - instant).total_seconds() / 60

    completed = [r for r in runs if r["status"] == "completed"]
    latest = max(completed, key=lambda r: timestamp(r, "updated_at"), default=None)
    last_success = max((timestamp(r, "updated_at") for r in completed if r.get("conclusion") == "success"), default=None)
    overdue = last_success is None or age(last_success) > MAX_SUCCESS_AGE
    unsuccessful = bool(latest and latest.get("conclusion") != "success")
    active = [r for r in runs if r["status"] in ACTIVE]
    queued = [r for r in active if r["status"] != "in_progress"]
    running = [r for r in active if r["status"] == "in_progress"]
    stalled = False
    if active:
        oldest = min(active, key=lambda r: timestamp(r, "created_at"))
        waiting = oldest["status"] != "in_progress"
        start = "created_at" if waiting or not oldest.get("run_started_at") else "run_started_at"
        stalled = age(timestamp(oldest, start)) > STUCK_AFTER
        state = ("stuck-" if stalled else "") + ("queued" if waiting else "running")
    elif unsuccessful:
        state = "failed"
    else:
        state = "overdue" if overdue else "healthy"
    cooldown = any(
        r.get("event") == "workflow_dispatch" and
        age(timestamp(r, "updated_at" if r["status"] == "completed" else "created_at")) < RECOVERY_COOLDOWN
        for r in runs
    )
    return {
        "state": state, "latest_conclusion": latest.get("conclusion") if latest else None,
        "last_success_utc": last_success.isoformat() if last_success else None,
        "minutes_since_success": round(age(last_success), 1) if last_success else None,
        "overdue": overdue, "queued": len(queued), "running": len(running), "cooldown": cooldown,
        "alert": overdue or unsuccessful or stalled,
        "can_recover": (overdue or unsuccessful) and not active and not cooldown,
    }


def read_runs(repo, workflow):
    # GET is sufficient for public repositories. Only the optional dispatch
    # uses the GitHub CLI and requires actions:write.
    url = f"https://api.github.com/repos/{repo}/actions/workflows/{workflow}/runs?per_page=100&branch=main"
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Tech-Analysis-Earnings-Watchdog"}
    if os.environ.get("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
    with urlopen(Request(url, headers=headers), timeout=25) as response:
        return json.load(response)["workflow_runs"]


def log(message, alert):
    print(message)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write("### Earnings schedule\n\n" + message + "\n")
    if alert and os.environ.get("GITHUB_ACTIONS"):
        print("::error::" + message.replace("\n", " "))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "coattail/tech-analysis"))
    parser.add_argument("--workflow", default=os.environ.get("TARGET_WORKFLOW", "earnings-watch.yml"))
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--check-only", action="store_true", help="Read status without dispatching (default)")
    actions.add_argument("--recover", action="store_true", help="Dispatch a single eligible recovery via gh")
    args = parser.parse_args(argv)
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", args.repo) or not re.fullmatch(r"[\w.-]+\.ya?ml", args.workflow):
        parser.error("Invalid repository or workflow name")
    result = {}
    try:
        result = assess(read_runs(args.repo, args.workflow), datetime.now(timezone.utc))
        result["recovery"] = "read-only" if not args.recover else "skipped"
        if args.recover and result["can_recover"]:
            subprocess.run(
                ["gh", "workflow", "run", args.workflow, "--repo", args.repo, "--ref", "main"],
                check=True, timeout=30,
            )
            result["recovery"] = "dispatched"
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        log("Earnings monitor failed. " + str(error) + " " + json.dumps(result), True)
        return 2
    # A dispatch is not a successful poll. Keep the alert until data was checked.
    log(json.dumps(result, sort_keys=True), result["alert"])
    return 1 if result["alert"] else 0


if __name__ == "__main__":
    sys.exit(main())
