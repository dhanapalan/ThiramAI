"""Certification Extractor — identifies professional certifications from resumes.

Matches known certification patterns (AWS, Azure, GCP, PMP, etc.)
and extracts issuer, dates, and credential IDs.
"""

import re
import logging
from datetime import date

logger = logging.getLogger("certification-extractor")

# Known certification patterns: (regex, canonical name, issuer)
KNOWN_CERTIFICATIONS: list[tuple[str, str, str]] = [
    # AWS
    (r"aws\s+(?:certified\s+)?solutions?\s+architect", "AWS Solutions Architect", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?developer", "AWS Developer", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?sysops", "AWS SysOps Administrator", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?devops", "AWS DevOps Engineer", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?machine\s+learning", "AWS Machine Learning", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?data\s+analytics", "AWS Data Analytics", "Amazon Web Services"),
    (r"aws\s+(?:certified\s+)?cloud\s+practitioner", "AWS Cloud Practitioner", "Amazon Web Services"),
    # Azure
    (r"azure\s+(?:fundamentals|az-900)", "Azure Fundamentals (AZ-900)", "Microsoft"),
    (r"azure\s+(?:administrator|az-104)", "Azure Administrator (AZ-104)", "Microsoft"),
    (r"azure\s+(?:developer|az-204)", "Azure Developer (AZ-204)", "Microsoft"),
    (r"azure\s+(?:solutions?\s+architect|az-305)", "Azure Solutions Architect (AZ-305)", "Microsoft"),
    (r"azure\s+(?:devops|az-400)", "Azure DevOps Engineer (AZ-400)", "Microsoft"),
    (r"azure\s+(?:data\s+engineer|dp-203)", "Azure Data Engineer (DP-203)", "Microsoft"),
    (r"azure\s+(?:ai\s+engineer|ai-102)", "Azure AI Engineer (AI-102)", "Microsoft"),
    # GCP
    (r"google\s+cloud\s+(?:certified\s+)?professional\s+cloud\s+architect", "GCP Professional Cloud Architect", "Google"),
    (r"google\s+cloud\s+(?:certified\s+)?associate\s+cloud\s+engineer", "GCP Associate Cloud Engineer", "Google"),
    (r"google\s+cloud\s+(?:certified\s+)?professional\s+data\s+engineer", "GCP Professional Data Engineer", "Google"),
    # Kubernetes
    (r"\bcka\b", "Certified Kubernetes Administrator (CKA)", "CNCF"),
    (r"\bckad\b", "Certified Kubernetes Application Developer (CKAD)", "CNCF"),
    (r"\bcks\b", "Certified Kubernetes Security Specialist (CKS)", "CNCF"),
    # Project Management
    (r"\bpmp\b", "Project Management Professional (PMP)", "PMI"),
    (r"\bcapm\b", "Certified Associate in Project Management (CAPM)", "PMI"),
    (r"\bprince2\b", "PRINCE2", "Axelos"),
    (r"\bcsm\b|certified\s+scrum\s+master", "Certified Scrum Master (CSM)", "Scrum Alliance"),
    (r"\bcspo\b|certified\s+scrum\s+product\s+owner", "Certified Scrum Product Owner (CSPO)", "Scrum Alliance"),
    (r"\bpsm\b|professional\s+scrum\s+master", "Professional Scrum Master (PSM)", "Scrum.org"),
    (r"safe\s+\d|safe\s+agilist", "SAFe Agilist", "Scaled Agile"),
    # Security
    (r"\bcissp\b", "CISSP", "ISC²"),
    (r"\bcism\b", "CISM", "ISACA"),
    (r"\bceh\b|certified\s+ethical\s+hacker", "Certified Ethical Hacker (CEH)", "EC-Council"),
    (r"\bcompTIA\s+security\+|security\s*\+", "CompTIA Security+", "CompTIA"),
    (r"\bcompTIA\s+network\+|network\s*\+", "CompTIA Network+", "CompTIA"),
    (r"\boscp\b", "OSCP", "Offensive Security"),
    # Data
    (r"certified\s+data\s+professional", "Certified Data Professional", "ICCP"),
    (r"google\s+data\s+analytics", "Google Data Analytics Certificate", "Google"),
    (r"tableau\s+(?:desktop\s+)?(?:certified|specialist)", "Tableau Certified", "Tableau"),
    # Programming
    (r"oracle\s+certified\s+(?:java|professional)", "Oracle Certified Professional", "Oracle"),
    (r"microsoft\s+certified\s+(?:developer|solutions)", "Microsoft Certified Developer", "Microsoft"),
    # Other
    (r"\bitil\b", "ITIL", "Axelos"),
    (r"six\s+sigma", "Six Sigma", "Various"),
    (r"togaf", "TOGAF", "The Open Group"),
    (r"\bccna\b", "CCNA", "Cisco"),
    (r"\bccnp\b", "CCNP", "Cisco"),
]

COMPILED_CERTS = [
    (re.compile(pattern, re.IGNORECASE), name, issuer)
    for pattern, name, issuer in KNOWN_CERTIFICATIONS
]

# Date patterns for certification dates
CERT_DATE_RE = re.compile(
    r"(?:issued|earned|obtained|valid|expires?|expiry|exp)\s*[:\-]?\s*"
    r"(?:(\w+)\s+)?(\d{4})",
    re.IGNORECASE,
)

CREDENTIAL_ID_RE = re.compile(
    r"(?:credential\s+id|badge\s+id|cert(?:ificate)?\s*(?:id|#|no))\s*[:\-]?\s*([A-Za-z0-9\-]+)",
    re.IGNORECASE,
)


def extract_certifications(text: str, cert_section: str = "") -> list[dict]:
    """Extract certifications from resume text.

    Args:
        text: Full resume text.
        cert_section: Text from the certifications section (if classified).

    Returns:
        List of dicts with: name, issuer, issuedDate, expiryDate, credentialId
    """
    results: dict[str, dict] = {}  # keyed by cert name to dedup

    # Search in cert section first (higher confidence), then full text
    sources = []
    if cert_section:
        sources.append(cert_section)
    sources.append(text)

    for source in sources:
        for pattern, cert_name, issuer in COMPILED_CERTS:
            if cert_name in results:
                continue
            match = pattern.search(source)
            if match:
                entry = {
                    "name": cert_name,
                    "issuer": issuer,
                    "issuedDate": None,
                    "expiryDate": None,
                    "credentialId": None,
                }

                # Try to find date context near the match
                context_start = max(0, match.start() - 50)
                context_end = min(len(source), match.end() + 150)
                context = source[context_start:context_end]

                _extract_cert_dates(context, entry)
                _extract_credential_id(context, entry)

                results[cert_name] = entry

    return list(results.values())


def _extract_cert_dates(context: str, entry: dict) -> None:
    """Extract issued/expiry dates from context around certification mention."""
    date_matches = CERT_DATE_RE.finditer(context)
    for dm in date_matches:
        year = dm.group(2)
        keyword = context[dm.start():dm.start() + 10].lower()
        if "expir" in keyword or "exp" in keyword:
            entry["expiryDate"] = f"{year}-12-31"
        else:
            entry["issuedDate"] = f"{year}-01-01"

    # If no structured date, look for any year near the cert
    if not entry["issuedDate"]:
        years = re.findall(r"\b(20\d{2})\b", context)
        if years:
            entry["issuedDate"] = f"{years[0]}-01-01"


def _extract_credential_id(context: str, entry: dict) -> None:
    """Extract credential ID from context."""
    match = CREDENTIAL_ID_RE.search(context)
    if match:
        entry["credentialId"] = match.group(1).strip()
