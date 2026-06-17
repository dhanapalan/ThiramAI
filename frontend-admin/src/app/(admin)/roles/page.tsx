"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

interface Role {
  id: string;
  name: string;
  displayName: string;
  scope: string;
  description: string;
  permissionCount: number;
  createdAt: string;
}

interface Permission {
  id: string;
  name: string;
  description: string;
}

interface RoleDetail extends Role {
  permissions: Permission[];
}

export default function RolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [detail, setDetail] = useState<RoleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDisplay, setFormDisplay] = useState("");
  const [formScope, setFormScope] = useState("company");
  const [formDesc, setFormDesc] = useState("");
  const [formError, setFormError] = useState("");

  // Edit form (for the currently expanded role)
  const [editMode, setEditMode] = useState(false);
  const [editDisplay, setEditDisplay] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editPermissions, setEditPermissions] = useState<Set<string>>(new Set());
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const load = () => {
    setLoading(true);
    api
      .get<Role[]>("/roles")
      .then((data) => setRoles(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  useEffect(() => {
    api
      .get<Permission[]>("/roles/permissions")
      .then((data) => setPermissions(Array.isArray(data) ? data : []))
      .catch(() => setPermissions([]));
  }, []);

  const toggleExpand = async (id: string) => {
    if (expanded === id) {
      setExpanded(null);
      setDetail(null);
      setEditMode(false);
      return;
    }
    setExpanded(id);
    setDetail(null);
    setEditMode(false);
    setDetailLoading(true);
    try {
      const d = await api.get<RoleDetail>(`/roles/${id}`);
      setDetail(d);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreate = async () => {
    setFormError("");
    if (!formName.trim()) {
      setFormError("Name is required");
      return;
    }
    try {
      await api.post("/roles", {
        name: formName.trim().toLowerCase().replace(/\s+/g, "_"),
        displayName: formDisplay.trim() || formName.trim(),
        scope: formScope,
        description: formDesc.trim(),
        permissions: [],
      });
      setShowCreate(false);
      setFormName("");
      setFormDisplay("");
      setFormScope("company");
      setFormDesc("");
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to create role");
    }
  };

  const startEdit = () => {
    if (!detail) return;
    setEditDisplay(detail.displayName);
    setEditDesc(detail.description ?? "");
    setEditPermissions(new Set(detail.permissions.map((p) => p.name)));
    setEditError("");
    setEditMode(true);
  };

  const togglePermission = (name: string) => {
    setEditPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const saveEdit = async () => {
    if (!detail) return;
    setEditSaving(true);
    setEditError("");
    try {
      const updated = await api.put<RoleDetail>(`/roles/${detail.id}`, {
        displayName: editDisplay.trim(),
        description: editDesc.trim(),
        permissions: Array.from(editPermissions),
      });
      setDetail({ ...detail, ...updated, permissions: permissions.filter((p) => editPermissions.has(p.name)) });
      setEditMode(false);
      load();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Failed to update role");
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (role: Role) => {
    setRowError((prev) => ({ ...prev, [role.id]: "" }));
    if (!confirm(`Delete role "${role.displayName || role.name}"? This cannot be undone.`)) return;
    try {
      await api.delete(`/roles/${role.id}`);
      if (expanded === role.id) {
        setExpanded(null);
        setDetail(null);
      }
      load();
    } catch (err) {
      setRowError((prev) => ({
        ...prev,
        [role.id]: err instanceof ApiError ? err.message : "Failed to delete role",
      }));
    }
  };

  const scopeColor: Record<string, string> = {
    platform: "bg-blue-500/10 text-blue-400",
    company: "bg-emerald-500/10 text-emerald-400",
    global: "bg-amber-500/10 text-amber-400",
    external: "bg-gray-500/10 text-gray-400",
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Roles &amp; Permissions</h1>
          <p className="text-sm text-gray-500">Platform-wide RBAC configuration</p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
        >
          {showCreate ? "Cancel" : "+ Create Role"}
        </button>
      </div>

      {showCreate && (
        <div className="mb-6 rounded-xl border border-gray-800 bg-gray-900 p-5">
          {formError && (
            <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{formError}</p>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Name (snake_case)</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="custom_role"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Display Name</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formDisplay}
                onChange={(e) => setFormDisplay(e.target.value)}
                placeholder="Custom Role"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Scope</label>
              <select
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formScope}
                onChange={(e) => setFormScope(e.target.value)}
                title="Scope"
              >
                <option value="company">Company</option>
                <option value="platform">Platform</option>
                <option value="global">Global</option>
                <option value="external">External</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-400">Description</label>
              <input
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Role description"
              />
            </div>
          </div>
          <button
            onClick={handleCreate}
            className="mt-4 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
          >
            Create Role
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          {roles.map((role) => (
            <div key={role.id} className="rounded-xl border border-gray-800 bg-gray-900 p-5">
              <div className="flex items-center justify-between">
                <div
                  className="flex flex-1 cursor-pointer items-center gap-3"
                  onClick={() => toggleExpand(role.id)}
                >
                  <h3 className="text-base font-semibold text-white">
                    {role.displayName || role.name.replace(/_/g, " ")}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      scopeColor[role.scope] ?? "bg-gray-700 text-gray-300"
                    }`}
                  >
                    {role.scope}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <span
                    className="cursor-pointer text-xs text-gray-500"
                    onClick={() => toggleExpand(role.id)}
                  >
                    {role.permissionCount} permissions {expanded === role.id ? "▲" : "▼"}
                  </span>
                  <button
                    onClick={() => handleDelete(role)}
                    className="text-xs font-semibold text-red-400 transition-colors hover:text-red-300"
                  >
                    Delete
                  </button>
                </div>
              </div>
              {rowError[role.id] && (
                <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{rowError[role.id]}</p>
              )}
              {role.description && (
                <p className="mt-2 text-sm text-gray-400">{role.description}</p>
              )}
              {expanded === role.id && (
                <div className="mt-4 border-t border-gray-800 pt-4">
                  {detailLoading ? (
                    <p className="text-xs text-gray-500">Loading permissions…</p>
                  ) : detail && detail.id === role.id ? (
                    <>
                      {!editMode ? (
                        <>
                          <div className="flex flex-wrap gap-1.5">
                            {detail.permissions.map((perm) => (
                              <span
                                key={perm.id}
                                className="rounded bg-gray-800 px-2 py-0.5 text-[11px] text-gray-400"
                                title={perm.description}
                              >
                                {perm.name}
                              </span>
                            ))}
                            {detail.permissions.length === 0 && (
                              <p className="text-xs text-gray-500">No permissions assigned</p>
                            )}
                          </div>
                          <button
                            onClick={startEdit}
                            className="mt-3 text-sm font-semibold text-violet-400 hover:text-violet-300"
                          >
                            Edit role
                          </button>
                        </>
                      ) : (
                        <div>
                          {editError && (
                            <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{editError}</p>
                          )}
                          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-xs font-medium text-gray-400">Display Name</label>
                              <input
                                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                                value={editDisplay}
                                onChange={(e) => setEditDisplay(e.target.value)}
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-xs font-medium text-gray-400">Description</label>
                              <input
                                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white"
                                value={editDesc}
                                onChange={(e) => setEditDesc(e.target.value)}
                              />
                            </div>
                          </div>
                          <div className="mt-4">
                            <p className="mb-2 text-xs font-medium text-gray-400">Permissions</p>
                            <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-gray-800 bg-black/20 p-3 sm:grid-cols-2 lg:grid-cols-3">
                              {permissions.map((perm) => (
                                <label key={perm.id} className="flex items-center gap-2 text-xs text-gray-300">
                                  <input
                                    type="checkbox"
                                    checked={editPermissions.has(perm.name)}
                                    onChange={() => togglePermission(perm.name)}
                                  />
                                  <span title={perm.description}>{perm.name}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                          <div className="mt-4 flex gap-3">
                            <button
                              onClick={saveEdit}
                              disabled={editSaving}
                              className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
                            >
                              {editSaving ? "Saving…" : "Save changes"}
                            </button>
                            <button
                              onClick={() => setEditMode(false)}
                              className="rounded-lg border border-gray-700 px-4 py-2 text-sm font-medium text-gray-300 hover:bg-gray-800"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
