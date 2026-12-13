import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck, School, GraduationCap, HeartPulse, Wallet, RefreshCw,
  ArrowRight, CheckCircle2, ClipboardList, HeartHandshake, Eye,
  ChevronLeft, ChevronRight,
} from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";
import { PageHeader, StatCard, SectionCard, Loading, EmptyState, StatusBadge, useToast } from "../../components/common.jsx";
import { api } from "../../api/crud.js";
import { useOrgConfig } from "../../context/OrgConfigContext.jsx";
import { getCoreUser } from "../../api/coreClient.js";
import { appUrl } from "../../api/crossApp.js";
import { wakeBackend, withRetry } from "../../api/warmup.js";

// ---------------------------------------------------------------------------
// Super Admin home — deliberately COMPACT so it fits on one screen with no
// wasted vertical scroll. It keeps exactly three things:
//   1. the four top KPI cards,
//   2. the four project breakdown cards (School / PHCTP / Medical / Donations),
//   3. a side-by-side, paginated row (3 items per page) for pending mobile
//      donation approvals and recent online applications.
// The heavy charts and the branch directory list are intentionally NOT here.
// ---------------------------------------------------------------------------

// Each project is its own standalone app, so its card opens that project's live
// site (VITE_*_URL) rather than an internal route.
const SCHOOL_URL = appUrl("school") || "/core/schools";
const TRAINING_URL = appUrl("training") || "/training";
const MEDICAL_URL = appUrl("medical") || "/medical";
const isExternalHref = (href) => /^(https?:)?\/\//i.test(String(href || "").trim());

const PER_PAGE = 3;

export default function OverviewPage() {
  const toast = useToast();
  const { money, date } = useOrgConfig();
  const user = getCoreUser();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(null);
  const [pendingPage, setPendingPage] = useState(1);
  const [appsPage, setAppsPage] = useState(1);

  const [waking, setWaking] = useState(false);
  const [warmingNote, setWarmingNote] = useState(false);

  // The dashboard fans out to the school / training / medical backends. On a
  // cold start the request can fail OR return 200 with zeros (`warming: true`
  // from the API) because a sibling server is still asleep. Both cases are
  // retried automatically (3 retries, exponential backoff) so nobody has to
  // reload the page to see real numbers.
  const fetchDashboard = () =>
    withRetry(() => api.analytics.dashboard(), {
      retries: 3,
      baseDelay: 3000,
      shouldRetry: (res) => Boolean(res?.warming),
    });

  const load = () => {
    let alive = true;
    setLoading(true);
    setWaking(false);
    setWarmingNote(false);
    wakeBackend();
    const t = setTimeout(() => { if (alive) setWaking(true); }, 3500);
    fetchDashboard()
      .then((res) => { if (alive) { setData(res); setWarmingNote(Boolean(res?.warming)); } })
      .catch(() => { if (alive) setData(null); })
      .finally(() => { clearTimeout(t); if (alive) setLoading(false); });
    return () => { alive = false; clearTimeout(t); };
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

  if (loading) return <DashboardSkeleton waking={waking} />;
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

  const { kpis = {}, blocks = {}, pendingDonations = [], recentApplications = [], scope } = data;

  // Paginate both lists (3 per page) so the row never grows tall.
  const pendingPages = Math.max(1, Math.ceil(pendingDonations.length / PER_PAGE));
  const pendingPageSafe = Math.min(pendingPage, pendingPages);
  const pendingSlice = pendingDonations.slice((pendingPageSafe - 1) * PER_PAGE, pendingPageSafe * PER_PAGE);

  const appsPages = Math.max(1, Math.ceil(recentApplications.length / PER_PAGE));
  const appsPageSafe = Math.min(appsPage, appsPages);
  const appsSlice = recentApplications.slice((appsPageSafe - 1) * PER_PAGE, appsPageSafe * PER_PAGE);

  return (
    <div>
      <PageHeader
        title={`Welcome back, ${user?.name || "Admin"}`}
        subtitle={scope === "all-branches" ? "Organisation-wide overview across all branches" : "Overview for your branch"}
        actions={<Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</Button>}
      />

      {warmingNote && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          <RefreshCw className="h-4 w-4 animate-spin" />
          Some project servers are still waking up, so a few figures may show 0 for a moment.
          <Button size="sm" variant="outline" onClick={load}>Refresh now</Button>
        </div>
      )}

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

      {/* Action center — compact, side-by-side, paginated at 3 items per page. */}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="Pending bKash / Nagad Approvals"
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
              <Pager page={pendingPageSafe} pages={pendingPages} onChange={setPendingPage} />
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
              <Pager page={appsPageSafe} pages={appsPages} onChange={setAppsPage} />
            </>
          )}
        </SectionCard>
      </div>

      <p className="mt-6 text-xs text-muted-foreground flex items-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5" /> Signed in as {user?.role} · {user?.project}
        {scope === "branch" && <Badge variant="secondary" className="ml-2">Branch scoped</Badge>}
      </p>
    </div>
  );
}

// Compact pager (Prev / Page X of Y / Next). Hidden when there is a single page.
function Pager({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft className="h-4 w-4" /> Prev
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

// Animated placeholder shown while the first response arrives. After a few
// seconds it explains that the free server is waking up (cold start).
function DashboardSkeleton({ waking }) {
  const pulse = "animate-pulse rounded bg-muted";
  return (
    <div aria-busy="true" aria-label="Loading dashboard">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className={`h-7 w-64 ${pulse}`} />
          <div className={`h-4 w-48 ${pulse}`} />
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className="mb-6 flex items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm"
      >
        <span className="relative inline-flex h-5 w-5 items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-emerald-500/40 animate-ping" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
        <span className="text-muted-foreground">
          {waking
            ? "Waking up the server… the first load can take up to 30 seconds. Your dashboard will appear automatically — no need to reload."
            : "Loading dashboard…"}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="p-5 space-y-3">
            <div className={`h-4 w-28 ${pulse}`} />
            <div className={`h-8 w-24 ${pulse}`} />
            <div className={`h-3 w-32 ${pulse}`} />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 mb-6">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="p-4 space-y-3">
            <div className={`h-4 w-32 ${pulse}`} />
            {[0, 1, 2, 3].map((j) => <div key={j} className={`h-4 w-full ${pulse}`} />)}
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i} className="p-5 space-y-3">
            <div className={`h-5 w-48 ${pulse}`} />
            {[0, 1, 2].map((j) => <div key={j} className={`h-10 w-full ${pulse}`} />)}
          </Card>
        ))}
      </div>
    </div>
  );
}
