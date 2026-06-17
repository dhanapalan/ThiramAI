"use client";

import { useEffect, useState, useRef } from "react";
import { candidateApi, ApiError } from "@/lib/api";
import { useCandidateAuth } from "@/lib/auth";

interface Profile {
  id: string;
  email: string;
  phone: string | null;
  first_name: string;
  last_name: string;
  headline: string | null;
  summary: string | null;
  location: string | null;
  linkedin_url: string | null;
  resumes: Resume[];
  skills: Skill[];
  experience: Experience[];
  education: Education[];
  certifications: Certification[];
  parsedProfile: ParsedProfile | null;
}

interface Resume {
  id: string;
  file_url: string;
  is_primary: boolean;
  uploaded_at: string;
}

interface Skill {
  name: string;
  years: number | null;
  source: string;
}

interface Experience {
  id: string;
  company_name: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  description: string | null;
  source: string;
}

interface Education {
  id: string;
  institution: string;
  degree: string | null;
  field_of_study: string | null;
  start_date: string | null;
  end_date: string | null;
  source: string;
}

interface Certification {
  id: string;
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
  credential_url: string | null;
}

interface ParsedProfile {
  summary: string | null;
  years_experience: number | null;
  current_company: string | null;
  current_role: string | null;
}

export default function ProfilePage() {
  const { candidate } = useCandidateAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    headline: "",
    summary: "",
    location: "",
    linkedinUrl: "",
  });

  const load = () => {
    if (!candidate) return;
    setLoading(true);
    candidateApi
      .get<Profile>("/candidate/profile")
      .then((data) => {
        setProfile(data);
        setForm({
          firstName: data.first_name || "",
          lastName: data.last_name || "",
          phone: data.phone || "",
          headline: data.headline || "",
          summary: data.summary || "",
          location: data.location || "",
          linkedinUrl: data.linkedin_url || "",
        });
      })
      .catch(() => setError("Failed to load profile"))
      .finally(() => setLoading(false));
  };

  useEffect(load, [candidate]);

  const handleSave = async () => {
    if (!candidate) return;
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      await candidateApi.patch("/candidate/profile", form);
      setSuccess("Profile updated");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !candidate) return;

    const allowed = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    if (!allowed.includes(file.type)) {
      setError("Only PDF, DOC, and DOCX files are allowed");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("File must be under 10MB");
      return;
    }

    setError("");
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("resume", file);

      const token = localStorage.getItem("candidate_token");
      const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
      const res = await fetch(`${base}/candidate/resumes`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Upload failed");
      }

      setSuccess("Resume uploaded successfully");
      load();
    } catch (err: any) {
      setError(err.message || "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!profile) return <p className="text-sm text-red-500">Could not load profile</p>;

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-xl font-semibold">My Profile</h1>
      <p className="mb-6 text-sm text-gray-500">{profile.email}</p>

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
      )}
      {success && (
        <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-600">{success}</p>
      )}

      {/* Basic Info */}
      <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold text-gray-700">Basic Information</h2>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">First Name</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
              placeholder="First name"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Last Name</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              placeholder="Last name"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Phone</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+1 555 000 0000"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Location</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              placeholder="City, Country"
            />
          </div>
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-gray-500">Headline</label>
          <input
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={form.headline}
            onChange={(e) => setForm({ ...form, headline: e.target.value })}
            placeholder="e.g. Senior Software Engineer"
          />
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-gray-500">LinkedIn URL</label>
          <input
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={form.linkedinUrl}
            onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
            placeholder="https://linkedin.com/in/yourprofile"
          />
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-gray-500">Summary</label>
          <textarea
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            rows={4}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            placeholder="Brief professional summary"
          />
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="mt-4 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save Profile"}
        </button>
      </div>

      {/* Resume Upload */}
      <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-4 text-sm font-semibold text-gray-700">Resumes</h2>

        {profile.resumes && profile.resumes.length > 0 ? (
          <div className="mb-4 space-y-2">
            {profile.resumes.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-700">
                    {r.file_url.split("/").pop()}
                  </span>
                  {r.is_primary && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
                      PRIMARY
                    </span>
                  )}
                </div>
                <span className="text-xs text-gray-400">
                  {new Date(r.uploaded_at).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mb-4 text-sm text-gray-400">No resumes uploaded yet.</p>
        )}

        <div>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.doc,.docx"
            onChange={handleUpload}
            className="hidden"
            title="Upload resume"
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-600 hover:bg-blue-100 disabled:opacity-50"
          >
            {uploading ? "Uploading…" : "+ Upload Resume"}
          </button>
          <p className="mt-2 text-xs text-gray-400">PDF, DOC, or DOCX — max 10MB</p>
        </div>
      </div>

      {/* Skills */}
      {profile.skills && profile.skills.length > 0 && (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold text-gray-700">Skills</h2>
          <div className="flex flex-wrap gap-2">
            {profile.skills.map((s) => (
              <span
                key={s.name}
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  s.source === "parsed"
                    ? "bg-indigo-50 text-indigo-700"
                    : "bg-gray-100 text-gray-700"
                }`}
              >
                {s.name}
                {s.years ? ` (${s.years}y)` : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Experience — extracted from resume */}
      {profile.experience && profile.experience.length > 0 && (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold text-gray-700">Experience</h2>
          <div className="space-y-3">
            {profile.experience.map((e) => (
              <div key={e.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-medium">{e.title}</div>
                    <div className="text-sm text-gray-600">{e.company_name}</div>
                    <div className="mt-0.5 text-xs text-gray-400">
                      {e.start_date
                        ? new Date(e.start_date).toLocaleDateString("en-US", { year: "numeric", month: "short" })
                        : ""}
                      {" — "}
                      {e.end_date
                        ? new Date(e.end_date).toLocaleDateString("en-US", { year: "numeric", month: "short" })
                        : "Present"}
                    </div>
                  </div>
                  {e.source === "parsed" && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-500">
                      Parsed
                    </span>
                  )}
                </div>
                {e.description && (
                  <p className="mt-2 whitespace-pre-wrap text-xs text-gray-500">{e.description}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Education — extracted from resume */}
      {profile.education && profile.education.length > 0 && (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold text-gray-700">Education</h2>
          <div className="space-y-3">
            {profile.education.map((e) => (
              <div key={e.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-medium">
                      {e.degree} {e.field_of_study ? `in ${e.field_of_study}` : ""}
                    </div>
                    <div className="text-sm text-gray-600">{e.institution}</div>
                    <div className="mt-0.5 text-xs text-gray-400">
                      {e.start_date
                        ? new Date(e.start_date).toLocaleDateString("en-US", { year: "numeric", month: "short" })
                        : ""}
                      {" — "}
                      {e.end_date
                        ? new Date(e.end_date).toLocaleDateString("en-US", { year: "numeric", month: "short" })
                        : "Present"}
                    </div>
                  </div>
                  {e.source === "parsed" && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-500">
                      Parsed
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Certifications — extracted from resume */}
      {profile.certifications && profile.certifications.length > 0 && (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold text-gray-700">Certifications</h2>
          <div className="space-y-3">
            {profile.certifications.map((c) => (
              <div key={c.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                <div className="text-sm font-medium">{c.name}</div>
                {c.issuer && <div className="text-sm text-gray-600">Issued by {c.issuer}</div>}
                <div className="mt-0.5 flex items-center gap-3 text-xs text-gray-400">
                  {c.issued_date && (
                    <span>
                      Issued:{" "}
                      {new Date(c.issued_date).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                      })}
                    </span>
                  )}
                  {c.expiry_date && (
                    <span>
                      Expires:{" "}
                      {new Date(c.expiry_date).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                      })}
                    </span>
                  )}
                </div>
                {c.credential_url && (
                  <a
                    href={c.credential_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block text-xs text-blue-600 hover:underline"
                  >
                    View Credential →
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Parsed Profile Intelligence */}
      {profile.parsedProfile && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-6">
          <h2 className="mb-2 text-sm font-semibold text-indigo-700">Resume Intelligence</h2>
          <p className="text-xs text-indigo-500 mb-3">Automatically extracted from your uploaded resume</p>
          <div className="flex flex-wrap gap-4 text-sm text-indigo-800">
            {profile.parsedProfile.years_experience != null && (
              <span>
                <strong>{profile.parsedProfile.years_experience}</strong> years experience
              </span>
            )}
            {profile.parsedProfile.current_role && (
              <span>
                Current role: <strong>{profile.parsedProfile.current_role}</strong>
              </span>
            )}
            {profile.parsedProfile.current_company && (
              <span>
                at <strong>{profile.parsedProfile.current_company}</strong>
              </span>
            )}
          </div>
          {profile.parsedProfile.summary && (
            <p className="mt-2 text-sm text-gray-700">{profile.parsedProfile.summary}</p>
          )}
        </div>
      )}
    </div>
  );
}
