import { Outlet } from "react-router-dom";
import {
  LayoutDashboard, Globe2, HeartHandshake, ClipboardList, Mail, Settings,
  School, GraduationCap, Stethoscope, ExternalLink, Building2,
  User,
} from "lucide-react";
import PortalLayout from "../../layouts/PortalLayout.jsx";
import { moduleUrl } from "../../api/crossApp.js";

// ---------------------------------------------------------------------------
// Chairman / Organization Master Super Admin shell.
//
// This console is deliberately CLEAN and high-level only. Each project's own
// Super Admin owns 100% of their project's creation/editing (branches, users,
// courses/doctors, landing-page CMS) inside their OWN standalone app — so the
// Chairman sidebar no longer duplicates that project-level CRUD. It keeps only
// Chairman-level controls:
//   Overview (cross-project analytics) · Main Website CMS · Donations &
//   Verification · Notices & Messages · Projects switcher.
//
// "Open module" (and the Projects group) hands off to each programme's OWN
// standalone app (School / PHCTP / PHCP) with a single sign-on token.
// ---------------------------------------------------------------------------

const MODULES = [
  { key: "school", label: "School (GFMSC)" },
  { key: "training", label: "Training (PHCTP)" },
  { key: "medical", label: "Medical (PHCP)" },
];

export const CORE_NAV_GROUPS = [
  {
    label: "Overview",
    items: [{ to: "/core", label: "Dashboard", icon: LayoutDashboard, end: true }],
  },
  {
    label: "Main Website CMS",
    items: [
      { to: "/core/cms?slug=home", label: "Main GBSKS Page", icon: Globe2 },
      { to: "/core/organization", label: "Brand & Footer", icon: Settings },
      { to: "/core/branches", label: "Branches", icon: Building2 },
    ],
  },
  {
    label: "Donations & Verification",
    items: [
      { to: "/core/donations", label: "Donations & TrxID", icon: HeartHandshake },
      { to: "/core/applications", label: "Applications", icon: ClipboardList },
    ],
  },
  {
    label: "Notices & Messages",
    items: [{ to: "/core/messages", label: "Messages", icon: Mail }],
  },
  {
    label: "Projects",
    items: [
      { to: moduleUrl.school("/"), label: "School (GFMSC)", icon: School, external: true },
      { to: moduleUrl.training("/"), label: "Training (PHCTP)", icon: GraduationCap, external: true },
      { to: moduleUrl.medical("/"), label: "Medical (PHCP)", icon: Stethoscope, external: true },
    ],
  },
  {
    label: "Account",
    items: [{ to: "/core/profile", label: "My Profile", icon: User }],
  },
];

export default function CoreLayout() {
  return (
    <PortalLayout profilePath="/core/profile" title="Super Admin" subtitle="GBSKS Enterprise Console" accent="emerald" navGroups={CORE_NAV_GROUPS}>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Open module</span>
        {MODULES.map((m) => (
          <a
            key={m.key}
            href={moduleUrl[m.key]("/")}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-sm font-medium hover:bg-accent"
          >
            <ExternalLink className="h-3.5 w-3.5" /> {m.label}
          </a>
        ))}
      </div>
      <Outlet />
    </PortalLayout>
  );
}
