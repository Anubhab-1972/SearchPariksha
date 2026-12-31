"""
Automated Exam Date Updater for SearchPariksha (Zero-AI Direct Portal Scraper).

This script:
1. Reads exams.json
2. Checks authoritative official exam portals directly (zero LLM/API keys needed)
3. Updates exams.json with verified dates/statuses
4. Sends a direct SMTP email alert whenever a portal blocks automation with a CAPTCHA
   or anti-bot verification gate (never attempts to bypass CAPTCHAs)
"""

import argparse
from datetime import date, datetime
import json
import os
import sys

from mailer import send_captcha_alert
from portal_scrapers import (
    CaptchaBlockedError,
    PortalUnreachableError,
    check_exam_portal,
    create_session,
    parse_iso_date,
)

EXAMS_JSON_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exams.json")
LIVE_STATUSES = ("LIVE_REGISTRATION_OPEN", "LIVE_ADMIT_CARD", "LIVE_CITY_INTIMATION")
CAPTCHA_ALERT_COOLDOWN_DAYS = 7


def load_exams():
    """Load the current exams database from JSON file."""
    with open(EXAMS_JSON_PATH, "r", encoding="utf-8-sig") as f:
        return json.load(f)


def save_exams(exams):
    """Save the updated exams database cleanly (UTF-8 without BOM)."""
    with open(EXAMS_JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(exams, f, indent=2, ensure_ascii=False)
    print(f"[OK] Saved {len(exams)} exams to {EXAMS_JSON_PATH}")


def auto_archive_expired(exam, today):
    """
    Archive any exam still marked LIVE_* in exams.json whose archive_after
    (or exact calDate) is strictly in the past. Returns True if modified.
    """
    status = exam.get("status_code", "UPCOMING")
    if status not in LIVE_STATUSES:
        return False

    cutoff = parse_iso_date(exam.get("archive_after"))
    if not cutoff and exam.get("hasExactDate"):
        cutoff = parse_iso_date(exam.get("calDate"))

    if cutoff and today > cutoff:
        exam["status_code"] = "UPCOMING"
        exam["dateStr"] = exam.get("next_cycle_text") or "Registration ended! Exam Date / Admit Card to be announced"
        exam["hasExactDate"] = False
        if exam.get("next_cycle_date"):
            exam["calDate"] = exam["next_cycle_date"]
        print(f"  [AUTO-ARCHIVE] {exam['id']}: expired on {cutoff.isoformat()} -> UPCOMING")
        return True
    return False


def should_check_exam(exam, today):
    """Smart caching logic so we only check portals when needed."""
    status = exam.get("status_code", "UPCOMING")
    cal_date = parse_iso_date(exam.get("calDate"))
    last_checked = parse_iso_date(exam.get("last_checked_date"))

    # 0. Seasonal check_from_month: skip early months unless expected date has already arrived
    check_from_month = exam.get("check_from_month")
    if check_from_month and status not in LIVE_STATUSES:
        if (not cal_date or cal_date > today) and today.month < int(check_from_month):
            return False, f"Seasonal exam - checking starts month {check_from_month} (currently month {today.month})"

    # 1. LIVE exams with a future deadline -> already active, skip until close/after
    if status in LIVE_STATUSES and cal_date and cal_date > today:
        return False, f"Active live deadline ({cal_date.isoformat()}) is in the future"

    # 2. PAST exams -> check weekly
    if status == "PAST" and last_checked and (today - last_checked).days < 7:
        days_left = 7 - (today - last_checked).days
        return False, f"PAST exam - checking again in {days_left} days"

    # 3. Closed exams whose exam date is > 30 days away -> check every 4 days
    is_closed = any(w in (exam.get("dateStr") or "").lower() for w in ("registration ended", "ended", "opens next year"))
    if is_closed and cal_date and (cal_date - today).days > 30:
        if last_checked and (today - last_checked).days < 4:
            days_left = 4 - (today - last_checked).days
            return False, f"Closed & >30 days out - checking again in {days_left} days"

    # 4. Already checked today
    if last_checked and (today - last_checked).days < 1:
        return False, "Already checked today"

    return True, "Needs check"


def apply_portal_result(exam, result, today_str):
    """Apply parsed portal updates to an exam dict. Returns True if meaningful data changed."""
    changed = False
    new_status = result.get("status_code", exam.get("status_code", "UPCOMING"))
    new_text = result.get("display_text", exam.get("dateStr", ""))
    new_exact = bool(result.get("hasExactDate", exam.get("hasExactDate", False)))
    new_cal = result.get("calDate")

    if (
        exam.get("status_code") != new_status
        or exam.get("dateStr") != new_text
        or exam.get("hasExactDate") != new_exact
        or (new_cal and exam.get("calDate") != new_cal)
    ):
        changed = True

    exam["status_code"] = new_status
    exam["dateStr"] = new_text
    exam["hasExactDate"] = new_exact
    if new_cal:
        exam["calDate"] = new_cal
    if result.get("archive_after"):
        exam["archive_after"] = result["archive_after"]
    exam["last_checked_date"] = today_str
    return changed


def should_send_captcha_alert(exam, today, force_alert=False):
    if force_alert:
        return True
    last_alert = parse_iso_date(exam.get("last_captcha_alert"))
    if not last_alert:
        return True
    return (today - last_alert).days >= CAPTCHA_ALERT_COOLDOWN_DAYS


def update_all_exams(dry_run=False, test_email=False, force_captcha_email=False):
    today = date.today()
    today_str = today.isoformat()
    exams = load_exams()
    session = create_session()

    gate_exams = [e for e in exams if e["id"].startswith("gate_")]
    non_gate_exams = [e for e in exams if not e["id"].startswith("gate_")]

    stats = {
        "checked": 0,
        "updated": 0,
        "archived": 0,
        "unreachable": 0,
        "captcha_blocked": [],
    }
    alerts_to_send = []

    # 1. Auto-archive expired LIVE entries first
    for exam in exams:
        if auto_archive_expired(exam, today):
            stats["archived"] += 1

    # 2. Check GATE (single request for all 18 papers)
    if gate_exams:
        needs_check, reason = should_check_exam(gate_exams[0], today)
        if needs_check:
            print("\n[GATE] Checking official GATE 2027 portal...")
            stats["checked"] += 1
            try:
                gate_result = check_exam_portal(session, gate_exams[0], today)
                if gate_result:
                    gate_changed = False
                    for g in gate_exams:
                        if apply_portal_result(g, gate_result, today_str):
                            gate_changed = True
                    if gate_changed:
                        stats["updated"] += len(gate_exams)
                    print(f"  [GATE] -> {gate_result['status_code']}: {gate_result['display_text']}")
                else:
                    for g in gate_exams:
                        g["last_checked_date"] = today_str
                    print("  [GATE] Checked cleanly - no change")
            except CaptchaBlockedError as exc:
                print(f"  [CAPTCHA BLOCKED] GATE ({exc.portal_url}): {exc.reason}")
                stats["captcha_blocked"].append({"exam_name": "GATE (All Papers)", "portal_url": exc.portal_url, "reason": exc.reason})
                if should_send_captcha_alert(gate_exams[0], today, force_captcha_email):
                    alerts_to_send.append({"exam_name": "GATE (All Papers)", "portal_url": exc.portal_url, "reason": exc.reason})
                    for g in gate_exams:
                        g["last_captcha_alert"] = today_str
                for g in gate_exams:
                    g["last_checked_date"] = today_str
            except PortalUnreachableError as exc:
                stats["unreachable"] += 1
                print(f"  [SKIP] GATE portal unreachable: {exc.reason}")
        else:
            print(f"\n[GATE] Skipping: {reason}")

    # 3. Check individual non-GATE portals
    for exam in non_gate_exams:
        needs_check, reason = should_check_exam(exam, today)
        if not needs_check:
            print(f"\n[{exam['id']}] Skipping: {reason}")
            continue

        print(f"\n[{exam['id']}] Checking {exam['name']}...")
        stats["checked"] += 1
        try:
            result = check_exam_portal(session, exam, today)
            if result:
                if apply_portal_result(exam, result, today_str):
                    stats["updated"] += 1
                print(f"  [{exam['id']}] -> {result['status_code']}: {result['display_text']}")
            else:
                exam["last_checked_date"] = today_str
                print(f"  [{exam['id']}] Checked cleanly - no change")
        except CaptchaBlockedError as exc:
            print(f"  [CAPTCHA BLOCKED] {exam['name']} ({exc.portal_url}): {exc.reason}")
            stats["captcha_blocked"].append({
                "exam_name": exam["name"],
                "portal_url": exc.portal_url,
                "reason": exc.reason,
            })
            if should_send_captcha_alert(exam, today, force_captcha_email):
                alerts_to_send.append({
                    "exam_name": exam["name"],
                    "portal_url": exc.portal_url,
                    "reason": exc.reason,
                })
                exam["last_captcha_alert"] = today_str
            exam["last_checked_date"] = today_str
        except PortalUnreachableError as exc:
            stats["unreachable"] += 1
            print(f"  [SKIP] {exam['name']} portal unreachable: {exc.reason}")

    # 4. Save updated database
    if dry_run:
        print("\n[DRY-RUN] Skipping write to exams.json")
    else:
        save_exams(exams)

    # 5. Send direct SMTP email if any CAPTCHAs were encountered or test_email requested
    email_sent = False
    if not dry_run and (alerts_to_send or test_email):
        email_sent = send_captcha_alert(alerts_to_send, test_mode=test_email)

    live_now = [e["name"] for e in exams if e.get("status_code") in LIVE_STATUSES]

    print(f"\n{'=' * 55}")
    print(f"PORTAL CHECK COMPLETE: {today.isoformat()}")
    print(f"Portals checked: {stats['checked']} | Updated: {stats['updated']} | Auto-archived: {stats['archived']}")
    print(f"CAPTCHA blocks: {len(stats['captcha_blocked'])} | Unreachable: {stats['unreachable']} | Email sent: {email_sent}")
    print(f"Currently LIVE ({len(live_now)}): {', '.join(live_now) if live_now else 'none'}")
    print(f"{'=' * 55}")

    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        try:
            with open(summary_path, "a", encoding="utf-8") as f:
                f.write(
                    "## Exam Portal Updater (Direct Check)\n\n"
                    f"- **Portals checked:** {stats['checked']}\n"
                    f"- **Exams updated:** {stats['updated']} (auto-archived: {stats['archived']})\n"
                    f"- **CAPTCHA blocks:** {len(stats['captcha_blocked'])}\n"
                    f"- **Email alert sent:** {email_sent}\n"
                    f"- **Currently LIVE:** {', '.join(live_now) if live_now else '_none_'}\n"
                )
                if stats["captcha_blocked"]:
                    f.write("\n### Portals Requiring Manual CAPTCHA Check\n")
                    for b in stats["captcha_blocked"]:
                        f.write(f"- **{b['exam_name']}** ({b['portal_url']}): {b['reason']}\n")
        except Exception as exc:
            print(f"[WARN] Could not write step summary: {exc}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SearchPariksha Official Portal Updater")
    parser.add_argument("--dry-run", action="store_true", help="Run checks without saving exams.json or sending email")
    parser.add_argument("--test-email", action="store_true", help="Send a test SMTP email if no CAPTCHA alert is triggered")
    parser.add_argument("--force-captcha-email", action="store_true", help="Ignore 7-day cooldown for CAPTCHA email alerts")
    args = parser.parse_args()

    print("=" * 55)
    print("SEARCHPARIKSHA DIRECT PORTAL UPDATER")
    print(f"Started at: {datetime.now().isoformat()}")
    print("=" * 55)
    update_all_exams(
        dry_run=args.dry_run,
        test_email=args.test_email,
        force_captcha_email=args.force_captcha_email,
    )
