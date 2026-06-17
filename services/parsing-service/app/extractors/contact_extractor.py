"""Contact Extractor — name, email, phone, location, LinkedIn from resume text.

Uses spaCy NER for name detection, regex for email/phone/linkedin/location.
"""

import re
import logging

logger = logging.getLogger("contact-extractor")

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(
    r"(?:\+?\d{1,3}[\s\-.]?)?"  # optional country code
    r"(?:\(?\d{2,4}\)?[\s\-.]?)"  # area code
    r"\d{3,4}[\s\-.]?"
    r"\d{3,4}"
)
LINKEDIN_RE = re.compile(
    r"(?:https?://)?(?:www\.)?linkedin\.com/in/[a-zA-Z0-9_\-]+/?", re.IGNORECASE
)
GITHUB_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/[a-zA-Z0-9_\-]+/?", re.IGNORECASE
)

# Location patterns: "City, State", "City, Country", etc.
LOCATION_RE = re.compile(
    r"(?:^|\||\•|·)\s*"
    r"([A-Z][a-zA-Z\s]+,\s*[A-Z][a-zA-Z\s]+)"
    r"\s*(?:$|\||\•|·)",
    re.MULTILINE,
)


def extract_contacts(text: str, header_text: str = "", nlp=None) -> dict:
    """Extract contact information from resume text.

    Args:
        text: Full resume text.
        header_text: Text from the header/top section (before first section).
        nlp: A loaded spaCy model instance (optional, for name extraction).

    Returns:
        Dict with keys: name, email, phone, location, linkedin, github.
    """
    result = {
        "name": None,
        "email": None,
        "phone": None,
        "location": None,
        "linkedin": None,
        "github": None,
    }

    # Use header if available, otherwise first ~500 chars
    search_text = header_text if header_text else text[:500]

    # Email
    emails = EMAIL_RE.findall(text)
    if emails:
        result["email"] = emails[0].lower()

    # Phone
    phones = PHONE_RE.findall(search_text)
    if phones:
        # Pick the longest match (most likely to be a full phone number)
        phone = max(phones, key=len).strip()
        if len(re.sub(r"\D", "", phone)) >= 7:
            result["phone"] = phone

    # LinkedIn
    linkedin = LINKEDIN_RE.search(text)
    if linkedin:
        result["linkedin"] = linkedin.group(0).rstrip("/")

    # GitHub
    github = GITHUB_RE.search(text)
    if github:
        result["github"] = github.group(0).rstrip("/")

    # Name — use spaCy NER if available
    result["name"] = _extract_name(search_text, nlp)

    # Location
    result["location"] = _extract_location(search_text)

    return result


def _extract_name(header: str, nlp=None) -> str | None:
    """Extract candidate name from resume header."""
    lines = [l.strip() for l in header.split("\n") if l.strip()]
    if not lines:
        return None

    # Strategy 1: spaCy NER
    if nlp is not None:
        # Process the first few lines where name is most likely
        sample = " ".join(lines[:5])
        doc = nlp(sample)
        persons = [ent.text for ent in doc.ents if ent.label_ == "PERSON"]
        if persons:
            # Pick the first PERSON entity
            name = persons[0].strip()
            if 2 <= len(name) <= 60 and not EMAIL_RE.search(name):
                return name

    # Strategy 2: First non-empty line that looks like a name
    for line in lines[:3]:
        # Skip lines with email, phone, urls
        if EMAIL_RE.search(line) or LINKEDIN_RE.search(line):
            continue
        if re.search(r"\d{5,}", line):  # skip phone-like lines
            continue
        # Name should be 2-4 words, mostly alpha
        words = line.split()
        if 1 <= len(words) <= 5:
            alpha_ratio = sum(1 for w in words if w[0].isalpha()) / len(words)
            if alpha_ratio >= 0.8 and len(line) < 60:
                return line

    return None


def _extract_location(text: str) -> str | None:
    """Extract location from resume header area."""
    # Try structured pattern first
    match = LOCATION_RE.search(text)
    if match:
        return match.group(1).strip()

    # Try common location patterns in the header
    lines = text.split("\n")[:10]
    for line in lines:
        # "City, State ZIP" or "City, Country"
        loc_match = re.search(
            r"([A-Z][a-zA-Z\s]+,\s*[A-Z]{2}(?:\s+\d{5})?)",
            line,
        )
        if loc_match:
            return loc_match.group(1).strip()

        # "City, Country" pattern
        loc_match = re.search(
            r"([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?,\s*[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)",
            line,
        )
        if loc_match:
            candidate = loc_match.group(1).strip()
            # Avoid matching normal text — location usually short
            if len(candidate) < 40 and "," in candidate:
                return candidate

    return None
