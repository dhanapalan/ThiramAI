"""Section Classifier — identifies resume sections from raw text.

Splits a resume into labelled sections (contact, summary, skills, experience,
education, certifications, projects) by matching common section headers.
"""

import re
import logging

logger = logging.getLogger("section-classifier")

# Patterns map section header keywords → canonical section name
_SECTION_PATTERNS: dict[str, list[str]] = {
    "summary": [
        r"summary", r"professional\s+summary", r"career\s+summary",
        r"objective", r"career\s+objective", r"profile", r"about\s+me",
        r"personal\s+statement", r"executive\s+summary", r"overview",
    ],
    "experience": [
        r"experience", r"work\s+experience", r"professional\s+experience",
        r"employment\s+history", r"work\s+history", r"career\s+history",
        r"positions?\s+held", r"employment", r"relevant\s+experience",
    ],
    "education": [
        r"education", r"academic", r"qualifications", r"academic\s+background",
        r"educational\s+background", r"degrees?", r"studies",
    ],
    "skills": [
        r"skills", r"technical\s+skills", r"core\s+competencies",
        r"competencies", r"areas?\s+of\s+expertise", r"proficiencies",
        r"tools?\s+(?:&|and)\s+technologies", r"technologies",
        r"programming\s+languages", r"tech\s+stack",
    ],
    "certifications": [
        r"certifications?", r"licenses?\s+(?:&|and)\s+certifications?",
        r"professional\s+certifications?", r"accreditations?",
        r"certificates?", r"credentials?",
    ],
    "projects": [
        r"projects?", r"personal\s+projects?", r"key\s+projects?",
        r"notable\s+projects?", r"portfolio", r"side\s+projects?",
    ],
    "awards": [
        r"awards?", r"honors?", r"achievements?", r"accomplishments?",
        r"recognition",
    ],
    "languages": [
        r"languages?", r"language\s+proficiency", r"language\s+skills",
    ],
    "interests": [
        r"interests?", r"hobbies?", r"extracurricular",
    ],
    "references": [
        r"references?",
    ],
    "publications": [
        r"publications?", r"papers?", r"research",
    ],
}

# Compile all patterns once
_COMPILED: dict[str, re.Pattern] = {}
for section, patterns in _SECTION_PATTERNS.items():
    combined = "|".join(patterns)
    _COMPILED[section] = re.compile(
        rf"^\s*(?:{combined})\s*[:\-–—]?\s*$", re.IGNORECASE
    )


def classify_sections(text: str) -> dict[str, str]:
    """Split resume text into sections.

    Returns a dict mapping section name → text content.
    The special key 'header' contains text before the first recognized section.
    """
    lines = text.split("\n")
    sections: dict[str, str] = {}
    current_section = "header"
    current_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        matched_section = _match_section(stripped)
        if matched_section:
            # Save previous section
            if current_lines:
                content = "\n".join(current_lines).strip()
                if content:
                    sections[current_section] = content
            current_section = matched_section
            current_lines = []
        else:
            current_lines.append(line)

    # Save last section
    if current_lines:
        content = "\n".join(current_lines).strip()
        if content:
            sections[current_section] = content

    return sections


def _match_section(line: str) -> str | None:
    """Check if a line is a section header. Returns section name or None."""
    if not line or len(line) > 80:
        return None

    # Must look like a heading: short, possibly all-caps or title-case
    for section, pattern in _COMPILED.items():
        if pattern.match(line):
            return section

    # Also match lines that are mostly uppercase and short (common in resumes)
    if len(line) <= 40 and line.isupper() and line.isalpha():
        clean = line.lower().strip()
        for section, patterns in _SECTION_PATTERNS.items():
            for p in patterns:
                if re.match(rf"^{p}$", clean, re.IGNORECASE):
                    return section

    return None
