"""Project Extractor — identifies personal/professional projects from resumes.

Extracts project names, descriptions, technologies used, and links.
"""

import re
import logging

logger = logging.getLogger("project-extractor")

# URL pattern
URL_RE = re.compile(
    r"https?://[a-zA-Z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+",
    re.IGNORECASE,
)

# Technology indicators (for project tech stack)
TECH_KEYWORDS = re.compile(
    r"\b(?:built\s+with|tech(?:nolog(?:y|ies))?(?:\s+stack)?|stack|tools?\s+used|"
    r"using|technologies|frameworks?|languages?|powered\s+by)\s*[:\-]?\s*",
    re.IGNORECASE,
)


def extract_projects(text: str, projects_section: str = "") -> list[dict]:
    """Extract projects from resume text.

    Args:
        text: Full resume text.
        projects_section: Text from the projects section (if classified).

    Returns:
        List of dicts with: name, description, technologies, url
    """
    source = projects_section if projects_section else ""
    if not source:
        return []

    return _parse_project_entries(source)


def _parse_project_entries(text: str) -> list[dict]:
    """Parse individual project entries from text."""
    entries: list[dict] = []
    lines = text.split("\n")

    current_project: dict | None = None
    description_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped:
            if current_project and description_lines:
                current_project["description"] = "\n".join(description_lines).strip()
                entries.append(current_project)
                current_project = None
                description_lines = []
            continue

        # Detect project name — usually a short bold/title-like line
        is_project_header = _is_project_header(stripped)

        if is_project_header and not stripped.startswith(("•", "-", "–", "►", "▪", "●", "*")):
            # Save previous
            if current_project:
                current_project["description"] = "\n".join(description_lines).strip()
                entries.append(current_project)
                description_lines = []

            current_project = {
                "name": stripped.strip("•-–►▪●*→| :"),
                "description": "",
                "technologies": [],
                "url": None,
            }

            # Check for URL on the same line
            url_match = URL_RE.search(stripped)
            if url_match:
                current_project["url"] = url_match.group(0)
                current_project["name"] = stripped[:url_match.start()].strip().strip("•-–►▪●*→| :")

        elif current_project is not None:
            # Check for technologies line
            tech_match = TECH_KEYWORDS.search(stripped)
            if tech_match:
                tech_text = stripped[tech_match.end():]
                current_project["technologies"] = _parse_tech_list(tech_text)
            else:
                # Check for URLs in description
                url_match = URL_RE.search(stripped)
                if url_match and not current_project["url"]:
                    current_project["url"] = url_match.group(0)

                # Add to description
                clean = stripped.lstrip("•-–►▪●*→ ").strip()
                if clean:
                    description_lines.append(clean)

    # Save last project
    if current_project:
        current_project["description"] = "\n".join(description_lines).strip()
        entries.append(current_project)

    # Post-process: extract tech from descriptions if not already found
    for project in entries:
        if not project["technologies"] and project["description"]:
            project["technologies"] = _infer_technologies(project["description"])

    return entries


def _is_project_header(line: str) -> bool:
    """Heuristic: check if a line looks like a project header/title."""
    # Short (< 80 chars), not a bullet point, doesn't look like a description
    if len(line) > 100:
        return False
    if line.startswith(("•", "-", "–", "►", "▪", "●", "*")) and len(line) > 50:
        return False

    # Has no period in the middle (descriptions tend to have periods)
    if ". " in line and len(line) > 40:
        return False

    # Shorter lines with title-case or few words are more likely headers
    words = line.split()
    if len(words) <= 8:
        return True

    return False


def _parse_tech_list(text: str) -> list[str]:
    """Parse a comma/pipe separated tech list."""
    # Common separators: comma, pipe, bullet, semicolon
    techs = re.split(r"[,|;•·]", text)
    return [t.strip() for t in techs if t.strip() and len(t.strip()) < 50]


def _infer_technologies(description: str) -> list[str]:
    """Infer technologies from project description using known keywords."""
    known = [
        "React", "Angular", "Vue", "Node.js", "Python", "Django", "Flask",
        "FastAPI", "Express", "TypeScript", "JavaScript", "Java", "Spring",
        "Docker", "Kubernetes", "AWS", "Azure", "GCP", "MongoDB", "PostgreSQL",
        "MySQL", "Redis", "GraphQL", "REST", "Firebase", "TensorFlow",
        "PyTorch", "Next.js", "Tailwind", "Socket.io", "WebSocket",
    ]
    found = []
    desc_lower = description.lower()
    for tech in known:
        if tech.lower() in desc_lower:
            found.append(tech)
    return found
