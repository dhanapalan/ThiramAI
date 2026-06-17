"""Education Extractor — parses education entries from resume text.

Identifies institutions, degrees, fields of study, dates,
and classifies degree levels.
"""

import re
import logging

logger = logging.getLogger("education-extractor")

# Common degree patterns
DEGREE_PATTERNS = [
    (r"\bph\.?d\.?\b", "PhD"),
    (r"\bdoctorate\b", "PhD"),
    (r"\bm\.?b\.?a\.?\b", "MBA"),
    (r"\bm\.?s\.?\b(?:\s+in\b)?", "Master of Science"),
    (r"\bm\.?a\.?\b(?:\s+in\b)?", "Master of Arts"),
    (r"\bmaster(?:'s|s)?\b", "Master's"),
    (r"\bm\.?tech\.?\b", "Master of Technology"),
    (r"\bm\.?e\.?\b(?:\s+in\b)?", "Master of Engineering"),
    (r"\bm\.?sc\.?\b", "Master of Science"),
    (r"\bb\.?s\.?\b(?:\s+in\b)?", "Bachelor of Science"),
    (r"\bb\.?a\.?\b(?:\s+in\b)?", "Bachelor of Arts"),
    (r"\bb\.?tech\.?\b", "Bachelor of Technology"),
    (r"\bb\.?e\.?\b(?:\s+in\b)?", "Bachelor of Engineering"),
    (r"\bb\.?sc\.?\b", "Bachelor of Science"),
    (r"\bb\.?com\.?\b", "Bachelor of Commerce"),
    (r"\bbachelor(?:'s|s)?\b", "Bachelor's"),
    (r"\bassociate(?:'s|s)?\b", "Associate's"),
    (r"\bdiploma\b", "Diploma"),
    (r"\bcertificate\b", "Certificate"),
    (r"\bhigh\s+school\b", "High School"),
    (r"\bgraduate\b", "Graduate"),
    (r"\bundergraduate\b", "Undergraduate"),
    (r"\bpostgraduate\b", "Postgraduate"),
]

DEGREE_COMPILED = [(re.compile(p, re.IGNORECASE), label) for p, label in DEGREE_PATTERNS]

# Degree levels for ordering
DEGREE_LEVELS = {
    "PhD": 6, "Doctorate": 6,
    "MBA": 5, "Master's": 5, "Master of Science": 5, "Master of Arts": 5,
    "Master of Technology": 5, "Master of Engineering": 5, "Postgraduate": 5,
    "Bachelor's": 4, "Bachelor of Science": 4, "Bachelor of Arts": 4,
    "Bachelor of Technology": 4, "Bachelor of Engineering": 4,
    "Bachelor of Commerce": 4, "Undergraduate": 4, "Graduate": 4,
    "Associate's": 3,
    "Diploma": 2, "Certificate": 2,
    "High School": 1,
}

# Common institution indicators
INSTITUTION_INDICATORS = re.compile(
    r"\b(?:university|college|institute|school|academy|polytechnic|"
    r"iit|mit|stanford|harvard|oxford|cambridge|nit|iiit)\b",
    re.IGNORECASE,
)

# Common fields of study
FIELD_PATTERNS = re.compile(
    r"\b(?:computer\s+science|information\s+technology|software\s+engineering|"
    r"electrical\s+engineering|mechanical\s+engineering|civil\s+engineering|"
    r"data\s+science|artificial\s+intelligence|mathematics|physics|chemistry|"
    r"biology|business\s+administration|economics|finance|marketing|"
    r"management|accounting|statistics|communications|psychology|"
    r"information\s+systems|cybersecurity|cloud\s+computing|"
    r"computer\s+engineering|electronics|biotechnology)\b",
    re.IGNORECASE,
)

# Date patterns (reuse month names)
MONTH_NAMES = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
    r"jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)

YEAR_PATTERN = re.compile(r"\b(19|20)\d{2}\b")

DATE_RANGE = re.compile(
    rf"(?:({MONTH_NAMES})\s*)?(\d{{4}})\s*[-–—to]+\s*"
    rf"(?:(?:({MONTH_NAMES})\s*)?(\d{{4}})|present|current|expected|ongoing)",
    re.IGNORECASE,
)

# GPA pattern
GPA_PATTERN = re.compile(
    r"(?:gpa|cgpa|grade|score)\s*[:\-]?\s*(\d+\.?\d*)\s*/?\s*(\d+\.?\d*)?",
    re.IGNORECASE,
)


def extract_education(text: str, education_section: str = "") -> list[dict]:
    """Extract education entries from resume text.

    Args:
        text: Full resume text.
        education_section: Text from the education section (if classified).

    Returns:
        List of dicts with: institution, degree, fieldOfStudy, startDate, endDate, gpa, level
    """
    source = education_section if education_section else text
    entries = _parse_education_entries(source)
    return entries


def _parse_education_entries(text: str) -> list[dict]:
    """Parse individual education entries."""
    entries: list[dict] = []
    lines = text.split("\n")

    current_entry: dict | None = None
    buffer_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped:
            # Empty line might separate entries
            if buffer_lines and current_entry:
                _finalize_entry(current_entry, buffer_lines)
                if current_entry.get("institution") or current_entry.get("degree"):
                    entries.append(current_entry)
                current_entry = None
                buffer_lines = []
            continue

        # Check if this line starts a new entry
        has_institution = INSTITUTION_INDICATORS.search(stripped)
        has_degree = _detect_degree(stripped)
        has_date = DATE_RANGE.search(stripped) or YEAR_PATTERN.search(stripped)

        if has_institution or (has_degree and not current_entry):
            # Save previous entry
            if current_entry:
                _finalize_entry(current_entry, buffer_lines)
                if current_entry.get("institution") or current_entry.get("degree"):
                    entries.append(current_entry)
                buffer_lines = []

            current_entry = {
                "institution": None,
                "degree": None,
                "fieldOfStudy": None,
                "startDate": None,
                "endDate": None,
                "gpa": None,
                "level": None,
            }
            buffer_lines = [stripped]
        elif current_entry is not None:
            buffer_lines.append(stripped)
        else:
            # No current entry — check if this line has education indicators
            if has_degree or has_date:
                current_entry = {
                    "institution": None,
                    "degree": None,
                    "fieldOfStudy": None,
                    "startDate": None,
                    "endDate": None,
                    "gpa": None,
                    "level": None,
                }
                buffer_lines = [stripped]

    # Save last entry
    if current_entry:
        _finalize_entry(current_entry, buffer_lines)
        if current_entry.get("institution") or current_entry.get("degree"):
            entries.append(current_entry)

    return entries


def _finalize_entry(entry: dict, lines: list[str]) -> None:
    """Extract structured fields from accumulated lines for an education entry."""
    full_text = " ".join(lines)

    # Institution
    for line in lines:
        if INSTITUTION_INDICATORS.search(line):
            # Clean up the institution name
            inst = line.strip().strip("•-–►▪●*→| ")
            # Remove degree/dates from institution line
            date_m = DATE_RANGE.search(inst)
            if date_m:
                inst = inst[:date_m.start()].strip()
            if len(inst) > 3:
                entry["institution"] = inst[:200]
            break

    # Degree
    degree = _detect_degree(full_text)
    if degree:
        entry["degree"] = degree
        entry["level"] = DEGREE_LEVELS.get(degree)

    # Field of study
    field = FIELD_PATTERNS.search(full_text)
    if field:
        entry["fieldOfStudy"] = field.group(0).strip()

    # Dates
    date_match = DATE_RANGE.search(full_text)
    if date_match:
        start_year = date_match.group(2)
        entry["startDate"] = f"{start_year}-01-01"

        end_year = date_match.group(4)
        if end_year:
            entry["endDate"] = f"{end_year}-12-31"
    else:
        # Try to find standalone years
        years = YEAR_PATTERN.findall(full_text)
        full_years = [int(f"{y[0] if isinstance(y, tuple) else y}") for y in re.findall(r"\b((?:19|20)\d{2})\b", full_text)]
        if len(full_years) >= 2:
            full_years.sort()
            entry["startDate"] = f"{full_years[0]}-01-01"
            entry["endDate"] = f"{full_years[-1]}-12-31"
        elif len(full_years) == 1:
            entry["endDate"] = f"{full_years[0]}-12-31"

    # GPA
    gpa_match = GPA_PATTERN.search(full_text)
    if gpa_match:
        gpa_val = gpa_match.group(1)
        gpa_max = gpa_match.group(2) if gpa_match.group(2) else None
        if gpa_max:
            entry["gpa"] = f"{gpa_val}/{gpa_max}"
        else:
            entry["gpa"] = gpa_val


def _detect_degree(text: str) -> str | None:
    """Detect degree type from text."""
    for pattern, label in DEGREE_COMPILED:
        if pattern.search(text):
            return label
    return None
