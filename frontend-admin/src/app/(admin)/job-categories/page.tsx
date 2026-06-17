"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

interface JobCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

const BLANK = { name: "", slug: "", icon: "💼", is_active: true, sort_order: 0 };

export default function JobCategoriesPage() {
  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<JobCategory | null>(null);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    api.get<JobCategory[]>("/admin/job-categories")
      .then(setCategories)
      .catch(() => setError("Failed to load categories"))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(BLANK);
    setError(""); setSuccess("");
    setShowForm(true);
  };

  const openEdit = (cat: JobCategory) => {
    setEditing(cat);
    setForm({ name: cat.name, slug: cat.slug, icon: cat.icon, is_active: cat.is_active, sort_order: cat.sort_order });
    setError(""); setSuccess("");
    setShowForm(true);
  };

  const save = async () => {
    setError(""); setSaving(true);
    try {
      if (editing) {
        await api.put(`/admin/job-categories/${editing.id}`, form);
        setSuccess("Category updated.");
      } else {
        await api.post("/admin/job-categories", form);
        setSuccess("Category created.");
      }
      setShowForm(false);
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (cat: JobCategory) => {
    try {
      await api.put(`/admin/job-categories/${cat.id}`, { is_active: !cat.is_active });
      load();
    } catch {
      setError("Failed to update status.");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this category? This cannot be undone.")) return;
    setDeleting(id);
    try {
      await api.delete(`/admin/job-categories/${id}`);
      setSuccess("Category deleted.");
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Delete failed.");
    } finally {
      setDeleting(null);
    }
  };

  const autoSlug = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      {/* Page Header */}
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white bg-gradient-to-r from-white via-gray-200 to-gray-400 bg-clip-text text-transparent">
            Job Stream Types
          </h1>
          <p className="mt-2 text-sm text-gray-400">
            Configure and manage job categories shown to recruiters during job creation.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center justify-center rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-600/20 transition-all hover:bg-violet-700 hover:scale-[1.02] active:scale-[0.98]"
        >
          <span className="mr-1 text-base">+</span> Add Category
        </button>
      </div>

      {error && (
        <div className="mb-5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-400 shadow-md">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400 shadow-md">
          {success}
        </div>
      )}

      {/* Create / Edit form */}
      {showForm && (
        <div className="relative mb-8 overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 shadow-xl backdrop-blur-xl transition-all duration-300">
          <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-violet-500/10 blur-[80px]" />
          <h2 className="mb-5 text-lg font-bold tracking-tight text-white relative z-10">
            {editing ? "✏️ Edit Category" : "✨ New Category"}
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 relative z-10">
            <div>
              <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-400 uppercase">Icon (emoji)</label>
              <input
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/50 focus:outline-none transition-all"
                value={form.icon}
                onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))}
                placeholder="💼"
                maxLength={4}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-400 uppercase">Sort Order</label>
              <input
                type="number"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/50 focus:outline-none transition-all"
                value={form.sort_order}
                onChange={(e) => setForm((f) => ({ ...f, sort_order: parseInt(e.target.value) || 0 }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-400 uppercase">Name *</label>
              <input
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/50 focus:outline-none transition-all"
                value={form.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setForm((f) => ({ ...f, name, slug: editing ? f.slug : autoSlug(name) }));
                }}
                placeholder="IT & Software"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold tracking-wider text-gray-400 uppercase">Slug * (unique)</label>
              <input
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/50 focus:outline-none transition-all"
                value={form.slug}
                onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                placeholder="it-software"
              />
            </div>
          </div>
          <div className="mt-5 flex items-center gap-3 relative z-10">
            <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                className="h-4 w-4 rounded border-white/10 bg-black/40 text-violet-600 focus:ring-violet-500/50"
              />
              Active (visible to recruiters)
            </label>
          </div>
          <div className="mt-6 flex gap-3 relative z-10">
            <button
              onClick={save}
              disabled={saving || !form.name || !form.slug}
              className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50 transition-all shadow-lg shadow-violet-600/20 hover:scale-[1.02] active:scale-[0.98]"
            >
              {saving ? "Saving…" : editing ? "Update" : "Create"}
            </button>
            <button
              onClick={() => setShowForm(false)}
              className="rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-gray-300 hover:bg-white/10 transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Table Section */}
      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400 animate-pulse">Loading categories…</p>
      ) : categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 py-16 text-center shadow-lg backdrop-blur-xl">
          <p className="text-sm text-gray-400">
            No categories yet. Click <strong className="text-violet-400">+ Add Category</strong> to get started.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-2xl backdrop-blur-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-white/10 bg-black/20 text-left text-xs font-bold uppercase tracking-wider text-gray-400">
                <tr>
                  <th className="px-6 py-4">Icon</th>
                  <th className="px-6 py-4">Name</th>
                  <th className="px-6 py-4">Slug</th>
                  <th className="px-6 py-4">Order</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {categories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-white/5 transition-colors duration-150">
                    <td className="px-6 py-4 text-2xl select-none">{cat.icon}</td>
                    <td className="px-6 py-4 font-semibold text-white">{cat.name}</td>
                    <td className="px-6 py-4 font-mono text-xs text-gray-400">{cat.slug}</td>
                    <td className="px-6 py-4 text-gray-400">{cat.sort_order}</td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => toggleActive(cat)}
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border transition-all ${
                          cat.is_active
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
                            : "bg-white/5 text-gray-400 border-white/10 hover:bg-white/10"
                        }`}
                      >
                        <span className={`mr-1.5 h-1.5 w-1.5 rounded-full ${cat.is_active ? 'bg-emerald-400 animate-pulse' : 'bg-gray-400'}`} />
                        {cat.is_active ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={() => openEdit(cat)}
                        className="mr-4 text-violet-400 hover:text-violet-300 font-semibold transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => remove(cat.id)}
                        disabled={deleting === cat.id}
                        className="text-rose-400 hover:text-rose-300 font-semibold transition-colors disabled:opacity-40"
                      >
                        {deleting === cat.id ? "…" : "Delete"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
