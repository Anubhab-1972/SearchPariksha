"""
Official-portal scrapers and CAPTCHA/anti-bot detectors for SearchPariksha.
Zero AI / LLM dependencies: fetches authoritative exam portals directly.
Never bypasses CAPTCHAs or verification challenges; raises CaptchaBlockedError instead.
"""

from datetime import date, datetime, timedelta
import re
from urllib.parse import urljoin
import xml.etree.ElementTree as ET

from bs4 import BeautifulSoup, Comment
import requests

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

MONTH_NAMES = [
    "", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
]
MONTH_SHORT = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


class CaptchaBlockedError(Exception):
    """Raised when an official portal presents a CAPTCHA or anti-bot verification page."""

    def __init__(self, portal_url, reason, status_code=None):
        super().__init__(reason)
        self.portal_url = portal_url
        self.reason = reason
        self.status_code = status_code


class PortalUnreachableError(Exception):
    """Raised when an official portal times out or returns a server error (not a CAPTCHA)."""

    def __init__(self, portal_url, reason):
        super().__init__(reason)
        self.portal_url = portal_url
        self.reason = reason


def create_session():
    session = requests.Session()
    session.headers.update({
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
        "Accept-Language": "en-IN,en-US;q=0.9,en;q=0.8",
    })
    return session


def detect_captcha(status_code, html_text, final_url):
    """
    Detect real CAPTCHAs or anti-bot challenge gates without false positives
    on normal CDN asset URLs (e.g. cdnjs.cloudflare.com).
    Returns a reason string if blocked, or None if clean.
    """
    lower = (html_text or "").lower()
    title_match = re.search(r"<title[^>]*>(.*?)</title>", lower, re.S)
    title = re.sub(r"\s+", " ", title_match.group(1)).strip() if title_match else ""

    if "challenges.cloudflare.com/turnstile" in lower:
        return f"Cloudflare Turnstile verification challenge (HTTP {status_code})"
    if "/cdn-cgi/challenge-platform" in lower or "cf-browser-verification" in lower or "cf_chl_opt" in lower:
        return f"Cloudflare browser challenge gate (HTTP {status_code})"
    if "just a moment..." in title or "attention required!" in title or "verification" == title.split("-")[-1].strip():
        return f"Anti-bot verification page ('{title}', HTTP {status_code})"
    if "verify you are human" in lower or "enable javascript and cookies to continue" in lower:
        return f"Human verification gate (HTTP {status_code})"
    if ("g-recaptcha" in lower or "www.google.com/recaptcha/api" in lower) and (
        status_code in (403, 429, 503) or "robot" in lower or "captcha" in title
    ):
        return f"reCAPTCHA challenge (HTTP {status_code})"
    if "js.hcaptcha.com" in lower or "class=\"h-captcha\"" in lower:
        return f"hCaptcha verification gate (HTTP {status_code})"
    if status_code in (403, 429):
        return f"Access blocked / rate-limited by portal (HTTP {status_code})"
    return None


def fetch_url(session, url, timeout=14):
    """Fetch a URL and raise CaptchaBlockedError or PortalUnreachableError cleanly."""
    try:
        resp = session.get(url, timeout=timeout, allow_redirects=True)
    except requests.RequestException as exc:
        raise PortalUnreachableError(url, f"Network error: {exc.__class__.__name__}") from exc

    block_reason = detect_captcha(resp.status_code, resp.text, resp.url)
    if block_reason:
        raise CaptchaBlockedError(url, block_reason, status_code=resp.status_code)

    if resp.status_code >= 500:
        raise PortalUnreachableError(url, f"Portal server error (HTTP {resp.status_code})")
    if resp.status_code == 404:
        raise PortalUnreachableError(url, "Portal page not found (HTTP 404)")

    return resp


def clean_soup(html_text, remove_del=False):
    """Parse HTML after removing scripts, styles, HTML comments, and optionally <del> tags."""
    soup = BeautifulSoup(html_text, "html.parser")
    for comment in soup.find_all(string=lambda text: isinstance(text, Comment)):
        comment.extract()
    for tag_name in ("script", "style", "noscript"):
        for tag in soup.find_all(tag_name):
            tag.decompose()
    if remove_del:
        for tag in soup.find_all(["del", "s", "strike"]):
            tag.decompose()
    # Unwrap <sup>/<sub> so "2<sup>nd</sup>" stays "2nd" instead of "2 nd"
    for sup in soup.find_all(["sup", "sub"]):
        sup.unwrap()
    return soup


def fmt_date(d):
    return f"{MONTH_NAMES[d.month]} {d.day}, {d.year}"


def normalize_date_text(text):
    cleaned = re.sub(r"(\d+)\s*(?:st|nd|rd|th)\b", r"\1", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bsept\b", "Sep", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


def extract_dates(text):
    """Extract ordered datetime.date objects from natural text (D Month YYYY or Month D, YYYY)."""
    norm = normalize_date_text(text)
    dates = []

    month_pat = r"(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"

    # Handle multi-day same-month clusters like "13 & 14 Mar 2027" or "22 - 27 Jan 2027"
    cluster_re = re.compile(rf"\b(\d{{1,2}})\s*(?:&|-|to)\s*(\d{{1,2}})\s+{month_pat}\s*,?\s*(\d{{4}})\b", re.IGNORECASE)
    for m in cluster_re.finditer(norm):
        d1, d2, mon_str, yr = int(m.group(1)), int(m.group(2)), m.group(3).lower(), int(m.group(4))
        mon = MONTH_MAP.get(mon_str)
        if mon:
            for day_val in (d1, d2):
                try:
                    dates.append(date(yr, mon, day_val))
                except ValueError:
                    pass
    if dates:
        return dates

    # Pattern 1: "21 Dec 2026"
    p1 = re.compile(rf"\b(\d{{1,2}})\s+{month_pat}\s*,?\s*(\d{{4}})\b", re.IGNORECASE)
    for m in p1.finditer(norm):
        try:
            dates.append(date(int(m.group(3)), MONTH_MAP[m.group(2).lower()], int(m.group(1))))
        except ValueError:
            pass

    # Pattern 2: "December 9, 2026"
    p2 = re.compile(rf"\b{month_pat}\s+(\d{{1,2}})\s*,?\s*(\d{{4}})\b", re.IGNORECASE)
    for m in p2.finditer(norm):
        try:
            d = date(int(m.group(3)), MONTH_MAP[m.group(1).lower()], int(m.group(2)))
            if d not in dates:
                dates.append(d)
        except ValueError:
            pass

    return dates


def parse_iso_date(val):
    if not val or not isinstance(val, str):
        return None
    try:
        return datetime.strptime(val.split("T")[0], "%Y-%m-%d").date()
    except ValueError:
        return None


def check_barc(session, exam, today):
    """Scrape official BARC OCES/DGFS portal for live registration and exam dates."""
    url = "https://www.barcocesexam.in/engineering/index.html"
    resp = fetch_url(session, url)
    text = clean_soup(resp.text).get_text(" ", strip=True)

    start_m = re.search(r"Commencement of Online Application[^.]{0,80}?(\d{1,2}\s+[A-Za-z]+\s+\d{4})", text, re.I)
    end_m = re.search(r"Last Date for Registration[^.]{0,80}?(\d{1,2}\s+[A-Za-z]+\s+\d{4})", text, re.I)
    exam_m = re.search(r"Online Examination\s*\(CBT\)\s*([^.]{0,60}?\d{4})", text, re.I)

    start_dates = extract_dates(start_m.group(1)) if start_m else []
    end_dates = extract_dates(end_m.group(1)) if end_m else []
    exam_dates = extract_dates(exam_m.group(1)) if exam_m else []

    if not start_dates or not end_dates:
        return None

    reg_start = start_dates[0]
    reg_end = end_dates[0]
    exam_start = exam_dates[0] if exam_dates else None
    exam_end = exam_dates[-1] if exam_dates else None

    if reg_start <= today <= reg_end:
        return {
            "status_code": "LIVE_REGISTRATION_OPEN",
            "display_text": f"Registration Open! Apply by {fmt_date(reg_end)}",
            "calDate": reg_end.isoformat(),
            "archive_after": reg_end.isoformat(),
            "hasExactDate": True,
        }
    if today < reg_start:
        return {
            "status_code": "UPCOMING",
            "display_text": f"Registration starts {fmt_date(reg_start)}",
            "calDate": reg_start.isoformat(),
            "hasExactDate": True,
        }
    if exam_start and exam_end and today <= exam_end:
        if exam_start == exam_end:
            exam_str = fmt_date(exam_start)
        elif exam_start.month == exam_end.month and exam_start.year == exam_end.year:
            exam_str = f"{MONTH_SHORT[exam_start.month]} {exam_start.day}, {exam_end.day}, {exam_end.year}"
        else:
            exam_str = f"{fmt_date(exam_start)} - {fmt_date(exam_end)}"
        return {
            "status_code": "UPCOMING",
            "display_text": f"Registration ended! Exam Date: {exam_str} (Admit Card to be announced)",
            "calDate": exam_start.isoformat(),
            "archive_after": exam_end.isoformat(),
            "hasExactDate": True,
        }
    next_year = reg_start.year + 1
    return {
        "status_code": "UPCOMING",
        "display_text": f"Registration ended! Opens next year (Expected: {MONTH_NAMES[reg_start.month]} {next_year})",
        "calDate": f"{next_year}-{reg_start.month:02d}-{reg_start.day:02d}",
        "hasExactDate": False,
    }


def check_gate(session, exam, today):
    """Scrape official GATE 2027 IIT Madras important_dates page."""
    url = "https://gate2027.iitm.ac.in/important_dates"
    resp = fetch_url(session, url)
    soup = clean_soup(resp.text, remove_del=True)

    admit_dates = []
    exam_dates = []
    reg_close_dates = []
    in_exam_section = False

    for row in soup.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in row.find_all(["td", "th"])]
        if not cells:
            continue
        label = cells[0].lower()

        # rowspan=3 table rows for GATE Examinations only have Date + Day in continuation rows
        if len(cells) >= 2 and ("examinations" in label and "gate" in label):
            in_exam_section = True
            exam_dates.extend(extract_dates(cells[1]))
            continue
        if in_exam_section and len(cells) == 2 and re.search(r"\b202\d\b", cells[0]):
            exam_dates.extend(extract_dates(cells[0]))
            continue
        in_exam_section = False

        if len(cells) < 2:
            continue
        val_text = cells[1]

        if "extended online registration" in label or "regular online registration" in label:
            reg_close_dates.extend(extract_dates(val_text))
        elif "admit card download" in label:
            if "tba" not in val_text.lower():
                admit_dates.extend(extract_dates(val_text))

    if not exam_dates:
        return None

    first_exam = min(exam_dates)
    last_exam = max(exam_dates)

    # Check if registration is still open (only if last close date is still >= today)
    if reg_close_dates and today <= max(reg_close_dates):
        close_d = max(reg_close_dates)
        return {
            "status_code": "LIVE_REGISTRATION_OPEN",
            "display_text": f"Registration Open! Apply by {fmt_date(close_d)}",
            "calDate": close_d.isoformat(),
            "archive_after": close_d.isoformat(),
            "hasExactDate": True,
        }

    # Check confirmed Admit Card release date (never treat TBA as live)
    if admit_dates and admit_dates[0] <= today <= last_exam:
        return {
            "status_code": "LIVE_ADMIT_CARD",
            "display_text": f"Admit Card Released! Exam Date: {fmt_date(first_exam)}",
            "calDate": last_exam.isoformat(),
            "archive_after": last_exam.isoformat(),
            "hasExactDate": True,
        }

    if today <= last_exam:
        # Format multi-day same-month list cleanly e.g. "Feb 6, 7, 13, 14, 20, 21, 2027"
        unique_sorted = sorted(set(exam_dates))
        if len({(d.year, d.month) for d in unique_sorted}) == 1:
            days_part = ", ".join(str(d.day) for d in unique_sorted)
            exam_str = f"{MONTH_SHORT[unique_sorted[0].month]} {days_part}, {unique_sorted[0].year}"
        else:
            exam_str = fmt_date(first_exam)
        return {
            "status_code": "UPCOMING",
            "display_text": f"Registration ended! Exam Dates: {exam_str}",
            "calDate": first_exam.isoformat(),
            "archive_after": last_exam.isoformat(),
            "hasExactDate": True,
        }

    next_year = last_exam.year
    return {
        "status_code": "UPCOMING",
        "display_text": f"Registration ended! Opens next year (Expected: August {next_year})",
        "calDate": f"{next_year}-08-27",
        "hasExactDate": False,
    }


def check_iit_jam(session, exam, today):
    """Scrape official IIT JAM 2027 portal (IIT Kharagpur)."""
    url = "https://jam.iitkgp.ac.in/"
    resp = fetch_url(session, url)
    text = clean_soup(resp.text).get_text(" ", strip=True)

    m_start = re.search(r"(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+REGISTRATION STARTS", text, re.I)
    m_end = re.search(r"(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+LAST DATE TO APPLY", text, re.I)
    m_admit = re.search(r"(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+ADMIT CARD", text, re.I)
    m_exam = re.search(r"(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+EXAMINATION DATE", text, re.I)

    start_d = (extract_dates(m_start.group(1)) or [None])[0] if m_start else None
    end_d = (extract_dates(m_end.group(1)) or [None])[0] if m_end else None
    admit_d = (extract_dates(m_admit.group(1)) or [None])[0] if m_admit else None
    exam_d = (extract_dates(m_exam.group(1)) or [None])[0] if m_exam else None

    if not exam_d:
        return None

    if start_d and end_d and start_d <= today <= end_d:
        return {
            "status_code": "LIVE_REGISTRATION_OPEN",
            "display_text": f"Registration Open! Apply by {fmt_date(end_d)}",
            "calDate": end_d.isoformat(),
            "archive_after": end_d.isoformat(),
            "hasExactDate": True,
        }
    if admit_d and admit_d <= today <= exam_d:
        return {
            "status_code": "LIVE_ADMIT_CARD",
            "display_text": f"Admit Card Released! Exam Date: {fmt_date(exam_d)}",
            "calDate": exam_d.isoformat(),
            "archive_after": exam_d.isoformat(),
            "hasExactDate": True,
        }
    if today <= exam_d:
        return {
            "status_code": "UPCOMING",
            "display_text": f"Registration ended! Exam Date: {fmt_date(exam_d)} (Admit Card to be announced)",
            "calDate": exam_d.isoformat(),
            "archive_after": exam_d.isoformat(),
            "hasExactDate": True,
        }
    next_year = exam_d.year
    return {
        "status_code": "UPCOMING",
        "display_text": f"Registration ended! Opens next year (Expected: September {next_year})",
        "calDate": f"{next_year}-09-11",
        "hasExactDate": False,
    }


def check_atma(session, exam, today):
    """Scrape official ATMA portal (atmaaims.com) Important Dates cards."""
    url = "https://www.atmaaims.com/"
    resp = fetch_url(session, url)
    soup = clean_soup(resp.text)

    cards = {}
    for card in soup.select(".edu-event.event-style-1"):
        title_el = card.find(["h5", "h4"], class_="title")
        p_el = card.find("p")
        if title_el and p_el:
            cards[title_el.get_text(" ", strip=True).lower()] = p_el.get_text(" ", strip=True)

    exam_dates = []
    reg_dates = []
    for key, val in cards.items():
        if "test" in key:
            exam_dates.extend(extract_dates(val))
        elif "last date of registration" in key or "last date for registration" in key:
            reg_dates.extend(extract_dates(val))

    if not exam_dates and not reg_dates:
        return None

    future_reg = [d for d in reg_dates if d >= today]
    future_exam = [d for d in exam_dates if d >= today]
    page_lower = soup.get_text(" ", strip=True).lower()

    if future_reg and ("registration for the atma examination has commenced" in page_lower or (future_reg[0] - today).days <= 75):
        close_d = min(future_reg)
        exam_note = f" (Exam: {fmt_date(min(future_exam))})" if future_exam else ""
        return {
            "status_code": "LIVE_REGISTRATION_OPEN",
            "display_text": f"Registration Open! Apply by {fmt_date(close_d)}{exam_note}",
            "calDate": close_d.isoformat(),
            "archive_after": close_d.isoformat(),
            "hasExactDate": True,
        }

    if future_exam:
        ex_d = min(future_exam)
        return {
            "status_code": "UPCOMING",
            "display_text": f"Expected Exam Date: {fmt_date(ex_d)} (Check official website)",
            "calDate": ex_d.isoformat(),
            "hasExactDate": True,
        }
    return None


def _extract_nic_notices(session, url, today):
    """Extract (pub_date, title, href) notices from NIC S3WaaS portals (#whats-new or .newsticker)."""
    resp = fetch_url(session, url)
    soup = clean_soup(resp.text)

    anchors = []
    whats_new = soup.find(id="whats-new")
    if whats_new:
        anchors.extend(whats_new.find_all("a", href=True))
    ticker = soup.select_one(".newsticker ul.slides")
    if ticker:
        anchors.extend(ticker.find_all("a", href=True))

    notices = []
    for a in anchors[:8]:
        title = a.get_text(" ", strip=True)
        href = urljoin(url, a["href"])
        pub_date = None
        m = re.search(r"/uploads/\d{4}/\d{2}/(\d{4})(\d{2})(\d{2})\d*\.", href)
        if m:
            try:
                pub_date = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            except ValueError:
                pub_date = None
        elif len(notices) < 2 and href.startswith(url.rstrip("/")):
            # Subpage links (e.g. ctet.nic.in) list "Publish Date: Month D, YYYY"
            try:
                sub_resp = fetch_url(session, href, timeout=10)
                sub_text = clean_soup(sub_resp.text).get_text(" ", strip=True)
                pd_match = re.search(r"Publish Date:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})", sub_text, re.I)
                if pd_match:
                    parsed = extract_dates(pd_match.group(1))
                    if parsed:
                        pub_date = parsed[0]
            except (CaptchaBlockedError, PortalUnreachableError):
                pass
        if title:
            notices.append((pub_date, title, href))
    return notices


def check_nic_portal(session, exam, today):
    """
    Parse NIC S3WaaS portals (CSIR NET, UGC NET, CTET) conservatively:
    - Ignores notices older than 30 days.
    - If newest notice is Answer Key / Result / Score Card -> marks cycle concluded (UPCOMING).
    - Only marks Admit Card / Registration live for fresh recent notices without Answer Key after them.
    """
    portal_urls = {
        "csir": "https://csirnet.nta.nic.in/",
        "ugc": "https://ugcnet.nta.nic.in/",
        "ctet": "https://ctet.nic.in/",
    }
    url = portal_urls.get(exam["id"])
    if not url:
        return None

    notices = _extract_nic_notices(session, url, today)
    recent = [(d, t, h) for (d, t, h) in notices if d is not None and 0 <= (today - d).days <= 30]
    if not recent:
        return None

    recent.sort(key=lambda x: x[0], reverse=True)
    newest_date, newest_title, _ = recent[0]
    newest_lower = newest_title.lower()

    # Check if cycle has concluded (Answer key / Result / Scorecard released most recently)
    if any(k in newest_lower for k in ("answer key", "recorded response", "result", "score card", "scorecard")):
        next_text = exam.get("next_cycle_text") or "Registration ended! Opens next cycle (Check official website)"
        next_date = exam.get("next_cycle_date")
        if not next_date or (parse_iso_date(next_date) and parse_iso_date(next_date) <= today):
            # Advance estimate 3 months ahead if next_cycle_date is stale
            future_est = today + timedelta(days=75)
            next_date = future_est.isoformat()
        return {
            "status_code": "UPCOMING",
            "display_text": next_text,
            "calDate": next_date,
            "hasExactDate": False,
        }

    # Recent Admit Card notice (only within 21 days and not already past-month cycle like Dec-2026 on Dec 31)
    if "admit card" in newest_lower and (today - newest_date).days <= 21:
        if _notice_cycle_not_past(newest_title, today):
            return {
                "status_code": "LIVE_ADMIT_CARD",
                "display_text": "Admit Card Released! Check Official Website",
                "calDate": (today + timedelta(days=14)).isoformat(),
                "archive_after": (today + timedelta(days=14)).isoformat(),
                "hasExactDate": False,
            }

    if ("city intimation" in newest_lower or "advance intimation" in newest_lower) and (today - newest_date).days <= 21:
        if _notice_cycle_not_past(newest_title, today):
            return {
                "status_code": "LIVE_CITY_INTIMATION",
                "display_text": "City Intimation Live! Check Official Website",
                "calDate": (today + timedelta(days=14)).isoformat(),
                "archive_after": (today + timedelta(days=14)).isoformat(),
                "hasExactDate": False,
            }

    if any(k in newest_lower for k in ("inviting online application", "submission of online application", "extension of last date")) and (today - newest_date).days <= 21:
        title_dates = [d for d in extract_dates(newest_title) if d >= today]
        if title_dates:
            end_d = max(title_dates)
            return {
                "status_code": "LIVE_REGISTRATION_OPEN",
                "display_text": f"Registration Open! Apply by {fmt_date(end_d)}",
                "calDate": end_d.isoformat(),
                "archive_after": end_d.isoformat(),
                "hasExactDate": True,
            }
        # Only set undated LIVE_REGISTRATION_OPEN if notice is brand new (<= 10 days old)
        if (today - newest_date).days <= 10:
            return {
                "status_code": "LIVE_REGISTRATION_OPEN",
                "display_text": "Registration Open! Check official website for deadline.",
                "calDate": (today + timedelta(days=14)).isoformat(),
                "archive_after": (today + timedelta(days=14)).isoformat(),
                "hasExactDate": False,
            }

    return None


def _notice_cycle_not_past(title, today):
    """Ensure a notice like 'CTET Dec-2026' isn't treated as active in late Dec 2026 / Jan 2027."""
    m = re.search(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s\-]+(20\d{2})\b", title, re.I)
    if not m:
        return True
    mon = MONTH_MAP[m.group(1).lower()]
    yr = int(m.group(2))
    # If exam cycle month is strictly earlier than today's month/year, it already ended
    if (yr, mon) < (today.year, today.month):
        return False
    # If we are at the very end of the cycle month (day >= 25), assume exam already ran
    if (yr, mon) == (today.year, today.month) and today.day >= 25:
        return False
    return True


def check_ssc_api(session, exam, today):
    """Query SSC's official liveExams JSON API for CGL and CHSL."""
    url = "https://ssc.gov.in/api/admin/5.1/liveExams"
    resp = fetch_url(session, url)
    try:
        payload = resp.json()
    except ValueError:
        return None

    items = payload.get("data") or []
    target_id = exam["id"]

    matched = None
    for item in items:
        code = (item.get("examCode") or item.get("displayExamCode") or "").upper()
        name = (item.get("examName") or "").upper()
        if target_id == "ssc" and ("CGL" in code or "COMBINED GRADUATE LEVEL" in name):
            matched = item
            break
        if target_id == "ssc_chsl" and ("CHSL" in code or "COMBINED HIGHER SECONDARY" in name):
            matched = item
            break

    if not matched:
        return None

    app_start = parse_iso_date(matched.get("applicationStartDate"))
    app_end = parse_iso_date(matched.get("applicationEndDate"))
    admit_start = parse_iso_date(matched.get("admitCardStartDate"))
    admit_end = parse_iso_date(matched.get("admitCardEndDate"))
    exam_d = parse_iso_date(matched.get("examDate"))

    if app_start and app_end and app_start <= today <= app_end:
        return {
            "status_code": "LIVE_REGISTRATION_OPEN",
            "display_text": f"Registration Open! Apply by {fmt_date(app_end)}",
            "calDate": app_end.isoformat(),
            "archive_after": app_end.isoformat(),
            "hasExactDate": True,
        }

    if admit_start and (not admit_end or today <= admit_end) and today >= admit_start:
        end_ref = admit_end or exam_d or (today + timedelta(days=14))
        exam_note = f" Exam Date: {fmt_date(exam_d)}" if exam_d else " Check Official Website"
        return {
            "status_code": "LIVE_ADMIT_CARD",
            "display_text": f"Admit Card Released!{exam_note}",
            "calDate": end_ref.isoformat(),
            "archive_after": end_ref.isoformat(),
            "hasExactDate": bool(exam_d or admit_end),
        }

    return None


def check_upsc_rss(session, exam, today):
    """Fetch official UPSC RSS feed and detect CAPTCHAs or direct CSE/ESE announcements."""
    url = "https://upsc.gov.in/rss-feed"
    resp = fetch_url(session, url)
    # RSS currently returns recruitment advertisements; inspect safely without forcing status changes
    try:
        ET.fromstring(resp.content)
    except ET.ParseError:
        pass
    return None


def check_generic_portal(session, exam, today):
    """
    Reachability & CAPTCHA check for official portals without a custom parser.
    Triggers CaptchaBlockedError when anti-bot verification / CAPTCHA is encountered.
    """
    url = exam.get("syllabus_link", "").strip()
    if not url:
        return None
    fetch_url(session, url, timeout=14)
    return None


ADAPTERS = {
    "barc": check_barc,
    "iit_jam_bt": check_iit_jam,
    "atma": check_atma,
    "csir": check_nic_portal,
    "ugc": check_nic_portal,
    "ctet": check_nic_portal,
    "ssc": check_ssc_api,
    "ssc_chsl": check_ssc_api,
    "upsc_cse": check_upsc_rss,
    "ies": check_upsc_rss,
}


def check_exam_portal(session, exam, today=None):
    """Run the appropriate official-portal checker for an exam entry."""
    today = today or date.today()
    exam_id = exam["id"]
    if exam_id.startswith("gate_"):
        return check_gate(session, exam, today)
    checker = ADAPTERS.get(exam_id, check_generic_portal)
    return checker(session, exam, today)
