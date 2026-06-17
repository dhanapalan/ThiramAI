/**
 * Seed Healthcare Jobs — runs against live API (localhost:4000)
 * Creates 20 healthcare positions across Doctors, Nursing, and Allied Health
 */

const BASE = "http://localhost:4000/api";
const TEST_KEY = "api-test-bypass-key-dev";

const JOBS = [
  // ── Doctors / Physicians ──────────────────────────────────────────────────
  {
    title: "General Physician",
    department: "General Medicine",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking an experienced General Physician to provide comprehensive primary healthcare services to patients of all ages. You will diagnose and treat a broad range of medical conditions, coordinate specialist referrals, and promote preventive care.",
    responsibilities: [
      "Conduct thorough clinical assessments and physical examinations",
      "Diagnose and manage acute and chronic medical conditions",
      "Prescribe and monitor medication treatments",
      "Order and interpret diagnostic tests (blood work, imaging, ECG)",
      "Provide preventive care counselling and health education",
      "Coordinate referrals to specialists as required",
      "Maintain accurate and up-to-date patient medical records",
      "Participate in on-call duties and emergency consultations",
    ],
    requiredSkills: ["MBBS", "Clinical Diagnosis", "Patient Management", "EMR/EHR Systems", "BLS/ACLS Certified"],
    niceToHaveSkills: ["MD in Internal Medicine", "Telemedicine Experience", "Multilingual"],
    qualifications: [
      "MBBS degree from a recognized medical institution",
      "Valid medical license / registration with the Medical Council",
      "Minimum 2 years of clinical experience",
      "BLS and ACLS certification",
    ],
    kpis: [
      "Patient satisfaction score > 90%",
      "Accurate diagnosis rate",
      "Timely documentation within 24 hours",
      "Reduction in unnecessary specialist referrals",
    ],
    salaryBand: { min: 80000, max: 130000, currency: "INR" },
  },
  {
    title: "Cardiologist",
    department: "Cardiology",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are looking for a skilled Cardiologist to diagnose and treat diseases and conditions of the heart and blood vessels. You will perform advanced cardiac procedures, interpret diagnostic studies, and manage both inpatient and outpatient cardiology cases.",
    responsibilities: [
      "Evaluate, diagnose, and treat patients with cardiac and vascular conditions",
      "Perform and interpret ECGs, echocardiograms, stress tests, and Holter monitors",
      "Conduct invasive and non-invasive cardiac procedures",
      "Manage patients with heart failure, arrhythmias, coronary artery disease, and hypertension",
      "Collaborate with cardiac surgery, ICU, and general medicine teams",
      "Participate in cardiac catheterization lab procedures",
      "Educate patients on lifestyle modifications and cardiac rehabilitation",
      "Stay current with cardiology research and advancements",
    ],
    requiredSkills: ["MD/DM Cardiology", "Echocardiography", "ECG Interpretation", "Cardiac Catheterization", "ACLS"],
    niceToHaveSkills: ["Interventional Cardiology", "Electrophysiology", "Heart Failure Management"],
    qualifications: [
      "MBBS + MD/DNB in Internal Medicine + DM/DNB in Cardiology",
      "Valid cardiology specialist registration",
      "Minimum 3 years post-DM/DNB experience",
      "Fellowship in interventional cardiology preferred",
    ],
    kpis: [
      "Door-to-balloon time for STEMI < 90 minutes",
      "Procedure success rate > 98%",
      "Patient readmission rate < 10%",
      "Complete catheter lab reporting within 24 hours",
    ],
    salaryBand: { min: 150000, max: 300000, currency: "INR" },
  },
  {
    title: "Neurologist",
    department: "Neurology",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking a Neurologist to diagnose and treat disorders of the nervous system including the brain, spinal cord, and peripheral nerves. You will manage complex neurological conditions and work collaboratively with multidisciplinary teams.",
    responsibilities: [
      "Diagnose and manage neurological disorders including stroke, epilepsy, Parkinson's, MS, and dementia",
      "Perform and interpret EEGs, EMGs, nerve conduction studies, and LP",
      "Manage inpatient neurological emergencies (stroke, status epilepticus, meningitis)",
      "Conduct outpatient neurology consultations and follow-ups",
      "Review and interpret neuroimaging (MRI, CT) in collaboration with radiology",
      "Develop individualized patient treatment plans",
      "Participate in neurology research and clinical trials",
    ],
    requiredSkills: ["DM/DNB Neurology", "EEG Interpretation", "Stroke Management", "Neuroimaging Review", "ACLS"],
    niceToHaveSkills: ["Movement Disorder Specialization", "Neuro-oncology", "Deep Brain Stimulation"],
    qualifications: [
      "MBBS + MD Internal Medicine + DM/DNB Neurology",
      "Valid specialist neurology registration",
      "Minimum 2 years post-DM experience",
    ],
    kpis: [
      "Stroke thrombolysis rate within treatment window",
      "Patient functional outcome scores (mRS at 90 days)",
      "Outpatient wait time < 48 hours for urgent referrals",
      "Seizure-free rate for epilepsy patients on treatment",
    ],
    salaryBand: { min: 140000, max: 280000, currency: "INR" },
  },
  {
    title: "Orthopedic Surgeon",
    department: "Orthopedics",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are hiring an Orthopedic Surgeon to diagnose and perform surgical and non-surgical treatment of musculoskeletal injuries and diseases. You will handle a range of cases from trauma to elective joint replacements.",
    responsibilities: [
      "Perform orthopedic surgeries including joint replacement, arthroscopy, spinal procedures, and trauma fixation",
      "Conduct pre-operative assessments and post-operative follow-up care",
      "Manage fractures, sports injuries, degenerative joint diseases, and bone tumors",
      "Read and interpret X-rays, MRI, and CT scans",
      "Collaborate with physiotherapists, anesthesiologists, and ICU teams",
      "Provide outpatient orthopedic consultations",
      "Maintain surgical logs and operative reports",
    ],
    requiredSkills: ["MS/DNB Orthopedics", "Joint Replacement Surgery", "Arthroscopy", "Trauma Surgery", "C-ARM Imaging"],
    niceToHaveSkills: ["Spine Surgery Fellowship", "Sports Medicine", "Robotic Surgery Experience"],
    qualifications: [
      "MBBS + MS/DNB in Orthopedics",
      "Valid surgical registration",
      "Minimum 3 years post-MS surgical experience",
      "Fellowship in joint replacement or spine preferred",
    ],
    kpis: [
      "Surgical site infection rate < 1%",
      "Implant survival rate > 95% at 5 years",
      "Patient-reported outcome scores (Oxford/Harris Hip Score)",
      "Average length of stay post-joint replacement",
    ],
    salaryBand: { min: 160000, max: 350000, currency: "INR" },
  },
  {
    title: "Pediatrician",
    department: "Pediatrics",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are looking for a compassionate Pediatrician to provide medical care to infants, children, and adolescents. You will monitor growth and development, manage childhood illnesses, and counsel families on health and wellness.",
    responsibilities: [
      "Perform well-child examinations and developmental assessments",
      "Diagnose and treat acute and chronic childhood illnesses",
      "Administer and track vaccination schedules",
      "Manage neonatal care and NICU patients (if applicable)",
      "Counsel parents on nutrition, growth, and child development",
      "Manage childhood emergencies including febrile seizures, respiratory distress, and dehydration",
      "Coordinate with pediatric subspecialists for complex cases",
    ],
    requiredSkills: ["MD/DNB Pediatrics", "Neonatal Resuscitation (NRP)", "PALS", "Growth Assessment", "Vaccination Protocols"],
    niceToHaveSkills: ["Pediatric Emergency Medicine", "NICU Experience", "Developmental Pediatrics"],
    qualifications: [
      "MBBS + MD/DNB in Pediatrics",
      "Valid pediatric specialist registration",
      "NRP and PALS certification",
      "Minimum 2 years post-MD experience",
    ],
    kpis: [
      "Vaccination coverage rate > 95%",
      "Childhood malnutrition detection rate",
      "Patient and parent satisfaction score > 92%",
      "Timely documentation of growth milestones",
    ],
    salaryBand: { min: 90000, max: 180000, currency: "INR" },
  },
  {
    title: "Radiologist",
    department: "Radiology & Imaging",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking a Radiologist to interpret medical imaging studies and provide diagnostic reports that guide clinical decision-making across all departments. You will work with a state-of-the-art imaging suite.",
    responsibilities: [
      "Interpret and report on X-rays, CT scans, MRIs, ultrasounds, and nuclear medicine studies",
      "Perform image-guided procedures (biopsies, drains, interventional radiology)",
      "Provide real-time consultation to clinicians on imaging findings",
      "Ensure quality and radiation safety protocols are followed",
      "Mentor radiology residents and technicians",
      "Maintain turnaround time SLAs for routine and urgent reports",
      "Participate in multidisciplinary tumor boards",
    ],
    requiredSkills: ["MD/DNB Radiodiagnosis", "CT/MRI Reporting", "Ultrasound", "PACS Systems", "Interventional Radiology"],
    niceToHaveSkills: ["Neuroradiology", "Musculoskeletal Radiology", "Breast Imaging/Mammography"],
    qualifications: [
      "MBBS + MD/DNB in Radiodiagnosis",
      "Valid radiology specialist registration",
      "Minimum 2 years post-MD reporting experience",
    ],
    kpis: [
      "Report turnaround time: routine < 24 hrs, urgent < 1 hr",
      "Report accuracy and critical finding communication rate",
      "Discordance rate with biopsy/clinical outcomes < 2%",
      "Peer review score",
    ],
    salaryBand: { min: 120000, max: 250000, currency: "INR" },
  },
  {
    title: "Psychiatrist",
    department: "Psychiatry & Mental Health",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are hiring a Psychiatrist to provide comprehensive mental health assessment and treatment to patients with psychiatric disorders. You will work in both inpatient and outpatient settings and collaborate with psychologists, social workers, and other clinicians.",
    responsibilities: [
      "Assess, diagnose, and treat patients with mental health disorders (depression, anxiety, schizophrenia, bipolar, PTSD)",
      "Prescribe and monitor psychotropic medications",
      "Conduct psychiatric evaluations for inpatient and outpatient referrals",
      "Provide psychotherapy and CBT where appropriate",
      "Manage psychiatric emergencies and crisis intervention",
      "Collaborate with multidisciplinary mental health team",
      "Maintain detailed psychiatric records and care plans",
      "Educate patients and families on mental health and treatment adherence",
    ],
    requiredSkills: ["MD/DNB Psychiatry", "Psychopharmacology", "CBT", "Crisis Intervention", "Mental Status Examination"],
    niceToHaveSkills: ["Addiction Psychiatry", "Child & Adolescent Psychiatry", "Electroconvulsive Therapy (ECT)"],
    qualifications: [
      "MBBS + MD/DNB in Psychiatry",
      "Valid psychiatry specialist registration",
      "Minimum 2 years post-MD experience",
    ],
    kpis: [
      "Patient relapse rate within 12 months",
      "Medication adherence rate > 85%",
      "Patient GAF score improvement",
      "Emergency psychiatric consultation response time < 30 minutes",
    ],
    salaryBand: { min: 100000, max: 200000, currency: "INR" },
  },

  // ── Nursing ───────────────────────────────────────────────────────────────
  {
    title: "Staff Nurse",
    department: "Nursing",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are looking for dedicated Staff Nurses to deliver high-quality patient care across general wards. You will work as part of a multidisciplinary healthcare team, ensuring patient safety, comfort, and recovery.",
    responsibilities: [
      "Administer medications, IV fluids, and treatments as prescribed",
      "Monitor and record patient vitals and clinical observations",
      "Assist physicians during rounds and procedures",
      "Maintain accurate nursing documentation and care plans",
      "Educate patients and families on post-discharge care",
      "Ensure infection control and hygiene protocols are followed",
      "Respond promptly to patient deterioration and emergencies",
    ],
    requiredSkills: ["B.Sc Nursing / GNM", "IV Cannulation", "Medication Administration", "Vital Signs Monitoring", "EMR Documentation"],
    niceToHaveSkills: ["Wound Care Certification", "ACLS/BLS", "Palliative Care Experience"],
    qualifications: [
      "B.Sc Nursing or GNM from a recognized institution",
      "Valid nursing registration with State Nursing Council",
      "Minimum 1 year clinical experience preferred",
      "BLS certification",
    ],
    kpis: [
      "Medication error rate < 0.1%",
      "Patient satisfaction score > 90%",
      "Pressure ulcer incidence rate",
      "Fall prevention rate",
    ],
    salaryBand: { min: 25000, max: 50000, currency: "INR" },
  },
  {
    title: "ICU Nurse",
    department: "Intensive Care Unit (ICU)",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking experienced ICU Nurses to provide critical care to patients with life-threatening conditions. You will monitor complex patients on ventilators, hemodynamic support, and multiple infusions in our state-of-the-art ICU.",
    responsibilities: [
      "Provide 1:1 or 1:2 intensive nursing care to critically ill patients",
      "Monitor and manage patients on mechanical ventilation",
      "Operate and troubleshoot ICU equipment (ventilators, infusion pumps, cardiac monitors)",
      "Assist with invasive procedures (central lines, arterial lines, intubation)",
      "Manage vasopressors, sedation, and analgesia infusions",
      "Perform rapid assessment and respond to hemodynamic instability",
      "Communicate clearly with intensivists and multidisciplinary ICU team",
      "Document all ICU care accurately in real-time",
    ],
    requiredSkills: ["B.Sc Nursing", "Critical Care Nursing", "Ventilator Management", "Hemodynamic Monitoring", "ACLS/BLS"],
    niceToHaveSkills: ["CCRN Certification", "CRRT/CVVHD Experience", "Intra-Aortic Balloon Pump (IABP)"],
    qualifications: [
      "B.Sc Nursing from recognized institution",
      "Valid nursing registration",
      "Minimum 2 years ICU/CCU experience",
      "ACLS and BLS certification mandatory",
    ],
    kpis: [
      "VAP (ventilator-associated pneumonia) bundle compliance",
      "CLABSI (central line infection) rate",
      "Patient safety incident rate",
      "Response time to deterioration alarms < 2 minutes",
    ],
    salaryBand: { min: 35000, max: 70000, currency: "INR" },
  },
  {
    title: "Registered Nurse (RN)",
    department: "Nursing",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are hiring Registered Nurses (RN) to join our nursing team across medical, surgical, and specialty wards. You will deliver evidence-based nursing care, coordinate with the care team, and serve as a patient advocate.",
    responsibilities: [
      "Perform comprehensive nursing assessments and develop individualized care plans",
      "Administer prescribed medications and treatments safely",
      "Coordinate patient care across shifts and with the multidisciplinary team",
      "Educate patients and families on health conditions and self-care",
      "Supervise junior nurses and nursing assistants",
      "Maintain compliance with infection control, patient safety, and documentation standards",
      "Participate in quality improvement and patient safety initiatives",
    ],
    requiredSkills: ["B.Sc Nursing / P.B.B.Sc", "Clinical Assessment", "Care Planning", "IV Therapy", "BLS Certified"],
    niceToHaveSkills: ["Post-Basic Specialty Certification", "Charge Nurse Experience", "Quality Improvement (QI) Projects"],
    qualifications: [
      "B.Sc Nursing or Post-Basic B.Sc Nursing",
      "Valid RN registration with State/National Nursing Council",
      "Minimum 2 years clinical experience",
      "BLS certification",
    ],
    kpis: [
      "Care plan completion rate > 98%",
      "Patient satisfaction (HCAHPS/Press Ganey scores)",
      "Nursing-sensitive outcome indicators",
      "Documentation audit score > 95%",
    ],
    salaryBand: { min: 30000, max: 60000, currency: "INR" },
  },
  {
    title: "Nurse Practitioner (NP)",
    department: "Advanced Practice Nursing",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are looking for a Nurse Practitioner (NP) to function as an advanced practice clinician, providing diagnosis, treatment, and management of patients with a high level of autonomy. You will work collaboratively with physicians and other healthcare providers.",
    responsibilities: [
      "Perform independent patient assessments, diagnoses, and treatment planning",
      "Prescribe medications and order/interpret diagnostic tests",
      "Manage chronic disease patients (diabetes, hypertension, COPD, heart failure)",
      "Provide preventive care, health screenings, and wellness counseling",
      "Perform minor procedures within scope of practice",
      "Serve as a clinical resource and mentor to junior nursing staff",
      "Participate in quality, research, and protocol development",
    ],
    requiredSkills: ["M.Sc Nursing / NP Certification", "Advanced Assessment", "Prescribing Authority", "Chronic Disease Management", "ACLS/BLS"],
    niceToHaveSkills: ["Family Nurse Practitioner (FNP)", "Acute Care NP", "Telehealth Experience"],
    qualifications: [
      "M.Sc Nursing with advanced practice certification",
      "Valid NP license/registration",
      "Minimum 5 years clinical nursing experience",
      "Board certification as NP preferred",
    ],
    kpis: [
      "Patient outcomes comparable to physician-managed panels",
      "Patient satisfaction score > 92%",
      "Chronic disease management adherence rates",
      "Reduction in unnecessary ED visits for NP-managed patients",
    ],
    salaryBand: { min: 60000, max: 120000, currency: "INR" },
  },
  {
    title: "Surgical Nurse",
    department: "Operation Theatre (OT)",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking an experienced Surgical Nurse (Scrub/Circulating) to assist surgical teams in the operation theatre. You will ensure a sterile environment, anticipate surgeon needs, and maintain patient safety throughout surgical procedures.",
    responsibilities: [
      "Scrub and circulate for a wide range of surgical procedures",
      "Prepare and maintain sterile field and surgical instruments",
      "Perform surgical counts (instruments, sponges, needles) before, during, and after procedures",
      "Monitor patient positioning, temperature, and safety intraoperatively",
      "Anticipate surgeon requirements and pass instruments efficiently",
      "Assist anesthesia team during induction and reversal",
      "Document intraoperative care and implant records",
      "Manage OT equipment maintenance and stock",
    ],
    requiredSkills: ["B.Sc Nursing", "Scrub/Circulating Technique", "Sterile Field Management", "Surgical Instrument Knowledge", "BLS/ACLS"],
    niceToHaveSkills: ["OT Specialization Certificate", "Robotic Surgery Assistance", "Laparoscopy Experience"],
    qualifications: [
      "B.Sc Nursing from recognized institution",
      "Valid nursing registration",
      "Minimum 2 years OT experience",
      "BLS certification mandatory",
    ],
    kpis: [
      "Retained surgical item (RSI) incidents: zero tolerance",
      "OT turnover time",
      "Sterility breach incidents: zero",
      "Surgeon satisfaction score",
    ],
    salaryBand: { min: 32000, max: 65000, currency: "INR" },
  },

  // ── Allied Health Professionals ───────────────────────────────────────────
  {
    title: "Physiotherapist",
    department: "Physiotherapy & Rehabilitation",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are hiring a Physiotherapist to assess, diagnose, and treat patients with physical impairments, movement disorders, and post-surgical rehabilitation needs. You will design individualized therapy programs to restore function and improve quality of life.",
    responsibilities: [
      "Assess patients with musculoskeletal, neurological, cardiopulmonary, and sports injuries",
      "Design and implement individualized physiotherapy treatment plans",
      "Administer manual therapy, therapeutic exercises, electrotherapy, and hydrotherapy",
      "Provide ICU physiotherapy and chest physiotherapy",
      "Monitor and document patient progress and outcome measures",
      "Educate patients on home exercise programs and injury prevention",
      "Collaborate with orthopedic surgeons, neurologists, and OT",
    ],
    requiredSkills: ["BPT/MPT", "Manual Therapy", "Electrotherapy", "Neurological Rehabilitation", "Musculoskeletal Assessment"],
    niceToHaveSkills: ["Sports Physiotherapy", "Dry Needling", "Pilates/Yoga Integration", "Pediatric Physiotherapy"],
    qualifications: [
      "BPT or MPT from recognized institution",
      "Valid physiotherapy council registration",
      "Minimum 1 year clinical experience",
    ],
    kpis: [
      "Patient functional outcome improvement (FIM/Barthel Index)",
      "Length of rehabilitation stay",
      "Patient goal achievement rate",
      "Patient satisfaction score > 90%",
    ],
    salaryBand: { min: 25000, max: 60000, currency: "INR" },
  },
  {
    title: "Occupational Therapist",
    department: "Occupational Therapy",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking an Occupational Therapist to help patients regain independence in daily activities following illness, injury, or disability. You will focus on functional rehabilitation, adaptive equipment, and return-to-work/life planning.",
    responsibilities: [
      "Assess patients' functional abilities in ADL (Activities of Daily Living), work, and leisure",
      "Develop and implement individualized OT treatment plans",
      "Train patients in adaptive techniques and assistive devices",
      "Conduct cognitive, perceptual, and sensory assessments",
      "Provide pediatric OT for developmental delays and sensory processing disorders",
      "Collaborate with physiotherapists, speech therapists, and social workers",
      "Document patient progress using standardized outcome measures",
      "Conduct home visits and workplace assessments for return-to-function planning",
    ],
    requiredSkills: ["BOT/MOT", "ADL Training", "Splinting/Orthotics", "Cognitive Rehabilitation", "Assistive Technology"],
    niceToHaveSkills: ["Pediatric Sensory Integration", "Hand Therapy", "Vocational Rehabilitation", "Low Vision Rehabilitation"],
    qualifications: [
      "BOT or MOT from recognized institution",
      "Valid OT council registration",
      "Minimum 1 year clinical experience",
    ],
    kpis: [
      "ADL independence score improvement (FIM/Barthel)",
      "Return-to-work success rate",
      "Patient and caregiver satisfaction score > 90%",
      "Goal attainment scaling (GAS) scores",
    ],
    salaryBand: { min: 25000, max: 55000, currency: "INR" },
  },
  {
    title: "Pharmacist",
    department: "Pharmacy",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are looking for a licensed Pharmacist to manage dispensing operations, ensure medication safety, and provide clinical pharmacy services. You will work closely with physicians and nurses to optimize patient pharmacotherapy.",
    responsibilities: [
      "Dispense medications accurately per physician prescriptions",
      "Review prescriptions for drug interactions, contraindications, and dosing errors",
      "Provide clinical pharmacy consultation to medical and nursing teams",
      "Counsel patients on medication use, side effects, and adherence",
      "Manage pharmacy inventory, procurement, and expiry control",
      "Participate in antimicrobial stewardship and formulary management",
      "Maintain compliance with drug regulations and controlled substance laws",
      "Support pharmacovigilance and adverse drug reaction reporting",
    ],
    requiredSkills: ["B.Pharm / Pharm.D", "Drug Interaction Checking", "Pharmacy Software (HIS/PIS)", "Controlled Substance Management", "Clinical Pharmacy"],
    niceToHaveSkills: ["M.Pharm", "Clinical Pharmacokinetics", "Oncology Pharmacy", "Anticoagulation Management"],
    qualifications: [
      "B.Pharm or Pharm.D from recognized institution",
      "Valid pharmacy council registration/license",
      "Minimum 2 years hospital pharmacy experience",
    ],
    kpis: [
      "Dispensing error rate < 0.01%",
      "Prescription turnaround time < 30 minutes",
      "Drug-drug interaction interception rate",
      "Inventory shrinkage < 0.5%",
    ],
    salaryBand: { min: 25000, max: 60000, currency: "INR" },
  },
  {
    title: "Medical Lab Technician (MLT)",
    department: "Laboratory & Diagnostics",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are hiring a Medical Lab Technician (MLT) to perform laboratory tests and analyze samples to support clinical diagnosis and treatment. You will ensure accuracy, quality, and timely reporting across hematology, biochemistry, microbiology, and other lab sections.",
    responsibilities: [
      "Collect, process, and analyze blood, urine, tissue, and other biological specimens",
      "Perform routine and specialized lab tests (CBC, LFT, RFT, cultures, coagulation)",
      "Operate and maintain lab analyzers and equipment",
      "Ensure quality control procedures are followed",
      "Report critical values to clinicians immediately",
      "Maintain lab records and maintain LIMS documentation",
      "Comply with biohazard safety and infection control protocols",
      "Assist in training and mentoring junior lab staff",
    ],
    requiredSkills: ["DMLT/BMLT", "Hematology Analyzer Operation", "Biochemistry Testing", "Microbiology Culture Techniques", "LIMS Software"],
    niceToHaveSkills: ["NABL Lab Experience", "Molecular Diagnostics (PCR)", "Blood Bank Experience", "Histopathology"],
    qualifications: [
      "DMLT or BMLT from recognized institution",
      "Valid MLT registration",
      "Minimum 1 year lab experience",
    ],
    kpis: [
      "Report turnaround time (routine < 6 hrs, urgent < 1 hr)",
      "Lab error rate (pre-analytical, analytical, post-analytical) < 0.1%",
      "Quality control pass rate > 99%",
      "Critical value communication compliance 100%",
    ],
    salaryBand: { min: 20000, max: 45000, currency: "INR" },
  },
  {
    title: "Radiology Technician",
    department: "Radiology & Imaging",
    location: "On-site",
    employmentType: "full-time",
    summary:
      "We are seeking a Radiology Technician to operate imaging equipment and produce high-quality diagnostic images under the supervision of Radiologists. You will ensure patient safety, comfort, and regulatory compliance during all imaging procedures.",
    responsibilities: [
      "Operate X-ray, CT scan, MRI, ultrasound, and fluoroscopy equipment",
      "Position patients correctly to obtain optimal diagnostic images",
      "Apply radiation protection measures for patients and staff",
      "Prepare contrast media and assist with contrast-enhanced studies",
      "Maintain imaging equipment and perform routine QC checks",
      "Archive images in PACS system and ensure RIS documentation",
      "Assist radiologists during interventional procedures",
      "Educate patients on imaging procedures and obtain informed consent",
    ],
    requiredSkills: ["DMRIT/BMRIT", "X-ray & CT Operation", "MRI Safety Protocols", "PACS/RIS Systems", "Radiation Safety"],
    niceToHaveSkills: ["MRI Specialization", "Mammography Certification", "Nuclear Medicine Experience", "Cardiac CT/MRI"],
    qualifications: [
      "DMRIT or BMRIT from recognized institution",
      "Valid radiography registration",
      "Radiation safety certification",
      "Minimum 1 year clinical imaging experience",
    ],
    kpis: [
      "Image rejection/repeat rate < 2%",
      "Patient throughput per shift",
      "Radiation dose optimization compliance",
      "Equipment downtime < 2%",
    ],
    salaryBand: { min: 20000, max: 45000, currency: "INR" },
  },
];

async function createJob(token, job) {
  const res = await fetch(`${BASE}/jobs/from-jd`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "x-test-token": TEST_KEY,
    },
    body: JSON.stringify(job),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function getToken() {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-token": TEST_KEY },
    body: JSON.stringify({ email: "recruiter@acme.com", password: "Recruiter@12345" }),
  });
  const body = await res.json();
  return body.accessToken;
}

async function main() {
  console.log("🏥 Healthcare Jobs Seeder");
  console.log("=".repeat(50));

  const token = await getToken();
  if (!token) {
    console.error("❌ Login failed — is the API gateway running on localhost:4000?");
    process.exit(1);
  }
  console.log("✅ Logged in as recruiter@acme.com\n");

  let created = 0;
  let failed = 0;

  for (const job of JOBS) {
    const { status, body } = await createJob(token, job);
    if (status === 201) {
      console.log(`✅ [${status}] ${job.title}  (id: ${body.id})`);
      created++;
    } else {
      console.log(`❌ [${status}] ${job.title} — ${JSON.stringify(body)}`);
      failed++;
    }
    // Small delay to avoid hammering the server
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log("\n" + "=".repeat(50));
  console.log(`📊 Done: ${created} created, ${failed} failed out of ${JOBS.length} jobs`);
}

main().catch(console.error);
