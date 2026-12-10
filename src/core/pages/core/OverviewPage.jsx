import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Building2, ShieldCheck, School, GraduationCap, HeartPulse, Wallet, RefreshCw,
  ArrowRight, Globe2, CheckCircle2, ClipboardList, HeartHandshake, Eye,
  ChevronLeft, ChevronRight,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";
import { PageHeader, StatCard, SectionCard, Loading, EmptyState, StatusBadge, useToast } from "../../components/common.jsx";
import { api } from "../../api/crud.js";
import { useOrgConfig } from "../../context/OrgConfigContext.jsx";
import { getCoreUser } from "../../api/coreClient.js";
import { appUrl } from "../../api/crossApp.js";

// ---------------------------------------------------------------------------
// Super Admin home. One request (/analytics/dashboard) fans out across core,
// training, medical and school: KPI summary, an income-vs-expense trend, a
// branch-wise activity comparison and the Quick Action Center (pending mobile
// payment approvals + recent online applications).
// ---------------------------------------------------------------------------

const MONTH_LABEL = (key) => {
  const d = new Date(`${key}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleString("en", { month: "short" });
};

// Each project is its own standalone app, so its dashboard link opens that
// project's live site (VITE_*_URL) rather than an internal route.
const SCHOOL_URL = appUrl("school") || "/core/schools";
const TRAINING_URL = appUrl("training") || "/training";
const MEDICAL_URL = appUrl("medical") || "/medical";
const isExternalHref = (href) => /^(https?:)?\/\//i.test(String(href || "").trim());

export default function OverviewPage() {
  const toast = useToast();
  const { money, date } = useOrgConfig();
  const user = getCoreUser();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(null);
  // Compact pagination for the dashboard lists (keeps the page short).
  const [branchPage, setBranchPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);
  const [appsPage, setAppsPage] = useState(1);

  const load = () => {
    setLoading(true);
    api.analytics.dashboard()
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const approve = async (donation) => {
    setApproving(donation._id);
    try {
      await api.donations.patch(donation._id, { status: "confirmed" });
      toast.success("Donation confirmed.");
      await api.analytics.dashboard().then((res) => setData(res));
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not approve this donation.");
    } finally {
      setApproving(null);
    }
  };

  if (loading) return <Loading label="Loading dashboard…" />;
  if (!data) {
    return (
      <div>
        <PageHeader title="Dashboard" />
        <Card className="p-8 text-center text-muted-foreground">
          Analytics could not be loaded.
          <div className="mt-4"><Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Retry</Button></div>
        </Card>
      </div>
    );
  }

  const { kpis = {}, blocks = {}, monthly = [], branches = [], pendingDonations = [], recentApplications = [], scope } = data;
  const monthData = monthly.map((m) => ({ ...m, label: MONTH_LABEL(m.month) }));
  const branchData = branches.map((b) => ({ name: b.name, Trainees: b.trainees, Patients: b.patients }));

  // Paginate every dashboard list so the page never stretches vertically.
  const BRANCH_PER_PAGE = 5;
  const branchPages = Math.max(1, Math.ceil(branches.length / BRANCH_PER_PAGE));
  const branchPageSafe = Math.min(branchPage, branchPages);
  const branchSlice = branches.slice((branchPageSafe - 1) * BRANCH_PER_PAGE, branchPageSafe * BRANCH_PER_PAGE);

  const LIST_PER_PAGE = 4;
  const pendingPages = Math.max(1, Math.ceil(pendingDonations.length / LIST_PER_PAGE));
  const pendingPageSafe = Math.min(pendingPage, pendingPages);
  const pendingSlice = pendingDonations.slice((pendingPageSafe - 1) * LIST_PER_PAGE, pendingPageSafe * LIST_PER_PAGE);

  const appsPages = Math.max(1, Math.ceil(recentApplications.length / LIST_PER_PAGE));
  const appsPageSafe = Math.min(appsPage, appsPages);
  const appsSlice = recentApplications.slice((appsPageSafe - 1) * LIST_PER_PAGE, appsPageSafe * LIST_PER_PAGE);

  return (
    <div>
      <PageHeader
        title={`Welcome back, ${user?.name || "Admin"}`}
        subtitle={scope === "all-branches" ? "Organisation-wide overview across all branches" : "Overview for your branch"}
        actions={<Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</Button>}
      />

      {/* Top KPI summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard label="Revenue & Donations" value={money(kpis.revenue)} icon={Wallet} accent="text-emerald-600" hint="Fees, bills & confirmed donations" />
        <StatCard label="Active School Students" value={Number(kpis.schoolStudents || 0).toLocaleString()} icon={School} accent="text-amber-600" hint="School project" />
        <StatCard label="Active PHCTP Trainees" value={Number(kpis.activeTrainees || 0).toLocaleString()} icon={GraduationCap} accent="text-emerald-600" hint="Training project" />
        <StatCard label="Today's Medical Patients" value={Number(kpis.todayPatients || 0).toLocaleString()} icon={HeartPulse} accent="text-rose-600" hint="Registered today" />
      </div>

      {/* Cross-database project blocks — one live card per project database
          (GFMSC school DB, gbsks_training, gbsks_medical) plus donations. */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 mb-6">
        <ProjectBlock
          title="School Project"
          icon={School}
          accent="text-amber-600"
          to={SCHOOL_URL}
          rows={[
            ["Total Schools / Branches", blocks.school?.schools],
            ["Total Students", blocks.school?.students],
            ["Total Teachers", blocks.school?.teachers],
            ["Total Guardians", blocks.school?.guardians],
          ]}
          footerLabel="School Fee Collection"
          footerValue={money(blocks.school?.feeCollected || 0)}
        />
        <ProjectBlock
          title="PHCTP Training"
          icon={GraduationCap}
          accent="text-emerald-600"
          to={TRAINING_URL}
          rows={[
            ["Total Courses", blocks.training?.courses],
            ["Active Batches", blocks.training?.activeBatches],
            ["Total Trainees", blocks.training?.trainees],
          ]}
          footerLabel="Training Fee Collection"
          footerValue={money(blocks.training?.feeCollected || 0)}
        />
        <ProjectBlock
          title="Primary Health Care"
          icon={HeartPulse}
          accent="text-rose-600"
          to={MEDICAL_URL}
          rows={[
            ["Total Patients", blocks.medical?.patients],
            ["Today's Appointments", blocks.medical?.todayAppointments],
            ["Active Doctors", blocks.medical?.doctors],
            ["Lab Tests", blocks.medical?.labTests],
          ]}
          footerLabel="Medical Collection"
          footerValue={money(blocks.medical?.collected || 0)}
        />
        <ProjectBlock
          title="Donations & Welfare"
          icon={HeartHandshake}
          accent="text-rose-600"
          to="/core/donations"
          rows={[["Pending bKash / Nagad Approvals", blocks.donations?.pendingApprovals]]}
          footerLabel="Total Donations"
          footerValue={money(blocks.donations?.total || 0)}
        />
      </div>

      {/* All GBSKS branches — compact, paginated live list (core Branch data). */}
      {branches.length > 0 && (
        <SectionCard
          title="All GBSKS Branches"
          description="Every branch across the organisation with its live activity"
          className="mb-6"
        >
          <ul className="divide-y">
            {branchSlice.map((b) => (
              <li key={b.id || b.name} className="flex items-center gap-3 py-3">
                <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  <Building2 className="h-4 w-4 text-sky-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{b.name}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {b.code ? `${b.code} · ` : ""}{b.division ? `${b.division} · ` : ""}
                    {Number(b.trainees || 0).toLocaleString()} trainees · {Number(b.patients || 0).toLocaleString()} patients
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0">{Number(b.activity || 0).toLocaleString()} activity</Badge>
              </li>
            ))}
          </ul>
          <ListPager page={branchPageSafe} pages={branchPages} onChange={setBranchPage} />
        </SectionCard>
      )}

      {/* Visual analytics */}
      <div className="grid gap-6 lg:grid-cols-2 mb-6">
        <SectionCard title="Monthly Income vs Expense" description="Last 6 months (BDT)">
          {monthData.length === 0 ? (
            <EmptyState title="No financial activity yet" message="Income and expense trends appear once transactions are recorded." />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip formatter={(v) => money(v)} labelStyle={{ color: "#0f172a" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="income" name="Income" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="expense" name="Expense" fill="#e11d48" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Branch-wise Activity" description="Trainees & patients per branch">
          {branchData.length === 0 ? (
            <EmptyState title="No branch activity yet" message="Branch comparison appears once records exist." />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={branchData} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 12, fill: "#94a3b8" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={120} />
                  <Tooltip labelStyle={{ color: "#0f172a" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Trainees" fill="#0d9488" radius={[0, 4, 4, 0]} maxBarSize={18} />
                  <Bar dataKey="Patients" fill="#1e3a8a" radius={[0, 4, 4, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Quick Action Center */}
      <div className="grid gap-6 lg:grid-cols-2 mb-6">
        <SectionCard
          title="Pending bKash / Nagad TrxID Approvals"
          description="Mobile donations awaiting confirmation"
          actions={<Button asChild variant="ghost" size="sm"><Link to="/core/donations">View all <ArrowRight className="h-4 w-4" /></Link></Button>}
        >
          {pendingDonations.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Nothing pending" message="No pending bKash/Nagad donations to approve." />
          ) : (
            <>
              <ul className="divide-y">
                {pendingSlice.map((d) => (
                  <li key={d._id} className="flex items-center gap-3 py-3">
                    <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                      <HeartHandshake className="h-4 w-4 text-rose-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{d.donorName}</div>
                      <div className="text-xs text-muted-foreground truncate">
                        <span className="uppercase">{d.method}</span>{d.trxRef ? ` · ${d.trxRef}` : ""} · {date(d.createdAt)}
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-emerald-600 shrink-0">{money(d.amount)}</span>
                    <Button size="sm" disabled={approving === d._id} onClick={() => approve(d)}>
                      <CheckCircle2 className="h-4 w-4" /> {approving === d._id ? "…" : "Approve"}
                    </Button>
                  </li>
                ))}
              </ul>
              <ListPager page={pendingPageSafe} pages={pendingPages} onChange={setPendingPage} />
            </>
          )}
        </SectionCard>

        <SectionCard
          title="Recent Online Applications"
          description="Admissions, enrolments & appointments"
          actions={<Button asChild variant="ghost" size="sm"><Link to="/core/applications">View all <ArrowRight className="h-4 w-4" /></Link></Button>}
        >
          {recentApplications.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No applications yet" message="Online applications will appear here." />
          ) : (
            <>
              <ul className="divide-y">
                {appsSlice.map((a) => (
                  <li key={a._id} className="flex items-center gap-3 py-3">
                    <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                      <ClipboardList className="h-4 w-4 text-teal-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{a.name}</div>
                      <div className="text-xs text-muted-foreground truncate capitalize">
                        {String(a.type || "").replace(/-/g, " ")} · {a.projectKey} · {date(a.createdAt)}
                      </div>
                    </div>
                    <StatusBadge status={a.status} />
                    <Button asChild variant="ghost" size="icon" title="View">
                      <Link to="/core/applications"><Eye className="h-4 w-4" /></Link>
                    </Button>
                  </li>
                ))}
              </ul>
              <ListPager page={appsPageSafe} pages={appsPages} onChange={setAppsPage} />
            </>
          )}
        </SectionCard>
      </div>

      {/* Chairman shortcuts — high-level controls only. Project-level CRUD
          (branches, staff, project CMS) now lives inside each project's own
          Super Admin console, reached via the Projects switcher. */}
      <div className="grid gap-6 lg:grid-cols-3">
        <QuickLink to="/core/donations" icon={HeartHandshake} title="Donations & TrxID" text="Verify bKash/Nagad donations and update donor impact." />
        <QuickLink to="/core/applications" icon={ClipboardList} title="Applications" text="Review admissions, enrolments and appointments." />
        <QuickLink to="/core/cms" icon={Globe2} title="Main Website CMS" text="Edit the public GBSKS landing page, gallery, blog, causes and footer." />
      </div>

      <p className="mt-6 text-xs text-muted-foreground flex items-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5" /> Signed in as {user?.role} · {user?.project}
        {scope === "branch" && <Badge variant="secondary" className="ml-2">Branch scoped</Badge>}
      </p>
    </div>
  );
}

function QuickLink({ to, icon: Icon, title, text }) {
  return (
    <Link to={to}>
      <Card className="p-5 h-full hover:shadow-md transition-shadow">
        <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400 flex items-center justify-center mb-3">
          <Icon className="h-5 w-5" />
        </div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground mt-1">{text}</p>
      </Card>
    </Link>
  );
}

// Compact pager shared by every dashboard list (Previous / Page X of Y / Next).
// Renders nothing when a list fits on a single page so short lists stay clean.
function ListPager({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft className="h-4 w-4" /> Previous
      </Button>
      <span className="text-xs text-muted-foreground">Page {page} of {pages}</span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Next <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

// One live project card on the unified Super Admin dashboard. `rows` is a list
// of [label, count] pairs pulled straight from that project's own database.
function ProjectBlock({ title, icon: Icon, accent = "text-primary", to, rows = [], footerLabel, footerValue }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Icon className={`h-4 w-4 ${accent}`} />
        <h3 className="font-semibold text-sm">{title}</h3>
        {to && (
          isExternalHref(to)
            ? <a href={to} className="ml-auto text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                Open <ArrowRight className="h-3 w-3" />
              </a>
            : <Link to={to} className="ml-auto text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                Open <ArrowRight className="h-3 w-3" />
              </Link>
        )}
      </div>
      <div className="flex-1 divide-y">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-semibold">{Number(value || 0).toLocaleString()}</span>
          </div>
        ))}
      </div>
      {footerLabel && (
        <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-4 py-2.5 text-sm">
          <span className="text-muted-foreground">{footerLabel}</span>
          <span className="font-bold">{footerValue}</span>
        </div>
      )}
    </Card>
  );
}
