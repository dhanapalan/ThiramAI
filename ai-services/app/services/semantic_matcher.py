"""Semantic Skill Matcher — three-tier skill similarity.

Tier 1 (instant): Exact string match after normalisation.
Tier 2 (instant): Hard-coded synonym / alias map.
Tier 3 (instant): Semantic-group membership (React ≈ Angular ≈ Vue).
Tier 4 (cached): Claude AI-computed similarity, stored in skill_similarity_cache.

Similarity values are always in [0.0, 1.0].
"""

import os
import re
import json
import logging
from functools import lru_cache

import psycopg2
import anthropic

logger = logging.getLogger("semantic-matcher")

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/hiring_platform",
)
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-6")


# ─────────────────────────────────────────────────────────────────────────────
# Tier 2: Synonym / alias map
# Key = canonical lowercase name. Values = aliases that map TO the canonical.
# ─────────────────────────────────────────────────────────────────────────────

SYNONYMS: dict[str, set[str]] = {
    # Frontend
    "react":           {"react.js", "reactjs", "react js"},
    "angular":         {"angularjs", "angular.js", "angular 2+"},
    "vue.js":          {"vue", "vuejs", "vue.js", "nuxt", "nuxt.js"},
    "next.js":         {"nextjs", "next js"},
    "svelte":          {"sveltekit"},
    "tailwind css":    {"tailwind", "tailwindcss"},
    "sass/scss":       {"sass", "scss"},
    "material ui":     {"mui", "material-ui"},
    "styled components": {"styled-components"},
    # Backend
    "node.js":         {"nodejs", "node js", "node"},
    "express":         {"express.js", "expressjs"},
    "asp.net":         {"asp.net core", ".net", ".net core", "dotnet"},
    "spring boot":     {"spring", "springboot", "spring framework"},
    "ruby on rails":   {"rails"},
    "nestjs":          {"nest.js"},
    # Languages
    "javascript":      {"js", "ecmascript", "es6", "es2015", "es2017", "es2020"},
    "typescript":      {"ts"},
    "python":          {"python3", "python 3"},
    "c#":              {"csharp", "c sharp"},
    "c++":             {"cpp"},
    "go":              {"golang"},
    "shell/bash":      {"bash", "shell", "shell scripting", "zsh"},
    "graphql":         {"gql"},
    "sql":             {"structured query language"},
    # Databases
    "postgresql":      {"postgres", "psql"},
    "mongodb":         {"mongo"},
    "microsoft sql server": {"mssql", "sql server"},
    "elasticsearch":   {"elastic search", "elastic"},
    # Cloud / DevOps
    "aws":             {"amazon web services", "amazon aws"},
    "azure":           {"microsoft azure"},
    "gcp":             {"google cloud", "google cloud platform"},
    "kubernetes":      {"k8s"},
    "github actions":  {"github ci"},
    "gitlab ci":       {"gitlab-ci", "gitlab ci/cd"},
    "ci/cd":           {"cicd", "ci cd", "continuous integration", "continuous delivery"},
    # Data / ML
    "machine learning":    {"ml"},
    "deep learning":       {"dl"},
    "natural language processing": {"nlp"},
    "computer vision":     {"cv"},
    "apache spark":        {"spark", "pyspark"},
    "apache kafka":        {"kafka"},
    "scikit-learn":        {"sklearn"},
    "hugging face":        {"huggingface"},
    "large language model": {"llm"},
    "retrieval augmented generation": {"rag"},
    # Mobile
    "ios development":     {"ios"},
    "android development": {"android"},
    # Methodologies
    "rest api":            {"restful", "rest", "restful api"},
    "test-driven development": {"tdd"},
    "domain-driven design":    {"ddd"},
    "site reliability engineering": {"sre"},
    # Tools
    "vs code":         {"vscode", "visual studio code"},
    "swagger":         {"openapi"},
}

# Build reverse lookup: alias → canonical
_ALIAS_TO_CANONICAL: dict[str, str] = {}
for canonical, aliases in SYNONYMS.items():
    _ALIAS_TO_CANONICAL[canonical] = canonical
    for alias in aliases:
        _ALIAS_TO_CANONICAL[alias] = canonical


# ─────────────────────────────────────────────────────────────────────────────
# Tier 3: Semantic groups
# Skills within the same group get a baseline similarity of 0.65 if not
# matched by Tier 1 or Tier 2.
# ─────────────────────────────────────────────────────────────────────────────

SEMANTIC_GROUPS: list[frozenset[str]] = [
    frozenset({"react", "angular", "vue.js", "svelte", "jquery",
               "frontend", "front-end", "front end", "ui development"}),
    frozenset({"node.js", "express", "fastapi", "django", "flask",
               "spring boot", "nestjs", "ruby on rails", "laravel",
               "backend", "back-end", "back end", "server-side"}),
    frozenset({"python", "data science", "machine learning", "deep learning",
               "nlp", "natural language processing", "tensorflow", "pytorch",
               "scikit-learn", "pandas", "numpy", "keras"}),
    frozenset({"aws", "azure", "gcp", "cloud computing", "cloud infrastructure",
               "devops", "platform engineering"}),
    frozenset({"docker", "kubernetes", "helm", "containerisation",
               "container orchestration"}),
    frozenset({"postgresql", "mysql", "mongodb", "redis", "elasticsearch",
               "database", "sql", "nosql"}),
    frozenset({"react native", "flutter", "ios development",
               "android development", "mobile development"}),
    frozenset({"jest", "cypress", "selenium", "playwright", "pytest",
               "junit", "testing", "unit testing", "e2e testing", "tdd"}),
    frozenset({"agile", "scrum", "kanban", "project management"}),
    frozenset({"javascript", "typescript", "ecmascript"}),
    frozenset({"java", "kotlin", "spring boot", "jvm"}),
    frozenset({"c#", "asp.net", "dotnet", ".net"}),
    frozenset({"rust", "systems programming", "low-level programming"}),
    frozenset({"graphql", "rest api", "grpc", "api design", "api development"}),
    frozenset({"git", "github", "gitlab", "bitbucket", "version control"}),
    frozenset({"terraform", "ansible", "cloudformation", "pulumi",
               "infrastructure as code", "iac"}),
]

# Build a fast set-membership map: canonical_skill → group_index
_SKILL_GROUP: dict[str, int] = {}
for _gidx, _group in enumerate(SEMANTIC_GROUPS):
    for _skill in _group:
        _SKILL_GROUP[_skill] = _gidx


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _normalise(skill: str) -> str:
    """Lowercase, strip punctuation and extra whitespace."""
    s = skill.lower().strip()
    s = re.sub(r"[^a-z0-9#+.\- ]", "", s)
    return re.sub(r"\s+", " ", s)


def _canonical(skill: str) -> str:
    """Return the canonical form of a skill (synonym-resolved)."""
    n = _normalise(skill)
    return _ALIAS_TO_CANONICAL.get(n, n)


def _same_group(a: str, b: str) -> bool:
    ga = _SKILL_GROUP.get(a)
    gb = _SKILL_GROUP.get(b)
    return ga is not None and ga == gb


def _cache_key(a: str, b: str) -> tuple[str, str]:
    """Always return (min, max) for consistent DB key ordering."""
    return (min(a, b), max(a, b))


# ─────────────────────────────────────────────────────────────────────────────
# Tier 4: DB cache read/write
# ─────────────────────────────────────────────────────────────────────────────

def _read_cache(skill_a: str, skill_b: str) -> float | None:
    key_a, key_b = _cache_key(skill_a, skill_b)
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        cur.execute(
            "SELECT similarity FROM skill_similarity_cache WHERE skill_a = %s AND skill_b = %s",
            (key_a, key_b),
        )
        row = cur.fetchone()
        cur.close()
        conn.close()
        return float(row[0]) if row else None
    except Exception:
        logger.debug("Cache read failed (table may not exist yet)", exc_info=True)
        return None


def _write_cache(skill_a: str, skill_b: str, similarity: float) -> None:
    key_a, key_b = _cache_key(skill_a, skill_b)
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()
        cur.execute(
            """INSERT INTO skill_similarity_cache (skill_a, skill_b, similarity)
               VALUES (%s, %s, %s)
               ON CONFLICT (skill_a, skill_b) DO UPDATE SET
                 similarity = EXCLUDED.similarity,
                 computed_at = NOW()""",
            (key_a, key_b, round(similarity, 3)),
        )
        conn.commit()
        cur.close()
        conn.close()
    except Exception:
        logger.debug("Cache write failed", exc_info=True)


# ─────────────────────────────────────────────────────────────────────────────
# Tier 4: Claude-computed similarity
# ─────────────────────────────────────────────────────────────────────────────

async def _claude_similarity(skill_a: str, skill_b: str) -> float:
    """Ask Claude to rate semantic similarity between two technical skills."""
    if not ANTHROPIC_API_KEY:
        logger.warning("ANTHROPIC_API_KEY not set — returning 0 for unknown pair")
        return 0.0

    prompt = (
        f"Rate the semantic similarity between these two technical skills "
        f"on a scale of 0.0 to 1.0.\n\n"
        f"Skill A: {skill_a}\n"
        f"Skill B: {skill_b}\n\n"
        f"Scoring guide:\n"
        f"  1.00 — identical or direct aliases (e.g. React = ReactJS)\n"
        f"  0.85 — very closely related, nearly interchangeable in job postings\n"
        f"  0.65 — same domain / category, partially substitutable\n"
        f"  0.40 — related field but distinct technology\n"
        f"  0.10 — loosely connected\n"
        f"  0.00 — unrelated\n\n"
        f"Return ONLY valid JSON: {{\"similarity\": <float>}}"
    )

    try:
        client = anthropic.AsyncAnthropic(api_key=ANTHROPIC_API_KEY)
        message = await client.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=64,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = message.content[0].text.strip()
        # Strip markdown fences if present
        if "```" in raw:
            raw = raw.split("```")[1].split("```")[0].strip()
            if raw.startswith("json"):
                raw = raw[4:].strip()
        data = json.loads(raw)
        similarity = float(data["similarity"])
        return max(0.0, min(1.0, similarity))
    except Exception:
        logger.exception(f"Claude similarity call failed for ({skill_a}, {skill_b})")
        return 0.0


# ─────────────────────────────────────────────────────────────────────────────
# Public API
# ─────────────────────────────────────────────────────────────────────────────

async def skill_similarity(job_skill: str, candidate_skill: str) -> float:
    """Return similarity [0.0, 1.0] between a job skill and a candidate skill.

    Checks tiers in order: exact → synonym → group → DB cache → Claude.
    """
    ca = _canonical(job_skill)
    cb = _canonical(candidate_skill)

    # Tier 1: Exact match (after canonicalisation)
    if ca == cb:
        return 1.0

    # Tier 2: Already handled by canonicalisation above.
    # Two skills are synonyms iff they map to the same canonical form.

    # Tier 3: Semantic group
    if _same_group(ca, cb):
        return 0.65

    # Tier 4a: DB cache
    cached = _read_cache(ca, cb)
    if cached is not None:
        return cached

    # Tier 4b: Claude
    sim = await _claude_similarity(ca, cb)
    _write_cache(ca, cb, sim)
    return sim


async def best_match_score(job_skill: str, candidate_skills: list[str]) -> float:
    """Return the highest similarity score between job_skill and any candidate skill."""
    if not candidate_skills:
        return 0.0

    best = 0.0
    for cs in candidate_skills:
        s = await skill_similarity(job_skill, cs)
        if s > best:
            best = s
        if best == 1.0:
            break  # can't do better
    return best
