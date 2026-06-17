"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  companyId?: string;
  companyName?: string;
  status: string;
  emailVerified?: boolean;
  roles: string[];
  createdAt: string;
}

interface CompanyOption {
  id: string;
  name: string;
}

interface RoleOption {
  id: string;
  name: string;
  displayName: string;
  scope: string;
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const limit = 20;

  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formFirstName, setFormFirstName] = useState("");
  const [formLastName, setFormLastName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formCompanyId, setFormCompanyId] = useState("");
  const [formRole, setFormRole] = useState("");
  const [formError, setFormError] = useState("");
  const [creating, setCreating] = useState(false);

  const [rowError, setRowError] = useState<Record<string, string>>({});

  const load = () => {
    setLoading(true);
    api
      .get<{ users: User[]; total: number; page: number; limit: number }>(
        `/users?page=${page}&limit=${limit}`
      )
      .then((data) => {
        const list = data.users ?? [];
        if (search) {
          const q = search.toLowerCase();
          setUsers(
            list.filter(
              (u) =>
                u.email.toLowerCase().includes(q) ||
                `${u.firstName} ${u.lastName}`.toLowerCase().includes(q)
            )
          );
        } else {
          setUsers(list);
        }
        setTotal(data.total ?? 0);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (page === 1) {
      load();
    } else {
      setPage(1);
    }
  }, [search]);

  useEffect(() => {
    load();
  }, [page]);

  useEffect(() => {
    api
      .get<{ companies: CompanyOption[] }>("/admin/companies?limit=100")
      .then((data) => setCompanies(data.companies ?? []))
      .catch(() => setCompanies([]));
    api
      .get<RoleOption[]>("/roles?scope=company")
      .then((data) => setRoles(Array.isArray(data) ? data : []))
      .catch(() => setRoles([]));
  }, []);

  const toggleActive = async (id: string, currentStatus: string) => {
    const newStatus = currentStatus === "active" ? "inactive" : "active";
    await api.patch(`/users/${id}`, { status: newStatus });
    load();
  };

  const handleCreate = async () => {
    setFormError("");
    if (!formEmail.trim() || !formPassword || !formRole || !formCompanyId) {
      setFormError("Email, password, company, and role are required");
      return;
    }
    if (formPassword.length < 8) {
      setFormError("Password must be at least 8 characters");
      return;
    }
    setCreating(true);
    try {
      await api.post("/users/create-direct", {
        email: formEmail.trim(),
        password: formPassword,
        firstName: formFirstName.trim() || undefined,
        lastName: formLastName.trim() || undefined,
        phone: formPhone.trim() || undefined,
        companyId: formCompanyId,
        roleName: formRole,
      });
      setShowCreate(false);
      setFormEmail("");
      setFormPassword("");
      setFormFirstName("");
      setFormLastName("");
      setFormPhone("");
      setFormCompanyId("");
      setFormRole("");
      setPage(1);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to create user");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (user: User) => {
    setRowError((prev) => ({ ...prev, [user.id]: "" }));
    if (!confirm(`Delete user ${user.email}? This deactivates the account and revokes access.`)) return;
    try {
      await api.delete(`/users/${user.id}`);
      load();
    } catch (err) {
      setRowError((prev) => ({
        ...prev,
        [user.id]: err instanceof ApiError ? err.message : "Failed to delete user",
      }));
    }
  };

  const totalPages = Math.ceil(total / limit);

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Users</h1>
          <p className="text-sm text-gray-500">{total} users across all tenants</p>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="text"
            placeholder="Search users…"
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder-gray-500 backdrop-blur-xl transition-all focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 shadow-inner w-64"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            onClick={() => setShowCreate(!showCreate)}
            className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
          >
            {showCreate ? "Cancel" : "+ Create User"}
          </button>
        </div>
      </div>

      {showCreate && (
        <div className="mb-6 rounded-xl border border-gray-800 bg-gray-900 p-5">
          {formError && (
            <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{formError}</p>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Email</label>
              <input
                type="email"
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="user@company.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Password</label>
              <input
                type="password"
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">First Name</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formFirstName}
                onChange={(e) => setFormFirstName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Last Name</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formLastName}
                onChange={(e) => setFormLastName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Phone</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Company</label>
              <select
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formCompanyId}
                onChange={(e) => setFormCompanyId(e.target.value)}
                title="Company"
              >
                <option value="">Select company…</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Role</label>
              <select
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value)}
                title="Role"
              >
                <option value="">Select role…</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.name}>{r.displayName || r.name}</option>
                ))}
              </select>
            </div>
          </div>
          <button
            onClick={handleCreate}
            disabled={creating}
            className="mt-4 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
          >
            {creating ? "Creating…" : "Create User"}
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : (
        <>
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-black/20">
                <tr>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Name</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Email</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Roles</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Company</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Status</th>
                  <th className="px-6 py-4 font-semibold tracking-wide text-gray-300">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {users.map((u) => (
                  <tr key={u.id} className="group transition-colors hover:bg-white/[0.03]">
                    <td className="px-6 py-4 font-semibold text-white">
                      {u.firstName} {u.lastName}
                    </td>
                    <td className="px-6 py-4 text-gray-400 group-hover:text-gray-300 transition-colors">{u.email}</td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-2">
                        {(u.roles ?? []).map((r) => (
                          <span
                            key={r}
                            className="rounded-lg px-2.5 py-1 text-xs font-bold uppercase tracking-wider shadow-sm border bg-violet-500/10 text-violet-400 border-violet-500/20"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-gray-400 font-medium">{u.companyName || "—"}</td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider shadow-sm border ${
                          u.status === "active"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 shadow-[0_0_10px_rgba(16,185,129,0.1)]"
                            : "bg-red-500/10 text-red-400 border-red-500/20 shadow-[0_0_10px_rgba(239,68,68,0.1)]"
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${u.status === "active" ? 'bg-emerald-400' : 'bg-red-400'}`} />
                        {u.status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => toggleActive(u.id, u.status)}
                          className={`text-sm font-semibold transition-colors hover:drop-shadow-[0_0_8px_rgba(139,92,246,0.6)] ${
                            u.status === "active" ? "text-yellow-500 hover:text-yellow-400" : "text-emerald-400 hover:text-emerald-300"
                          }`}
                        >
                          {u.status === "active" ? "Disable" : "Enable"}
                        </button>
                        <button
                          onClick={() => handleDelete(u)}
                          className="text-sm font-semibold text-red-400 transition-colors hover:text-red-300"
                        >
                          Delete
                        </button>
                      </div>
                      {rowError[u.id] && (
                        <p className="mt-1 text-xs text-red-400">{rowError[u.id]}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-4">
              <button
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-gray-300 backdrop-blur-sm transition-all hover:bg-white/10 disabled:opacity-30"
              >
                Previous
              </button>
              <div className="rounded-xl border border-white/5 bg-black/20 px-4 py-2 text-sm font-medium text-gray-400 shadow-inner">
                Page <span className="text-white">{page}</span> of <span className="text-white">{totalPages}</span>
              </div>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-gray-300 backdrop-blur-sm transition-all hover:bg-white/10 disabled:opacity-30"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
