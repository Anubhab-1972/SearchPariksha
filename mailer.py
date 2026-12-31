"""
Direct SMTP email alerts for SearchPariksha.
Uses Python's built-in smtplib and EmailMessage (no external services or API keys).
Requires SMTP_EMAIL and SMTP_APP_PASSWORD environment variables (e.g. from GitHub Secrets).
"""

from datetime import datetime
from email.message import EmailMessage
import html
import os
import smtplib


def send_captcha_alert(blocked_items, test_mode=False):
    """
    Send an email listing portals that hit a CAPTCHA or anti-bot gate.
    Returns True if an email was sent, False if skipped or failed cleanly.
    """
    smtp_email = os.environ.get("SMTP_EMAIL", "").strip()
    smtp_password = os.environ.get("SMTP_APP_PASSWORD", "").strip()
    to_email = os.environ.get("ALERT_TO_EMAIL", "").strip() or smtp_email

    if not smtp_email or not smtp_password:
        print("[MAIL] SMTP_EMAIL or SMTP_APP_PASSWORD not configured; skipping email alert.")
        return False

    if not blocked_items and not test_mode:
        return False

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M UTC")
    msg = EmailMessage()
    msg["From"] = f"SearchPariksha Bot <{smtp_email}>"
    msg["To"] = to_email

    if test_mode and not blocked_items:
        msg["Subject"] = "[SearchPariksha] Email Alert Configuration Test Passed"
        plain_body = (
            "Your SearchPariksha GitHub Actions email alert is working properly.\n\n"
            f"Checked at: {now_str}\n"
            "Whenever an official exam portal blocks the scraper with a CAPTCHA or verification gate, "
            "you will receive a direct notification here with the portal link.\n"
        )
        html_body = f"""
        <html><body style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
          <h2 style="color: #0b1c5f;">SearchPariksha Alert System Active</h2>
          <p>This is a confirmation email verifying that <strong>SMTP_EMAIL</strong> and <strong>SMTP_APP_PASSWORD</strong> work correctly.</p>
          <p style="color: #555; font-size: 0.9em;">Timestamp: {html.escape(now_str)}</p>
        </body></html>
        """
    else:
        count = len(blocked_items)
        names_preview = ", ".join(item["exam_name"] for item in blocked_items[:3])
        if count > 3:
            names_preview += f" (+{count - 3} more)"
        msg["Subject"] = f"[SearchPariksha] Manual Check Needed (CAPTCHA): {names_preview}"

        plain_lines = [
            "SearchPariksha could not check the following official exam portal(s) because a CAPTCHA or anti-bot verification gate was encountered:",
            "",
        ]
        html_rows = []
        for item in blocked_items:
            exam_name = item["exam_name"]
            portal_url = item["portal_url"]
            reason = item["reason"]
            plain_lines.append(f"- {exam_name}")
            plain_lines.append(f"  Portal: {portal_url}")
            plain_lines.append(f"  Reason: {reason}")
            plain_lines.append("")
            html_rows.append(
                "<tr>"
                f"<td style='padding:8px 10px; border:1px solid #ddd;'><strong>{html.escape(exam_name)}</strong></td>"
                f"<td style='padding:8px 10px; border:1px solid #ddd;'><a href='{html.escape(portal_url)}'>{html.escape(portal_url)}</a></td>"
                f"<td style='padding:8px 10px; border:1px solid #ddd;'>{html.escape(reason)}</td>"
                "</tr>"
            )

        plain_lines.append(f"Checked at: {now_str}")
        plain_lines.append("All other unblocked portals continued updating normally.")
        plain_body = "\n".join(plain_lines)

        html_body = f"""
        <html><body style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
          <h2 style="color: #b71c1c;">CAPTCHA / Verification Gate Detected</h2>
          <p>The automated scraper hit a CAPTCHA or verification challenge on the portal(s) below and stopped cleanly (no bypass attempted):</p>
          <table style="border-collapse: collapse; width: 100%; max-width: 720px; margin: 14px 0;">
            <thead>
              <tr style="background: #f4f6f9; text-align: left;">
                <th style="padding:8px 10px; border:1px solid #ddd;">Exam</th>
                <th style="padding:8px 10px; border:1px solid #ddd;">Official Portal</th>
                <th style="padding:8px 10px; border:1px solid #ddd;">Block Details</th>
              </tr>
            </thead>
            <tbody>
              {''.join(html_rows)}
            </tbody>
          </table>
          <p style="color: #555; font-size: 0.9em;">
            Checked at: {html.escape(now_str)}<br>
            Note: Unblocked portals continued updating normally. Repeat alerts for the same portal are rate-limited to once every 7 days.
          </p>
        </body></html>
        """

    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    smtp_host = os.environ.get("SMTP_HOST", "smtp.gmail.com").strip() or "smtp.gmail.com"
    smtp_port = int(os.environ.get("SMTP_PORT", "587"))

    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(smtp_email, smtp_password)
            server.send_message(msg)
        print(f"[MAIL] Sent notification email cleanly to {to_email}.")
        return True
    except Exception as exc:
        print(f"[MAIL ERROR] Could not send SMTP email via {smtp_host}:{smtp_port}: {exc}")
        return False
