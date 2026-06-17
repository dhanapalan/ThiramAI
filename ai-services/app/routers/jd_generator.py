import os
import json
import logging
from typing import Optional

import httpx
import psycopg2
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger("jd_generator")

router = APIRouter()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@postgres:5432/thiram_ai",
)

LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_API_URL = os.getenv(
    "LLM_API_URL", "https://api.openai.com/v1/chat/completions"
)
LLM_MODEL = os.getenv("LLM_MODEL", "gpt-3.5-turbo")

# ──────────── Models ────────────


class GenerateRequest(BaseModel):
    prompt: str = Field(..., min_length=5, max_length=1000)
    companyId: Optional[str] = None


class JDSection(BaseModel):
    title: str = ""
    summary: str = ""
    responsibilities: list[str] = []
    requiredSkills: list[str] = []
    niceToHaveSkills: list[str] = []
    salaryBand: dict = {}
    kpis: list[str] = []
    qualifications: list[str] = []
    employmentType: str = "full-time"
    location: str = ""
    department: str = ""


# ──────────── RAG: fetch similar JDs from DB ────────────


def fetch_similar_jds(prompt: str, company_id: Optional[str] = None, limit: int = 5) -> list[dict]:
    """Retrieve existing job descriptions that are textually similar to the prompt.
    Uses basic keyword matching on title/description. In production, replace with
    vector similarity (pgvector / embedding search)."""
    try:
        conn = psycopg2.connect(DATABASE_URL)
        cur = conn.cursor()

        # Extract key terms from the prompt for keyword search
        keywords = [w.strip().lower() for w in prompt.split() if len(w.strip()) > 2]
        if not keywords:
            return []

        # Build ILIKE conditions for keyword matching
        conditions = []
        params: list = []
        for kw in keywords[:8]:  # limit to 8 keywords to keep query reasonable
            conditions.append("(LOWER(j.title) LIKE %s OR LOWER(j.description) LIKE %s)")
            pattern = f"%{kw}%"
            params.extend([pattern, pattern])

        where_clause = " OR ".join(conditions)

        # Optionally scope to company
        company_filter = ""
        if company_id:
            company_filter = " AND j.company_id = %s"
            params.append(company_id)

        query = f"""
            SELECT j.title, j.description, j.department, j.location,
                   j.employment_type, j.salary_min, j.salary_max
            FROM jobs j
            WHERE ({where_clause}){company_filter}
              AND j.description IS NOT NULL
              AND LENGTH(j.description) > 50
            ORDER BY j.created_at DESC
            LIMIT %s
        """
        params.append(limit)

        cur.execute(query, params)
        rows = cur.fetchall()
        cur.close()
        conn.close()

        return [
            {
                "title": r[0],
                "description": (r[1] or "")[:500],  # truncate for context
                "department": r[2],
                "location": r[3],
                "employmentType": r[4],
                "salaryMin": float(r[5]) if r[5] else None,
                "salaryMax": float(r[6]) if r[6] else None,
            }
            for r in rows
        ]
    except Exception:
        logger.exception("Failed to fetch similar JDs for RAG")
        return []


# ──────────── LLM-based generation ────────────


def build_system_prompt(similar_jds: list[dict]) -> str:
    """Build the system prompt including RAG context from existing JDs."""
    base = """You are an expert HR job description writer. Generate a comprehensive, 
professional job description based on the user's prompt.

Return a JSON object with exactly these fields:
{
  "title": "Job Title",
  "summary": "2-3 sentence overview of the role",
  "responsibilities": ["responsibility 1", "responsibility 2", ...],
  "requiredSkills": ["skill 1", "skill 2", ...],
  "niceToHaveSkills": ["skill 1", "skill 2", ...],
  "salaryBand": {"min": 80000, "max": 120000, "currency": "USD"},
  "kpis": ["KPI 1", "KPI 2", ...],
  "qualifications": ["qualification 1", "qualification 2", ...],
  "employmentType": "full-time",
  "location": "suggested location or Remote",
  "department": "suggested department"
}

Guidelines:
- Generate 6-10 responsibilities
- Generate 5-8 required skills and 3-5 nice-to-have skills
- Generate 4-6 measurable KPIs
- Salary band should be realistic for the role and market
- Be specific and actionable, avoid generic fluff
- Return ONLY valid JSON, no markdown or explanation"""

    if similar_jds:
        base += "\n\nHere are existing job descriptions from the company for reference (RAG context):\n"
        for i, jd in enumerate(similar_jds, 1):
            base += f"\n--- Reference JD {i} ---\n"
            base += f"Title: {jd['title']}\n"
            if jd.get("description"):
                base += f"Description: {jd['description']}\n"
            if jd.get("department"):
                base += f"Department: {jd['department']}\n"
            if jd.get("salaryMin") and jd.get("salaryMax"):
                base += f"Salary: {jd['salaryMin']}-{jd['salaryMax']}\n"
        base += "\nUse these as style and context reference. Match the company's tone and standards."

    return base


async def generate_with_llm(prompt: str, similar_jds: list[dict]) -> JDSection:
    """Call the LLM API to generate a job description."""
    system_prompt = build_system_prompt(similar_jds)

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                LLM_API_URL,
                headers={
                    "Authorization": f"Bearer {LLM_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": LLM_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": f"Generate a job description for: {prompt}"},
                    ],
                    "temperature": 0.7,
                    "max_tokens": 2000,
                },
            )

            if resp.status_code != 200:
                logger.warning(f"LLM API returned {resp.status_code}: {resp.text[:200]}")
                return generate_fallback(prompt, similar_jds)

            data = resp.json()
            content = data["choices"][0]["message"]["content"]

            # Parse the JSON from the LLM response
            # Strip markdown code fences if present
            content = content.strip()
            if content.startswith("```"):
                content = content.split("\n", 1)[1] if "\n" in content else content[3:]
            if content.endswith("```"):
                content = content[:-3]
            content = content.strip()
            if content.startswith("json"):
                content = content[4:].strip()

            parsed = json.loads(content)
            return JDSection(**parsed)

    except (httpx.HTTPError, json.JSONDecodeError, KeyError) as e:
        logger.warning(f"LLM generation failed ({type(e).__name__}), using fallback")
        return generate_fallback(prompt, similar_jds)


def generate_fallback(prompt: str, similar_jds: list[dict]) -> JDSection:
    """Template-based fallback when LLM API is unavailable. Domain-aware."""
    prompt_lower = prompt.lower()

    title = prompt.strip().title()

    # Detect seniority
    seniority = "Mid-Level"
    for level in ["senior", "lead", "principal", "staff", "junior", "intern", "entry"]:
        if level in prompt_lower:
            seniority = level.title()
            break

    # ── Domain detection ─────────────────────────────────────────────────────
    DOMAIN_CONFIG: dict[str, dict] = {
        "healthcare": {
            "keywords": ["doctor", "physician", "nurse", "nursing", "radiolog", "surgeon", "surgery",
                         "medical", "clinical", "patient", "pharmacist", "pharmacy", "therapist",
                         "dentist", "dental", "hospital", "healthcare", "health care", "paramedic",
                         "pathologist", "oncologist", "cardiologist", "psychiatrist", "physiotherapist"],
            "department": "Clinical / Healthcare",
            "skills": ["Patient Care", "Clinical Assessment", "Medical Documentation",
                       "EMR/EHR Systems", "Evidence-Based Practice", "Infection Control"],
            "nice_to_have": ["Telemedicine Experience", "Quality Improvement", "Research Experience", "Leadership"],
            "common_skills": ["Communication", "Empathy", "Teamwork", "Attention to Detail"],
            "responsibilities": [
                "Provide high-quality {role} services in line with clinical standards and best practices",
                "Assess, diagnose, and develop care plans for patients in collaboration with the multidisciplinary team",
                "Maintain accurate and timely medical records and documentation",
                "Adhere to infection control, safety, and regulatory compliance guidelines",
                "Educate patients and families on treatment plans, medications, and lifestyle changes",
                "Collaborate with colleagues across departments to ensure continuity of care",
                "Participate in clinical audits, quality improvement initiatives, and team meetings",
                "Stay current with medical guidelines, research, and continuing education",
            ],
            "kpis": [
                "Patient satisfaction scores above departmental benchmark",
                "Clinical documentation completed within required timeframes",
                "Zero preventable adverse events per quarter",
                "Compliance with evidence-based care protocols",
                "Participation in at least one quality improvement initiative per year",
            ],
            "qualifications_template": [
                "Valid medical/nursing/professional license in the applicable jurisdiction",
                "{exp} years of clinical experience in {domain}",
                "Relevant degree or postgraduate qualification in the field",
                "Experience with EMR/EHR systems",
                "Strong interpersonal and communication skills",
            ],
            "sal_range": (60000, 150000),
            "summary_suffix": "delivering compassionate, evidence-based care and improving patient outcomes.",
        },
        "finance": {
            "keywords": ["accountant", "accounting", "finance", "financial", "auditor", "audit",
                         "analyst", "investment", "banking", "banker", "tax", "treasury",
                         "compliance", "risk", "actuary", "cfo", "controller", "bookkeeper"],
            "department": "Finance",
            "skills": ["Financial Analysis", "Excel / Google Sheets", "Financial Reporting",
                       "Budgeting & Forecasting", "GAAP/IFRS", "ERP Systems (SAP/Oracle)"],
            "nice_to_have": ["CPA/CFA/ACCA", "Power BI / Tableau", "SQL", "Audit Experience"],
            "common_skills": ["Attention to Detail", "Analytical Thinking", "Communication", "Integrity"],
            "responsibilities": [
                "Prepare and review financial statements, reports, and analyses",
                "Monitor budgets, forecasts, and variance analyses to support business decisions",
                "Ensure compliance with regulatory requirements, accounting standards, and internal policies",
                "Coordinate with external auditors and manage the audit process",
                "Analyse financial data to identify trends, risks, and opportunities",
                "Support month-end and year-end close processes",
                "Provide financial insights and recommendations to leadership",
                "Maintain accurate records and documentation in line with governance standards",
            ],
            "kpis": [
                "Accurate month-end close completed within agreed timelines",
                "Zero material misstatements in financial reporting",
                "Audit findings resolved within agreed remediation timelines",
                "Budget variance maintained within ±5% of target",
                "Regulatory filings submitted on time with 100% accuracy",
            ],
            "qualifications_template": [
                "Bachelor's degree in Finance, Accounting, or a related field",
                "{exp} years of relevant finance or accounting experience",
                "Professional certification (CPA, CFA, ACCA, or equivalent) preferred",
                "Proficiency in financial software and ERP systems",
                "Strong analytical and problem-solving skills",
            ],
            "sal_range": (65000, 140000),
            "summary_suffix": "driving financial accuracy, compliance, and strategic insight.",
        },
        "sales": {
            "keywords": ["sales", "account executive", "account manager", "business development",
                         "bdr", "sdr", "revenue", "quota", "pipeline", "crm", "selling"],
            "department": "Sales",
            "skills": ["B2B/B2C Sales", "CRM (Salesforce/HubSpot)", "Pipeline Management",
                       "Negotiation", "Prospecting", "Closing Deals"],
            "nice_to_have": ["SaaS Sales Experience", "Outbound Cold Calling", "Sales Forecasting", "Account Planning"],
            "common_skills": ["Communication", "Persuasion", "Resilience", "Time Management"],
            "responsibilities": [
                "Prospect, qualify, and close new business opportunities to meet and exceed revenue targets",
                "Manage a full sales cycle from lead generation to contract negotiation and close",
                "Build and maintain strong relationships with prospects and existing customers",
                "Maintain accurate pipeline data and activity logs in CRM",
                "Collaborate with marketing, product, and customer success teams",
                "Develop and deliver compelling presentations and product demonstrations",
                "Identify customer needs and position solutions to address them",
                "Provide accurate sales forecasts and pipeline reports to leadership",
            ],
            "kpis": [
                "Achieve or exceed monthly/quarterly revenue quota",
                "Maintain pipeline coverage of 3× quota at all times",
                "Win rate above team benchmark",
                "Average deal size and sales cycle tracked against targets",
                "CRM hygiene score maintained above 90%",
            ],
            "qualifications_template": [
                "Bachelor's degree or equivalent practical experience",
                "{exp} years of quota-carrying sales experience",
                "Proven track record of meeting or exceeding sales targets",
                "Experience with CRM tools (Salesforce, HubSpot, or similar)",
                "Excellent verbal and written communication skills",
            ],
            "sal_range": (55000, 130000),
            "summary_suffix": "driving revenue growth and building lasting customer relationships.",
        },
        "marketing": {
            "keywords": ["marketing", "brand", "content", "seo", "sem", "social media", "campaign",
                         "copywriter", "digital marketing", "growth", "demand generation", "pr",
                         "communications", "email marketing", "product marketing"],
            "department": "Marketing",
            "skills": ["Digital Marketing", "Content Strategy", "SEO/SEM", "Analytics (Google/Meta)",
                       "Campaign Management", "CRM / Marketing Automation"],
            "nice_to_have": ["Adobe Creative Suite", "A/B Testing", "Video Production", "Influencer Marketing"],
            "common_skills": ["Creativity", "Communication", "Data-Driven Mindset", "Project Management"],
            "responsibilities": [
                "Plan, execute, and optimise multi-channel marketing campaigns",
                "Create compelling content across digital channels (web, email, social, paid)",
                "Analyse campaign performance and report on key metrics (reach, engagement, conversions)",
                "Collaborate with sales, product, and design teams to align on messaging and positioning",
                "Manage SEO/SEM strategies to improve organic and paid visibility",
                "Develop and maintain brand guidelines and ensure consistency across all touchpoints",
                "Identify market trends and competitor activity to inform strategy",
                "Manage marketing budgets and vendor relationships",
            ],
            "kpis": [
                "Marketing qualified leads (MQLs) generated vs. target",
                "Campaign ROI and cost per acquisition",
                "Organic traffic growth quarter-over-quarter",
                "Email open rate and click-through rate vs. industry benchmark",
                "Brand awareness metrics (reach, share of voice)",
            ],
            "qualifications_template": [
                "Bachelor's degree in Marketing, Communications, or a related field",
                "{exp} years of marketing experience",
                "Proven experience with digital marketing tools and platforms",
                "Strong analytical skills and data-driven decision-making ability",
                "Excellent written and verbal communication skills",
            ],
            "sal_range": (55000, 120000),
            "summary_suffix": "crafting compelling campaigns and accelerating brand growth.",
        },
        "hr": {
            "keywords": ["human resources", "hr ", "recruiter", "recruiting", "talent acquisition",
                         "people operations", "hrbp", "hr business partner", "compensation",
                         "benefits", "l&d", "learning and development", "employee relations",
                         "payroll", "workforce"],
            "department": "Human Resources",
            "skills": ["Talent Acquisition", "HRIS (Workday/BambooHR/SAP)", "Employee Relations",
                       "Performance Management", "Onboarding", "Employment Law"],
            "nice_to_have": ["SHRM/CIPD Certification", "Compensation & Benefits", "L&D Programme Design", "HR Analytics"],
            "common_skills": ["Confidentiality", "Communication", "Empathy", "Organisational Skills"],
            "responsibilities": [
                "Partner with business leaders to understand workforce needs and deliver HR solutions",
                "Manage end-to-end recruitment processes including sourcing, interviewing, and onboarding",
                "Support employee relations issues, investigations, and disciplinary processes",
                "Administer HR policies, procedures, and ensure compliance with employment legislation",
                "Drive performance management cycles, including goal setting and appraisals",
                "Analyse HR data and metrics to identify trends and recommend improvements",
                "Design and deliver training, development, and engagement programmes",
                "Oversee payroll coordination, benefits administration, and compensation reviews",
            ],
            "kpis": [
                "Time-to-fill for open roles vs. target",
                "Employee retention rate vs. benchmark",
                "Employee engagement score improvements",
                "HR compliance audit with zero material findings",
                "Training completion rates above 90%",
            ],
            "qualifications_template": [
                "Bachelor's degree in Human Resources, Business, or a related field",
                "{exp} years of HR experience",
                "SHRM, CIPD, or equivalent HR certification preferred",
                "Strong knowledge of employment law and HR best practices",
                "Experience with HRIS platforms",
            ],
            "sal_range": (55000, 120000),
            "summary_suffix": "building a high-performing, engaged, and inclusive workforce.",
        },
        "legal": {
            "keywords": ["lawyer", "attorney", "legal", "counsel", "solicitor", "paralegal",
                         "compliance officer", "contract", "litigation", "corporate law",
                         "intellectual property", "ip ", "gdpr", "regulatory"],
            "department": "Legal & Compliance",
            "skills": ["Legal Research", "Contract Drafting & Review", "Regulatory Compliance",
                       "Risk Assessment", "Litigation Support", "Legal Documentation"],
            "nice_to_have": ["LLM/Specialisation", "E-Discovery Tools", "GDPR/Data Privacy", "International Law"],
            "common_skills": ["Attention to Detail", "Analytical Thinking", "Communication", "Confidentiality"],
            "responsibilities": [
                "Draft, review, and negotiate contracts, agreements, and legal documents",
                "Advise business stakeholders on legal risks, obligations, and regulatory requirements",
                "Monitor changes in legislation and ensure organisational compliance",
                "Support litigation, dispute resolution, and regulatory investigations",
                "Maintain legal records, registers, and documentation",
                "Coordinate with external counsel and manage outside legal spend",
                "Develop and deliver legal training and awareness programmes",
                "Assist with M&A, corporate governance, and transactional matters",
            ],
            "kpis": [
                "Contract turnaround time within agreed SLAs",
                "Zero regulatory breaches or material compliance failures",
                "Legal risk issues identified and remediated within target timelines",
                "Reduction in external counsel spend",
                "Training completion rates above 95%",
            ],
            "qualifications_template": [
                "Law degree (LLB or equivalent) with bar admission / solicitor qualification",
                "{exp} years of post-qualification legal experience",
                "Strong knowledge of relevant regulatory frameworks",
                "Experience in contract drafting and commercial law",
                "Excellent written and verbal communication skills",
            ],
            "sal_range": (70000, 160000),
            "summary_suffix": "protecting the organisation through sound legal counsel and robust compliance.",
        },
        "operations": {
            "keywords": ["operations", "supply chain", "logistics", "warehouse", "procurement",
                         "facilities", "office manager", "administrator", "coordinator",
                         "project manager", "project management", "scrum master", "program manager"],
            "department": "Operations",
            "skills": ["Project Management", "Process Improvement", "Stakeholder Management",
                       "Data Analysis", "Vendor Management", "Resource Planning"],
            "nice_to_have": ["PMP / PRINCE2 Certification", "Lean / Six Sigma", "ERP Systems", "Agile / Scrum"],
            "common_skills": ["Organisation", "Communication", "Problem Solving", "Attention to Detail"],
            "responsibilities": [
                "Plan, coordinate, and oversee operational processes to ensure efficiency and quality",
                "Manage projects end-to-end including scope, timelines, budgets, and stakeholder communication",
                "Identify and implement process improvements to reduce waste and increase productivity",
                "Collaborate with cross-functional teams to deliver business objectives",
                "Monitor KPIs, prepare reports, and present findings to leadership",
                "Manage vendor and supplier relationships and negotiate contracts",
                "Ensure compliance with operational policies, standards, and regulations",
                "Support change management initiatives and organisational improvements",
            ],
            "kpis": [
                "Projects delivered on time and within budget",
                "Process efficiency improvements measured quarterly",
                "Vendor SLA compliance above 95%",
                "Operational cost savings vs. budget targets",
                "Stakeholder satisfaction scores",
            ],
            "qualifications_template": [
                "Bachelor's degree in Business, Operations, or a related field",
                "{exp} years of operations or project management experience",
                "Project management certification (PMP, PRINCE2, or equivalent) preferred",
                "Strong analytical and problem-solving skills",
                "Excellent organisational and multitasking abilities",
            ],
            "sal_range": (55000, 120000),
            "summary_suffix": "driving operational excellence and delivering impactful results.",
        },
        "engineering_tech": {
            "keywords": ["software", "developer", "engineer", "java", "python", "javascript",
                         "typescript", "react", "node", "backend", "frontend", "fullstack",
                         "full stack", "devops", "cloud", "data", "machine learning", "ml",
                         "android", "ios", "mobile", "qa", "automation", "selenium", "testing",
                         "architect", "sre", "platform", "infrastructure", "kubernetes", "docker"],
            "department": "Engineering",
            "skills": ["Relevant Programming Languages", "REST APIs / GraphQL", "SQL/NoSQL Databases",
                       "Version Control (Git)", "Automated Testing", "CI/CD Pipelines"],
            "nice_to_have": ["Cloud Platforms (AWS/Azure/GCP)", "System Design", "Open Source Contributions", "Mentoring"],
            "common_skills": ["Problem Solving", "Agile/Scrum", "Communication", "Code Review"],
            "responsibilities": [
                "Design, develop, and maintain scalable software systems and services",
                "Collaborate with product managers, designers, and engineers to deliver features",
                "Write clean, well-tested, and documented code following engineering best practices",
                "Participate in code reviews to maintain quality and share knowledge",
                "Troubleshoot and resolve production issues with a focus on reliability",
                "Contribute to architectural decisions and technical design discussions",
                "Mentor junior team members and support team growth",
                "Continuously improve development processes, tooling, and performance",
            ],
            "kpis": [
                "Code quality: maintain test coverage above 80% on owned services",
                "Features delivered within sprint commitments consistently",
                "Mean time to recovery (MTTR) for production incidents",
                "Code review turnaround within 24-hour SLA",
                "One technical learning objective completed per quarter",
            ],
            "qualifications_template": [
                "Bachelor's degree in Computer Science, Engineering, or equivalent experience",
                "{exp} years of professional software development experience",
                "Strong proficiency in relevant programming languages and frameworks",
                "Experience with agile development methodologies",
                "Strong communication and collaboration skills",
            ],
            "sal_range": (80000, 170000),
            "summary_suffix": "building reliable, high-quality software that scales.",
        },
    }

    # Detect domain
    detected_domain = "engineering_tech"  # default
    for domain, cfg in DOMAIN_CONFIG.items():
        if domain == "engineering_tech":
            continue  # check specific domains first
        for kw in cfg["keywords"]:
            if kw in prompt_lower:
                detected_domain = domain
                break
        if detected_domain != "engineering_tech":
            break

    # If no specific domain matched, check tech keywords
    if detected_domain == "engineering_tech":
        tech_cfg = DOMAIN_CONFIG["engineering_tech"]
        if not any(kw in prompt_lower for kw in tech_cfg["keywords"]):
            # Truly unknown domain — use generic professional template
            detected_domain = "_generic"
            DOMAIN_CONFIG["_generic"] = {
                "department": "General",
                "skills": ["Relevant Domain Expertise", "Communication", "Problem Solving",
                           "Attention to Detail", "Stakeholder Management"],
                "nice_to_have": ["Industry Certification", "Project Management", "Data Analysis", "Leadership"],
                "common_skills": ["Communication", "Teamwork", "Adaptability", "Time Management"],
                "responsibilities": [
                    f"Perform core {title} responsibilities to a high standard of quality",
                    "Collaborate with internal teams and external stakeholders to achieve objectives",
                    "Maintain accurate records, reports, and documentation",
                    "Adhere to organisational policies, procedures, and compliance requirements",
                    "Identify opportunities for improvement and contribute to team initiatives",
                    "Participate in training, development, and performance review cycles",
                    "Support leadership with reporting, planning, and project coordination",
                    "Build and maintain professional relationships across the organisation",
                ],
                "kpis": [
                    "Key performance targets met or exceeded each quarter",
                    "Quality standards maintained with minimal error rate",
                    "Stakeholder satisfaction scores above benchmark",
                    "Projects and tasks completed within agreed timelines",
                    "Continuous professional development goals achieved",
                ],
                "qualifications_template": [
                    "Relevant degree or equivalent professional qualification",
                    "{exp} years of experience in a similar role",
                    "Strong understanding of industry practices and standards",
                    "Excellent communication and interpersonal skills",
                    "Proven ability to work independently and in a team",
                ],
                "sal_range": (45000, 100000),
                "summary_suffix": "contributing expertise and professionalism to deliver outstanding results.",
            }

    cfg = DOMAIN_CONFIG[detected_domain]
    department = cfg["department"]

    # Tech stack refinement for engineering domain
    unique_skills: list[str] = list(cfg["skills"])
    if detected_domain == "engineering_tech":
        tech_stack_map = {
            "java": ["Java", "Spring Boot", "Microservices", "REST APIs", "JUnit"],
            "python": ["Python", "Django/Flask/FastAPI", "REST APIs", "SQL"],
            "javascript": ["JavaScript", "Node.js", "React", "TypeScript"],
            "typescript": ["TypeScript", "Node.js", "React", "Next.js"],
            "react": ["React", "TypeScript", "Redux/Context", "CSS"],
            "node": ["Node.js", "Express", "TypeScript", "REST APIs"],
            "go": ["Go", "gRPC", "REST APIs", "Docker", "Kubernetes"],
            "rust": ["Rust", "Systems Programming", "Performance Optimization"],
            "devops": ["Docker", "Kubernetes", "CI/CD", "Terraform", "AWS/Azure/GCP"],
            "data": ["SQL", "Python", "ETL Pipelines", "Data Warehousing", "Analytics"],
            "ml": ["Python", "TensorFlow/PyTorch", "ML Pipelines", "Statistics"],
            "machine learning": ["Python", "TensorFlow/PyTorch", "ML Pipelines", "Statistics"],
            "selenium": ["Selenium", "TestNG/JUnit", "Test Automation", "Java/Python", "CI/CD"],
            "qa": ["Test Automation", "Selenium/Cypress", "JIRA", "Test Planning", "API Testing"],
            "automation": ["Test Automation", "Selenium/Playwright", "CI/CD", "Scripting"],
            "frontend": ["React", "TypeScript", "HTML/CSS", "Responsive Design"],
            "backend": ["Node.js/Python/Java", "REST APIs", "Databases", "Microservices"],
            "fullstack": ["React", "Node.js", "TypeScript", "SQL", "REST APIs"],
            "full stack": ["React", "Node.js", "TypeScript", "SQL", "REST APIs"],
            "cloud": ["AWS/Azure/GCP", "Docker", "Kubernetes", "Terraform", "CI/CD"],
            "ios": ["Swift", "SwiftUI", "UIKit", "Xcode"],
            "android": ["Kotlin", "Jetpack Compose", "Android SDK"],
            "mobile": ["React Native/Flutter", "Mobile Architecture", "REST APIs"],
        }
        detected: list[str] = []
        for kw, skills in tech_stack_map.items():
            if kw in prompt_lower:
                detected.extend(skills)
        if detected:
            seen: set[str] = set()
            unique_skills = []
            for s in detected:
                if s not in seen:
                    seen.add(s)
                    unique_skills.append(s)

    # Enrich department from RAG
    if similar_jds:
        for jd in similar_jds:
            if jd.get("department"):
                department = jd["department"]
                break

    # Salary range
    sal_min, sal_max = cfg["sal_range"]
    seniority_multipliers = {
        "Intern": 0.45, "Entry": 0.6, "Junior": 0.7,
        "Mid-Level": 1.0, "Senior": 1.35, "Lead": 1.55,
        "Staff": 1.75, "Principal": 2.0,
    }
    mult = seniority_multipliers.get(seniority, 1.0)
    sal_min = int(sal_min * mult)
    sal_max = int(sal_max * mult)

    exp_years = "5+" if seniority in ("Senior", "Lead", "Staff", "Principal") else "2-4"

    qualifications = [
        q.replace("{exp}", exp_years).replace("{domain}", title)
        for q in cfg["qualifications_template"]
    ]

    responsibilities = [
        r.replace("{role}", title) for r in cfg["responsibilities"]
    ]

    return JDSection(
        title=title,
        summary=(
            f"We are looking for a {seniority} {title} to join our {department} team. "
            f"The ideal candidate will bring expertise in {', '.join(unique_skills[:3])} "
            f"and a commitment to {cfg['summary_suffix']}"
        ),
        responsibilities=responsibilities,
        requiredSkills=unique_skills[:6] + [s for s in cfg["common_skills"] if s not in unique_skills][:2],
        niceToHaveSkills=cfg["nice_to_have"][:4],
        salaryBand={"min": sal_min, "max": sal_max, "currency": "USD"},
        kpis=cfg["kpis"],
        qualifications=qualifications,
        employmentType="full-time",
        location="Remote / Hybrid",
        department=department,
    )


# ──────────── Endpoints ────────────


@router.post("/generate", response_model=JDSection)
async def generate_jd(req: GenerateRequest):
    """Generate a job description from a natural-language prompt.
    Uses RAG (existing JDs) + LLM API when available, falls back to templates."""

    # Step 1: RAG — fetch similar existing JDs for context
    similar_jds = fetch_similar_jds(req.prompt, req.companyId)
    logger.info(f"RAG retrieved {len(similar_jds)} similar JDs for prompt: {req.prompt[:60]}")

    # Step 2: Generate via LLM (with fallback)
    if LLM_API_KEY:
        result = await generate_with_llm(req.prompt, similar_jds)
    else:
        logger.info("No LLM_API_KEY configured, using template fallback")
        result = generate_fallback(req.prompt, similar_jds)

    return result


@router.post("/refine", response_model=JDSection)
async def refine_jd(req: dict):
    """Refine an existing JD based on feedback.
    Accepts the current JD + refinement instructions."""
    current_jd = req.get("currentJd", {})
    instructions = req.get("instructions", "")

    if not instructions:
        raise HTTPException(status_code=400, detail="instructions are required")

    similar_jds = fetch_similar_jds(instructions)

    if LLM_API_KEY:
        system_prompt = build_system_prompt(similar_jds)
        system_prompt += f"\n\nCurrent JD to refine:\n{json.dumps(current_jd, indent=2)}"

        try:
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    LLM_API_URL,
                    headers={
                        "Authorization": f"Bearer {LLM_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": LLM_MODEL,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": f"Refine this job description: {instructions}"},
                        ],
                        "temperature": 0.7,
                        "max_tokens": 2000,
                    },
                )

                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"].strip()
                    if content.startswith("```"):
                        content = content.split("\n", 1)[1] if "\n" in content else content[3:]
                    if content.endswith("```"):
                        content = content[:-3]
                    content = content.strip()
                    if content.startswith("json"):
                        content = content[4:].strip()
                    parsed = json.loads(content)
                    return JDSection(**parsed)
        except Exception:
            logger.exception("Refine via LLM failed")

    # Fallback: return current JD as-is (frontend can still edit)
    try:
        return JDSection(**current_jd)
    except Exception:
        return generate_fallback(instructions, similar_jds)
