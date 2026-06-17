"""Skill Extractor — NLP-powered skill extraction with comprehensive taxonomy.

Identifies technical skills, tools, frameworks, databases, cloud platforms,
methodologies, and soft skills from resume text.
"""

import re
import logging

logger = logging.getLogger("skill-extractor")

# ──────────── Comprehensive Skill Taxonomy ────────────
# Organized by category. Each entry: (canonical name, [aliases/variations])

SKILL_TAXONOMY: dict[str, list[tuple[str, list[str]]]] = {
    "programming_languages": [
        ("Python", ["python", "python3"]),
        ("JavaScript", ["javascript", "js", "ecmascript", "es6", "es2015"]),
        ("TypeScript", ["typescript", "ts"]),
        ("Java", ["java"]),
        ("C++", ["c++", "cpp"]),
        ("C#", ["c#", "csharp", "c sharp"]),
        ("C", ["\\bc\\b"]),
        ("Go", ["golang", "\\bgo\\b"]),
        ("Rust", ["\\brush\\b"]),
        ("Ruby", ["\\bruby\\b"]),
        ("PHP", ["\\bphp\\b"]),
        ("Swift", ["\\bswift\\b"]),
        ("Kotlin", ["kotlin"]),
        ("Scala", ["scala"]),
        ("R", ["\\br\\b"]),
        ("Dart", ["\\bdart\\b"]),
        ("Perl", ["\\bperl\\b"]),
        ("Lua", ["\\blua\\b"]),
        ("Elixir", ["elixir"]),
        ("Haskell", ["haskell"]),
        ("Clojure", ["clojure"]),
        ("Shell/Bash", ["bash", "shell", "zsh", "shell scripting"]),
        ("SQL", ["\\bsql\\b"]),
        ("GraphQL", ["graphql"]),
    ],
    "frontend": [
        ("React", ["react", "react.js", "reactjs"]),
        ("Angular", ["angular", "angularjs"]),
        ("Vue.js", ["vue", "vue.js", "vuejs"]),
        ("Next.js", ["next.js", "nextjs"]),
        ("Nuxt.js", ["nuxt", "nuxt.js"]),
        ("Svelte", ["svelte", "sveltekit"]),
        ("HTML", ["html", "html5"]),
        ("CSS", ["\\bcss\\b", "css3"]),
        ("Tailwind CSS", ["tailwind", "tailwindcss"]),
        ("Bootstrap", ["bootstrap"]),
        ("Material UI", ["material ui", "mui"]),
        ("Redux", ["redux"]),
        ("Webpack", ["webpack"]),
        ("Vite", ["\\bvite\\b"]),
        ("jQuery", ["jquery"]),
        ("SASS/SCSS", ["sass", "scss"]),
        ("Styled Components", ["styled components", "styled-components"]),
    ],
    "backend": [
        ("Node.js", ["node.js", "nodejs", "node"]),
        ("Express", ["express", "express.js", "expressjs"]),
        ("FastAPI", ["fastapi"]),
        ("Django", ["django"]),
        ("Flask", ["flask"]),
        ("Spring Boot", ["spring boot", "spring", "springboot"]),
        ("Ruby on Rails", ["rails", "ruby on rails"]),
        ("ASP.NET", ["asp.net", "dotnet", ".net", ".net core"]),
        ("NestJS", ["nestjs", "nest.js"]),
        ("Laravel", ["laravel"]),
        ("Gin", ["\\bgin\\b"]),
        ("Fiber", ["\\bfiber\\b"]),
        ("Actix", ["actix"]),
        ("gRPC", ["grpc"]),
        ("REST API", ["rest api", "restful", "rest"]),
        ("Microservices", ["microservices", "micro-services"]),
    ],
    "databases": [
        ("PostgreSQL", ["postgresql", "postgres"]),
        ("MySQL", ["mysql"]),
        ("MongoDB", ["mongodb", "mongo"]),
        ("Redis", ["redis"]),
        ("Elasticsearch", ["elasticsearch", "elastic"]),
        ("SQLite", ["sqlite"]),
        ("Oracle", ["oracle", "oracle db"]),
        ("SQL Server", ["sql server", "mssql"]),
        ("DynamoDB", ["dynamodb"]),
        ("Cassandra", ["cassandra"]),
        ("Neo4j", ["neo4j"]),
        ("Firebase", ["firebase", "firestore"]),
        ("Supabase", ["supabase"]),
        ("CouchDB", ["couchdb"]),
        ("InfluxDB", ["influxdb"]),
    ],
    "cloud_devops": [
        ("AWS", ["aws", "amazon web services"]),
        ("Azure", ["azure", "microsoft azure"]),
        ("GCP", ["gcp", "google cloud", "google cloud platform"]),
        ("Docker", ["docker"]),
        ("Kubernetes", ["kubernetes", "k8s"]),
        ("Terraform", ["terraform"]),
        ("Ansible", ["ansible"]),
        ("Jenkins", ["jenkins"]),
        ("GitHub Actions", ["github actions"]),
        ("GitLab CI", ["gitlab ci", "gitlab-ci"]),
        ("CircleCI", ["circleci"]),
        ("CI/CD", ["ci/cd", "ci cd", "cicd"]),
        ("Nginx", ["nginx"]),
        ("Apache", ["apache"]),
        ("Linux", ["linux"]),
        ("Helm", ["\\bhelm\\b"]),
        ("Prometheus", ["prometheus"]),
        ("Grafana", ["grafana"]),
        ("Datadog", ["datadog"]),
        ("New Relic", ["new relic"]),
        ("CloudFormation", ["cloudformation"]),
        ("Pulumi", ["pulumi"]),
        ("Vagrant", ["vagrant"]),
    ],
    "data_ml": [
        ("Machine Learning", ["machine learning", "ml"]),
        ("Deep Learning", ["deep learning", "dl"]),
        ("NLP", ["nlp", "natural language processing"]),
        ("Computer Vision", ["computer vision", "cv"]),
        ("TensorFlow", ["tensorflow"]),
        ("PyTorch", ["pytorch"]),
        ("Scikit-learn", ["scikit-learn", "sklearn"]),
        ("Pandas", ["pandas"]),
        ("NumPy", ["numpy"]),
        ("Keras", ["keras"]),
        ("Apache Spark", ["spark", "pyspark", "apache spark"]),
        ("Hadoop", ["hadoop"]),
        ("Apache Kafka", ["kafka", "apache kafka"]),
        ("Airflow", ["airflow", "apache airflow"]),
        ("Data Science", ["data science"]),
        ("Data Engineering", ["data engineering"]),
        ("ETL", ["\\betl\\b"]),
        ("Data Warehousing", ["data warehousing", "data warehouse"]),
        ("Power BI", ["power bi"]),
        ("Tableau", ["tableau"]),
        ("LLM", ["\\bllm\\b", "large language model"]),
        ("RAG", ["\\brag\\b", "retrieval augmented generation"]),
        ("Hugging Face", ["hugging face", "huggingface"]),
        ("OpenAI", ["openai"]),
        ("LangChain", ["langchain"]),
    ],
    "mobile": [
        ("React Native", ["react native"]),
        ("Flutter", ["flutter"]),
        ("iOS Development", ["ios", "ios development"]),
        ("Android Development", ["android", "android development"]),
        ("SwiftUI", ["swiftui"]),
        ("Jetpack Compose", ["jetpack compose"]),
        ("Expo", ["\\bexpo\\b"]),
    ],
    "testing": [
        ("Jest", ["\\bjest\\b"]),
        ("Mocha", ["mocha"]),
        ("Cypress", ["cypress"]),
        ("Selenium", ["selenium"]),
        ("Playwright", ["playwright"]),
        ("PyTest", ["pytest"]),
        ("JUnit", ["junit"]),
        ("RSpec", ["rspec"]),
        ("Testing Library", ["testing library", "react testing library"]),
        ("Unit Testing", ["unit testing", "unit tests"]),
        ("Integration Testing", ["integration testing", "integration tests"]),
        ("E2E Testing", ["e2e testing", "end-to-end testing"]),
        ("TDD", ["\\btdd\\b", "test-driven development"]),
    ],
    "tools": [
        ("Git", ["\\bgit\\b"]),
        ("GitHub", ["github"]),
        ("GitLab", ["gitlab"]),
        ("Bitbucket", ["bitbucket"]),
        ("Jira", ["jira"]),
        ("Confluence", ["confluence"]),
        ("Figma", ["figma"]),
        ("Postman", ["postman"]),
        ("VS Code", ["vs code", "vscode"]),
        ("IntelliJ", ["intellij"]),
        ("Swagger", ["swagger", "openapi"]),
        ("Storybook", ["storybook"]),
        ("npm", ["\\bnpm\\b"]),
        ("Yarn", ["\\byarn\\b"]),
        ("pnpm", ["\\bpnpm\\b"]),
    ],
    "methodologies": [
        ("Agile", ["agile"]),
        ("Scrum", ["scrum"]),
        ("Kanban", ["kanban"]),
        ("DevOps", ["devops"]),
        ("SRE", ["\\bsre\\b", "site reliability"]),
        ("Design Patterns", ["design patterns"]),
        ("System Design", ["system design"]),
        ("Clean Architecture", ["clean architecture"]),
        ("Domain-Driven Design", ["domain-driven design", "ddd"]),
        ("Event-Driven Architecture", ["event-driven", "event driven"]),
    ],
    "security": [
        ("OAuth", ["oauth", "oauth2"]),
        ("JWT", ["\\bjwt\\b", "json web token"]),
        ("OWASP", ["owasp"]),
        ("Penetration Testing", ["penetration testing", "pen testing"]),
        ("Encryption", ["encryption"]),
        ("SSL/TLS", ["ssl", "tls", "ssl/tls"]),
        ("RBAC", ["\\brbac\\b", "role-based access"]),
    ],
}

# ──────────── Compile skill patterns ────────────

_SKILL_LOOKUP: list[tuple[str, str, re.Pattern]] = []
"""List of (canonical_name, category, compiled_pattern)"""

for category, skills in SKILL_TAXONOMY.items():
    for canonical, aliases in skills:
        pattern = "|".join(aliases)
        try:
            compiled = re.compile(rf"(?:^|[\s,;/|()\[\]])(?:{pattern})(?:[\s,;/|()\[\]]|$)", re.IGNORECASE)
            _SKILL_LOOKUP.append((canonical, category, compiled))
        except re.error:
            logger.warning(f"Invalid regex for skill {canonical}: {pattern}")


def extract_skills(text: str, skills_section: str = "", nlp=None) -> list[dict]:
    """Extract skills from resume text.

    Args:
        text: Full resume text.
        skills_section: Text from the skills section (if identified).
        nlp: Optional spaCy model for enhanced extraction.

    Returns:
        List of dicts: [{"name": "Python", "category": "programming_languages", "confidence": 0.9}]
    """
    results: dict[str, dict] = {}

    # Combine texts for searching (skills section gets higher confidence)
    full_text = text.lower()
    skills_text = skills_section.lower() if skills_section else ""

    for canonical, category, pattern in _SKILL_LOOKUP:
        if canonical in results:
            continue

        # Check skills section first (higher confidence)
        if skills_text and pattern.search(skills_text):
            results[canonical] = {
                "name": canonical,
                "category": category,
                "confidence": 0.95,
            }
        elif pattern.search(full_text):
            results[canonical] = {
                "name": canonical,
                "category": category,
                "confidence": 0.75,
            }

    # If spaCy is available, look for additional skills via NER
    if nlp is not None:
        _enhance_with_nlp(text, results, nlp)

    return sorted(results.values(), key=lambda x: -x["confidence"])


def _enhance_with_nlp(text: str, results: dict[str, dict], nlp) -> None:
    """Use spaCy NER to find additional skill-like entities."""
    # Process a reasonable chunk to avoid memory issues
    doc = nlp(text[:10000])

    for ent in doc.ents:
        if ent.label_ in ("ORG", "PRODUCT"):
            name = ent.text.strip()
            if name and len(name) > 1 and name not in results:
                # Check if it looks like a technology/tool
                name_lower = name.lower()
                for canonical, category, pattern in _SKILL_LOOKUP:
                    if pattern.search(f" {name_lower} "):
                        if canonical not in results:
                            results[canonical] = {
                                "name": canonical,
                                "category": category,
                                "confidence": 0.65,
                            }
                        break


def categorize_skills(skills: list[dict]) -> dict[str, list[str]]:
    """Group extracted skills by category.

    Returns:
        Dict mapping category → list of skill names.
    """
    grouped: dict[str, list[str]] = {}
    for skill in skills:
        cat = skill["category"]
        if cat not in grouped:
            grouped[cat] = []
        grouped[cat].append(skill["name"])
    return grouped
