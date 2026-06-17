"""Experience Extractor — parses work experience from resume text.

Identifies company names, job titles, date ranges, descriptions,
and calculates total years of experience.
"""

import re
import logging
from datetime import date

logger = logging.getLogger("experience-extractor")

# Date patterns
MONTH_NAMES = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
    r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)

DATE_PATTERN = re.compile(
    rf"({MONTH_NAMES})\s*'?(\d{{2,4}})",
    re.IGNORECASE,
)

# "Jan 2020 - Dec 2023" or "Jan 2020 – Present" or "2020-2023"
DATE_RANGE_PATTERN = re.compile(
    rf"({MONTH_NAMES})\s*'?(\d{{2,4}})\s*[-–—to]+\s*"
    rf"(?:({MONTH_NAMES})\s*'?(\d{{2,4}})|present|current|now|ongoing)",
    re.IGNORECASE,
)

# Simpler year-only range: "2020 - 2023" or "2020 – Present"
YEAR_RANGE_PATTERN = re.compile(
    r"(\d{4})\s*[-–—to]+\s*(?:(\d{4})|present|current|now|ongoing)",
    re.IGNORECASE,
)

# Common job title indicators
TITLE_INDICATORS = re.compile(
    r"\b(?:engineer|developer|architect|manager|director|lead|head|vp|"
    r"analyst|consultant|specialist|coordinator|administrator|designer|"
    r"scientist|researcher|intern|trainee|associate|officer|executive|"
    r"president|cto|ceo|cfo|coo|cio|founder|co-founder|partner|"
    r"devops|sre|qa|full[\s-]?stack|front[\s-]?end|back[\s-]?end|"
    r"software|senior|junior|principal|staff|tech\s+lead)\b",
    re.IGNORECASE,
)

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "september": 9, "oct": 10, "october": 10,
    "nov": 11, "november": 11, "dec": 12, "december": 12,
}


def extract_experience(text: str, experience_section: str = "") -> dict:
    """Extract work experience entries from resume text.

    Args:
        text: Full resume text.
        experience_section: Text from the experience section (if classified).

    Returns:
        Dict with:
          - entries: list of experience dicts
          - total_years: estimated total years of experience
    """
    source = experience_section if experience_section else text
    entries = _parse_experience_entries(source)
    total_years = _calculate_total_years(entries)
    career_gaps = _detect_career_gaps(entries)

    return {
        "entries": entries,
        "total_years": total_years,
        "career_gaps": career_gaps,
    }


def _parse_experience_entries(text: str) -> list[dict]:
    """Parse individual experience entries from the experience section."""
    entries: list[dict] = []
    lines = text.split("\n")

    current_entry: dict | None = None
    description_lines: list[str] = []

    for line_idx, line in enumerate(lines):
        stripped = line.strip()
        if not stripped:
            continue

        # Check if this line starts a new entry (has a date range)
        date_match = DATE_RANGE_PATTERN.search(stripped)
        year_match = YEAR_RANGE_PATTERN.search(stripped) if not date_match else None

        has_date = date_match or year_match
        has_title = TITLE_INDICATORS.search(stripped)

        # New entry heuristic: line has a date range or looks like a title+date
        if has_date:
            # Save previous entry
            if current_entry is not None:
                current_entry["description"] = "\n".join(description_lines).strip()
                entries.append(current_entry)
                description_lines = []

            current_entry = _build_entry(stripped, date_match, year_match, lines, line_idx)
        elif has_title and current_entry is None:
            # Title line without date — might be the start
            current_entry = {
                "title": stripped,
                "company": None,
                "startDate": None,
                "endDate": None,
                "isCurrent": False,
                "description": "",
            }
        elif current_entry is not None:
            # Accumulate description
            if stripped.startswith(("•", "-", "–", "►", "▪", "●", "*", "→")):
                description_lines.append(stripped.lstrip("•-–►▪●*→ ").strip())
            elif len(stripped) > 15:
                description_lines.append(stripped)

    # Save last entry
    if current_entry is not None:
        current_entry["description"] = "\n".join(description_lines).strip()
        entries.append(current_entry)

    return entries


def _build_entry(line: str, date_match, year_match, all_lines: list[str], line_idx: int) -> dict:
    """Build an experience entry from a line with date information."""
    entry = {
        "title": None,
        "company": None,
        "startDate": None,
        "endDate": None,
        "isCurrent": False,
        "description": "",
    }

    # Extract dates
    if date_match:
        start_month = MONTH_MAP.get(date_match.group(1).lower()[:3], 1)
        start_year = _normalize_year(date_match.group(2))
        entry["startDate"] = f"{start_year}-{start_month:02d}-01"

        if date_match.group(3) and date_match.group(4):
            end_month = MONTH_MAP.get(date_match.group(3).lower()[:3], 12)
            end_year = _normalize_year(date_match.group(4))
            entry["endDate"] = f"{end_year}-{end_month:02d}-01"
        else:
            entry["isCurrent"] = True
    elif year_match:
        entry["startDate"] = f"{year_match.group(1)}-01-01"
        if year_match.group(2):
            entry["endDate"] = f"{year_match.group(2)}-12-31"
        else:
            entry["isCurrent"] = True

    # Extract title and company
    # Remove the date part from the line
    clean_line = line
    for m in [date_match, year_match]:
        if m:
            clean_line = clean_line[:m.start()] + clean_line[m.end():]
    clean_line = clean_line.strip().strip("|-–—•· ")

    # Split by common separators: "Title at Company", "Title - Company", "Title | Company"
    parts = re.split(r"\s+(?:at|@)\s+|\s*[|]\s*|\s+[-–—]\s+", clean_line, maxsplit=1)

    if len(parts) == 2:
        # Determine which is title and which is company
        if TITLE_INDICATORS.search(parts[0]):
            entry["title"] = parts[0].strip()
            entry["company"] = parts[1].strip()
        elif TITLE_INDICATORS.search(parts[1]):
            entry["company"] = parts[0].strip()
            entry["title"] = parts[1].strip()
        else:
            entry["title"] = parts[0].strip()
            entry["company"] = parts[1].strip()
    elif len(parts) == 1 and clean_line:
        # Single part — check previous/next line for the other info
        if TITLE_INDICATORS.search(clean_line):
            entry["title"] = clean_line
            # Look at adjacent lines for company
            if line_idx > 0:
                prev = all_lines[line_idx - 1].strip()
                if prev and not DATE_RANGE_PATTERN.search(prev) and not TITLE_INDICATORS.search(prev):
                    entry["company"] = prev
            if not entry["company"] and line_idx + 1 < len(all_lines):
                nxt = all_lines[line_idx + 1].strip()
                if nxt and not nxt.startswith(("•", "-", "–")):
                    entry["company"] = nxt
        else:
            entry["company"] = clean_line

    return entry


def _normalize_year(year_str: str) -> int:
    """Convert 2-digit or 4-digit year string to 4-digit int."""
    year = int(year_str)
    if year < 100:
        year += 2000 if year <= 50 else 1900
    return year


def _calculate_total_years(entries: list[dict]) -> float:
    """Calculate total years of experience from parsed entries."""
    if not entries:
        return 0.0

    total_months = 0
    today = date.today()

    for entry in entries:
        start = _parse_date(entry.get("startDate"))
        end = _parse_date(entry.get("endDate"))

        if start is None:
            continue

        if end is None:
            if entry.get("isCurrent"):
                end = today
            else:
                continue

        if end < start:
            continue

        months = (end.year - start.year) * 12 + (end.month - start.month)
        total_months += max(0, months)

    return round(total_months / 12, 1)


def _detect_career_gaps(entries: list[dict]) -> list[dict]:
    """Identify gaps > 30 days between employment periods.

    Assumes entries are roughly in descending chronological order.
    """
    if not entries or len(entries) < 2:
        return []

    # Filter and sort entries by start date
    valid_entries = []
    for e in entries:
        start = _parse_date(e.get("startDate"))
        if start:
            # For end date, if current, use today
            end = _parse_date(e.get("endDate"))
            if not end and e.get("isCurrent"):
                end = date.today()
            if end:
                valid_entries.append({"start": start, "end": end})

    if not valid_entries:
        return []

    # Sort by start date ascending
    valid_entries.sort(key=lambda x: x["start"])

    gaps = []
    current_max_end = valid_entries[0]["end"]

    for i in range(1, len(valid_entries)):
        next_start = valid_entries[i]["start"]
        next_end = valid_entries[i]["end"]

        # If next start is > 30 days after current max end, it's a gap
        delta = (next_start - current_max_end).days
        if delta > 30:
            gaps.append({
                "from": current_max_end.isoformat(),
                "to": next_start.isoformat(),
                "days": delta,
                "months": round(delta / 30.44, 1)
            })

        # Update max end (careful with overlapping or nested jobs)
        if next_end > current_max_end:
            current_max_end = next_end

    return gaps


def _parse_date(date_str: str | None) -> date | None:
    """Parse a date string like '2020-06-01' into a date object."""
    if not date_str:
        return None
    try:
        parts = date_str.split("-")
        return date(int(parts[0]), int(parts[1]), int(parts[2]))
    except (ValueError, IndexError):
        return None
