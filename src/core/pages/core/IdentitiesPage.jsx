import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Pencil, Trash2, KeyRound, UserCog, School } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  PageHeader, SectionCard, DataTable, Pagination, SearchBar, FormField, Modal,
  StatusBadge, Select, useToast,
} from "../../components/common.jsx";
import { api } from "../../api/crud.js";
import { useOrgConfig } from "../../context/OrgConfigContext.jsx";
import { getCoreUser } from "../../api/coreClient.js";

// ---------------------------------------------------------------------------
// Identity / staff management. Roles, projects and branches are all live data;
// the create form adapts to the selected role's project. Branch isolation is
// enforced server-side (a branch admin only sees their own branch's users).
//
// The Super Admin role is intentionally NOT selectable here — the platform has
// exactly one Super Admin (created by the seed script) and new superadmin
// accounts can be neither created nor assigned (enforced server-side too).
// Every other role is grouped into its project so the project-specific Admin
// roles (School / PHCTP Training / Primary Health Care) are unmistakable.
// ---------------------------------------------------------------------------

const empty = { name: "", email: "", phone: "", role: "", project: "", branchId: "", password: "" };

// Bucket every role key into a human-readable project group for the dropdown.
const ROLE_GROUP = {
  branchadmin: "Core / Branch",
  projectadmin: "Core / Branch",
  schooladmin: "School Admin",
  teacher: "School Staff",
  student: "School Staff",
  trainingadmin: "PHCTP Training Admin",
  trainer: "PHCTP Training Staff",
  trainee: "PHCTP Training Staff",
  medicaladmin: "Primary Health Care Admin",
  doctor: "Primary Health Care Staff",
  nurse: "Primary Health Care Staff",
  pharmacist: "Primary Health Care Staff",
  receptionist: "Primary Health Care Staff",
  patient: "Primary Health Care Staff",
};
const GROUP_ORDER = [
  "School Admin", "PHCTP Training Admin", "Primary Health Care Admin", "Core / Branch",
  "School Staff", "PHCTP Training Staff", "Primary Health Care Staff", "Other",
];

// Roles whose accounts physically live in the school database (federated
// identity). Besides teachers, students and guardians, the school database also
// holds the School Admin accounts (role = schoolAdmin, e.g. faiztoufique@gmail.com)
// — they are surfaced here too so the Super Admin sees them alongside everyone else.
const SCHOOL_DB_ROLES = ["schooladmin", "teacher", "student", "guardian"];

// Clear, colour-coded project badge for the unified Users & Staff list — one
// badge per project database, so every row's origin is unmistakable.
const PROJECT_BADGE = {
  school: { label: "School", className: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  training: { label: "PHCTP", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  medical: { label: "Medical", className: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
  core: { label: "Core", className: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
};
const projectBadge = (project) => PROJECT_BADGE[String(project || "core").toLowerCase()] || { label: project || "—", className: "bg-muted text-foreground" };

export default function IdentitiesPage() {
  const { phone: fmtPhone, date } = useOrgConfig();
  const toast = useToast();
  const me = getCoreUser();
  const isSuper = Boolean(me?.isSuperAdmin) || String(me?.role).toLowerCase() === "superadmin";
  const [searchParams] = useSearchParams();

  const [rows, setRows] = useState([]);
  const [schoolRows, setSchoolRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [locationId, setLocationId] = useState(searchParams.get("school") || "");
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [schools, setSchools] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [tempPassword, setTempPassword] = useState(null);

  // Unified location list = every core branch (Head Office, PHCTP, Primary
  // Health Care Project, and the auto-synced school branches) MERGED with the
  // live School-DB schools, deduplicated by name. A synced school branch keeps
  // both its core branch id and its School-DB id so filtering works either way.
  const locations = useMemo(() => {
    const key = (n) => String(n || "").trim().toLowerCase();
    const map = new Map();
    branches.forEach((b) =>
      map.set(key(b.name), {
        id: String(b._id),
        name: b.name,
        branchId: String(b._id),
        schoolId: b.schoolRef ? String(b.schoolRef) : null,
      }),
    );
    schools.forEach((s) => {
      const k = key(s.name);
      const prev = map.get(k);
      // School entries are canonical (School-DB id) so the existing "?school="
      // deep-link and the School-role user lookup keep working.
      map.set(k, { id: String(s._id), name: s.name, branchId: prev?.branchId || null, schoolId: String(s._id) });
    });
    return [...map.values()];
  }, [branches, schools]);

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === locationId || l.branchId === locationId || l.schoolId === locationId),
    [locations, locationId],
  );

  // Never offer the reserved Super Admin role for creation or assignment.
  const assignableRoles = useMemo(() => roles.filter((r) => r.key !== "superadmin"), [roles]);

  // Group the assignable roles by project for a clear, project-scoped dropdown.
  const groupedRoles = useMemo(() => {
    const map = {};
    assignableRoles.forEach((r) => {
      const g = ROLE_GROUP[r.key] || "Other";
      (map[g] ||= []).push(r);
    });
    return GROUP_ORDER.filter((g) => map[g]?.length).map((g) => ({ group: g, items: map[g] }));
  }, [assignableRoles]);

  // Unified load: core identities always, plus live school-DB users when the
  // Super Admin filters by a school role (Teacher / Student).
  const showSchoolUsers = isSuper && SCHOOL_DB_ROLES.includes(roleFilter);

  const load = () => {
    setLoading(true);
    const coreReq = api.identities.list({
      page, limit: 10, q: q || undefined, role: roleFilter || undefined,
      branchId: selectedLocation?.branchId || undefined,
    });
    const schoolReq = showSchoolUsers
      ? api.analytics.listSchoolUsers({ role: roleFilter, schoolId: selectedLocation?.schoolId || undefined, q: q || undefined })
          .catch(() => ({ items: [] }))
      : Promise.resolve({ items: [] });
    Promise.all([coreReq, schoolReq])
      .then(([res, schoolRes]) => {
        setRows(res.items || []);
        setMeta({ page: res.page || 1, pages: res.pages || 1, total: res.total || 0 });
        setSchoolRows(schoolRes.items || []);
      })
      .catch(() => toast.error("Could not load users."))
      .finally(() => setLoading(false));
  };

  useEffect(load, [page, roleFilter, locationId]);
  useEffect(() => {
    api.roles.list().then((res) => setRoles(res.items || [])).catch(() => {});
    api.branches.list({ limit: 200 }).then((res) => setBranches(res.items || [])).catch(() => {});
    if (isSuper) api.analytics.listSchools().then((res) => setSchools(res.items || [])).catch(() => {});
  }, []);

  // A location id may be a core branch OR a school-database school — resolve
  // against the merged, deduplicated list so every assignment displays its name.
  const branchName = (id) => {
    if (!id) return "—";
    const sid = String(id);
    const hit = locations.find((l) => l.id === sid || l.branchId === sid || l.schoolId === sid);
    return hit?.name || "—";
  };
  const schoolName = (id) => schools.find((s) => String(s._id) === String(id))?.name || "—";
  const roleLabel = (key) => roles.find((r) => r.key === key)?.label || key;
  const selectedRole = useMemo(() => roles.find((r) => r.key === form.role), [roles, form.role]);

  const openCreate = () => { setEditing(null); setForm(empty); setTempPassword(null); setOpen(true); };
  const openEdit = (row) => {
    setEditing(row);
    setTempPassword(null);
    setForm({
      name: row.name || "", email: row.email || "", phone: row.phone || "",
      role: row.role || "", project: row.project || "", branchId: row.branchId || "", password: "",
    });
    setOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    if (!editing && (!form.name || !form.email || !form.role)) { toast.error("Name, email and role are required."); return; }
    setSaving(true);
    try {
      if (editing) {
        const payload = { name: form.name, phone: form.phone };
        if (isSuper) { payload.role = form.role; payload.project = form.project; payload.branchId = form.branchId || null; }
        await api.identities.update(editing._id, payload);
        toast.success("User updated.");
        setOpen(false);
        load();
      } else {
        const payload = { ...form, password: form.password || undefined, project: selectedRole?.project || form.project || "core" };
        const res = await api.identities.create(payload);
        toast.success("User created.");
        if (res.tempPassword) setTempPassword({ email: payload.email, password: res.tempPassword });
        else setOpen(false);
        load();
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not save the user.");
    } finally {
      setSaving(false);
    }
  };

  const resetPassword = async (row) => {
    if (!window.confirm(`Reset the password for ${row.email}?`)) return;
    try {
      const res = await api.identities.resetPassword(row._id, {});
      toast.success("Password reset.");
      setTempPassword({ email: row.email, password: res.tempPassword });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not reset the password.");
    }
  };

  const toggleStatus = async (row) => {
    const nextActive = !(row.isActive !== false && !row.isSuspended);
    try {
      await api.identities.setStatus(row._id, { isActive: nextActive, isSuspended: !nextActive });
      toast.success(nextActive ? "User activated." : "User suspended.");
      load();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not change the status.");
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`Deactivate ${row.email}?`)) return;
    try { await api.identities.remove(row._id); toast.success("User deactivated."); load(); }
    catch (err) { toast.error(err?.response?.data?.message || "Could not deactivate the user."); }
  };

  const columns = [
    { key: "name", header: "Name", render: (r) => (
      <div>
        <div className="font-medium flex items-center gap-1.5">
          {r.name}
          {r.isSuperAdmin && <span className="text-[10px] rounded bg-indigo-100 text-indigo-700 px-1">SA</span>}
          {r.source === "school" && <span className="text-[10px] rounded bg-emerald-100 text-emerald-700 px-1">School DB</span>}
        </div>
        <div className="text-xs text-muted-foreground">{r.email || "—"}</div>
      </div>
    ) },
    { key: "phone", header: "Phone", render: (r) => (r.phone ? fmtPhone(r.phone) : "—") },
    { key: "role", header: "Role", render: (r) => <span className="capitalize">{r.roleLabel || roleLabel(r.role)}</span> },
    { key: "project", header: "Project", render: (r) => {
      const b = projectBadge(r.project);
      return <span className={`text-xs font-medium rounded px-1.5 py-0.5 ${b.className}`}>{b.label}</span>;
    } },
    { key: "branchId", header: "School / Branch", render: (r) => (isSuper ? (r.source === "school" ? schoolName(r.schoolId) : branchName(r.branchId)) : "—") },
    { key: "lastLoginAt", header: "Last login", render: (r) => (r.source === "school" ? "—" : r.lastLoginAt ? date(r.lastLoginAt) : "Never") },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isSuspended || r.isActive === false ? "suspended" : "active"} /> },
    { key: "actions", header: "", className: "text-right", render: (r) => {
      // School-DB users are managed inside the school system, not here.
      if (r.source === "school") {
        return <span className="text-xs text-muted-foreground">Managed in School</span>;
      }
      // The primary Super Admin row is protected — never suspend or delete it.
      const protectedRow = r.isSuperAdmin || String(r.role).toLowerCase() === "superadmin";
      return (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" title="Reset password" onClick={() => resetPassword(r)}><KeyRound className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" title="Edit" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></Button>
          {protectedRow ? (
            <span className="self-center text-[10px] rounded bg-indigo-50 text-indigo-700 px-1.5 py-1 dark:bg-indigo-950 dark:text-indigo-300" title="The Super Admin account cannot be suspended or deleted">Protected</span>
          ) : (
            <>
              <Button variant="ghost" size="icon" title="Activate / suspend" onClick={() => toggleStatus(r)}><UserCog className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" title="Deactivate" onClick={() => remove(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </>
          )}
        </div>
      );
    } },
  ];

  return (
    <div>
      <PageHeader
        title="Users & Staff"
        subtitle="Create project admins (School / PHCTP / Primary Health Care) and staff accounts across branches"
        actions={<Button onClick={openCreate}><Plus className="h-4 w-4" /> New user</Button>}
      />

      <SectionCard bodyClassName="p-0">
        <div className="p-4 border-b flex flex-wrap items-center gap-3">
          <SearchBar value={q} onChange={setQ} placeholder="Search users…" onSubmit={() => { setPage(1); load(); }} />
          {isSuper && (
            <Select value={locationId} onChange={(e) => { setLocationId(e.target.value); setPage(1); }} className="w-full sm:w-56" title="Filter by school / branch">
              <option value="">All schools / branches</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          )}
          <Select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} className="w-full sm:w-52 sm:ml-auto">
            <option value="">All roles</option>
            {assignableRoles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            {isSuper && !assignableRoles.some((r) => r.key === "guardian") && (
              <option value="guardian">Guardian (School DB)</option>
            )}
          </Select>
        </div>
        <div className="p-4">
          {showSchoolUsers && (
            <p className="mb-3 text-xs text-muted-foreground flex items-center gap-1.5">
              <School className="h-3.5 w-3.5" /> Showing existing <span className="capitalize">{roleFilter}</span> accounts from the School database{locationId ? ` for ${selectedLocation?.name || "the selected location"}` : " across all schools"}.
            </p>
          )}
          <DataTable columns={columns} rows={showSchoolUsers ? [...schoolRows, ...rows] : rows} loading={loading} pageSize={showSchoolUsers ? 10 : 0} />
          {!showSchoolUsers && <Pagination page={meta.page} pages={meta.pages} total={meta.total} onPage={setPage} />}
        </div>
      </SectionCard>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "Edit user" : "New user"}
        size="lg"
        footer={
          tempPassword ? (
            <Button onClick={() => setOpen(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" type="button" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save user"}</Button>
            </>
          )
        }
      >
        {tempPassword ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Account created for <span className="font-medium text-foreground">{tempPassword.email}</span>. Share this temporary password securely — the user must change it on first login.</p>
            <div className="rounded-lg border bg-muted/50 p-4 text-center">
              <div className="text-xs text-muted-foreground mb-1">Temporary password</div>
              <div className="text-lg font-mono font-semibold tracking-wide">{tempPassword.password}</div>
            </div>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <FormField label="Full name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormField>
              <FormField label="Email" required><Input type="email" value={form.email} disabled={!!editing} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormField>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <FormField label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="01XXXXXXXXX" /></FormField>
              <FormField label="Role" required hint="The project Admin role also sets the user's project and branch below.">
                <Select value={form.role} onChange={(e) => { const r = assignableRoles.find((x) => x.key === e.target.value); setForm({ ...form, role: e.target.value, project: r?.project || form.project }); }}>
                  <option value="">Select role</option>
                  {groupedRoles.map(({ group, items }) => (
                    <optgroup key={group} label={group}>
                      {items.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                    </optgroup>
                  ))}
                </Select>
              </FormField>
            </div>
            {isSuper ? (
              <div className="grid sm:grid-cols-2 gap-4">
                <FormField label="Project" hint="Derived from the role, but you can override it.">
                  <Select value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value, branchId: "" })}>
                    <option value="core">core</option>
                    <option value="school">school</option>
                    <option value="training">training</option>
                    <option value="medical">medical</option>
                  </Select>
                </FormField>
                {form.project === "school" ? (
                  <FormField label="School" hint="Assign this account to an existing school from the School database.">
                    <Select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                      <option value="">No specific school</option>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </Select>
                  </FormField>
                ) : (
                  <FormField label="Branch" hint="Every core branch and school is listed here.">
                    <Select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                      <option value="">No specific branch</option>
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </Select>
                  </FormField>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">This user will be created in your branch with the selected role's permissions.</p>
            )}
            {!editing && (
              <FormField label="Password" hint="Leave blank to auto-generate a temporary password.">
                <Input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Optional" />
              </FormField>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
}
