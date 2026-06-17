-- Migration 38: Job Prompt Categories
-- Stores categories + example prompts shown on the Create Job (AI) page
-- Configurable from Admin → Settings → Job Categories

CREATE TABLE IF NOT EXISTS job_prompt_categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(100)  NOT NULL,          -- e.g. "IT & Software"
  slug        VARCHAR(50)   NOT NULL UNIQUE,   -- e.g. "it-software"
  icon        VARCHAR(10)   NOT NULL DEFAULT '💼', -- emoji
  prompts     JSONB         NOT NULL DEFAULT '[]',  -- array of prompt strings
  is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
  sort_order  INT           NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_prompt_categories_active ON job_prompt_categories (is_active, sort_order);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION trg_job_prompt_categories_ts()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;
DROP TRIGGER IF EXISTS trg_job_prompt_categories_ts ON job_prompt_categories;
CREATE TRIGGER trg_job_prompt_categories_ts
  BEFORE UPDATE ON job_prompt_categories
  FOR EACH ROW EXECUTE FUNCTION trg_job_prompt_categories_ts();

-- Seed default categories
INSERT INTO job_prompt_categories (name, slug, icon, sort_order, prompts) VALUES

('IT & Software', 'it-software', '💻', 0, '[
  "Senior Java Developer with microservices",
  "React Frontend Engineer",
  "DevOps Engineer with Kubernetes",
  "Data Scientist with ML experience",
  "Full Stack Node.js + React Developer",
  "Cloud Architect AWS/GCP",
  "Mobile Developer Flutter/React Native",
  "QA Automation Engineer Selenium"
]'),

('Healthcare', 'healthcare', '🏥', 1, '[
  "General Physician for outpatient clinic",
  "ICU Nurse with critical care experience",
  "Cardiologist with echocardiography skills",
  "Physiotherapist for orthopedic rehabilitation",
  "Pharmacist for hospital pharmacy",
  "Medical Lab Technician MLT",
  "Pediatrician for multispecialty hospital",
  "Radiology Technician CT/MRI"
]'),

('Engineering', 'engineering', '⚙️', 2, '[
  "Mechanical Engineer for manufacturing plant",
  "Civil Engineer for infrastructure projects",
  "Electrical Engineer for power systems",
  "Chemical Engineer for process industry",
  "Structural Engineer for high-rise buildings",
  "Automation Engineer PLC/SCADA",
  "Quality Engineer for automotive",
  "Project Engineer EPC contracts"
]'),

('Finance & Accounting', 'finance', '💰', 3, '[
  "Chartered Accountant with audit experience",
  "Financial Analyst for investment banking",
  "Tax Manager GST and Income Tax",
  "CFO for Series B startup",
  "Credit Risk Analyst for NBFC",
  "Treasury Manager for MNC",
  "Cost Accountant for manufacturing",
  "Internal Auditor for BFSI sector"
]'),

('Sales & Marketing', 'sales-marketing', '📈', 4, '[
  "B2B Sales Manager for SaaS product",
  "Digital Marketing Manager with SEO/SEM",
  "Brand Manager for FMCG company",
  "Business Development Executive",
  "Growth Hacker for early-stage startup",
  "Key Account Manager for enterprise clients",
  "Performance Marketing Specialist",
  "Product Marketing Manager"
]'),

('Operations & Logistics', 'operations', '🚚', 5, '[
  "Operations Manager for e-commerce fulfillment",
  "Supply Chain Manager with SAP experience",
  "Warehouse Manager for 3PL company",
  "Logistics Coordinator for import/export",
  "Procurement Manager for manufacturing",
  "Fleet Manager for last-mile delivery",
  "Production Manager for FMCG",
  "Quality Assurance Manager ISO 9001"
]'),

('Human Resources', 'hr', '👥', 6, '[
  "HR Business Partner for tech company",
  "Talent Acquisition Manager",
  "Learning & Development Manager",
  "HR Operations Manager with HRIS",
  "Compensation & Benefits Specialist",
  "Organizational Development Consultant",
  "Payroll Manager for 1000+ employees",
  "Employee Relations Manager"
]'),

('Design & Creative', 'design', '🎨', 7, '[
  "UI/UX Designer for mobile apps",
  "Product Designer with Figma expertise",
  "Graphic Designer for brand identity",
  "Motion Designer After Effects",
  "UX Researcher for enterprise software",
  "Creative Director for advertising agency",
  "3D Visualization Artist for architecture",
  "Video Editor for social media content"
]')

ON CONFLICT (slug) DO NOTHING;
