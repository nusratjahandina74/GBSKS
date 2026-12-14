import { Outlet } from "react-router-dom";
import {
  LayoutDashboard, ShieldCheck, BookOpen, CalendarDays, Users, ClipboardCheck, CalendarCheck,
  FileSpreadsheet, Wallet, Award,
  User,
} from "lucide-react";
import PortalLayout from "../../layouts/PortalLayout.jsx";

// ---------------------------------------------------------------------------
// Vocational Training portal shell. Nests every /training/* screen inside the
// shared PortalLayout with the training navigation.
// ---------------------------------------------------------------------------

export const TRAINING_NAV = [
  { to: "/training", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/training/overview", label: "Project Super Admin", icon: ShieldCheck },
  { to: "/training/courses", label: "Courses", icon: BookOpen },
  { to: "/training/batches", label: "Batches & Schedule", icon: CalendarDays },
  { to: "/training/trainees", label: "Trainees", icon: Users },
  { to: "/training/enrollments", label: "Enrollments", icon: ClipboardCheck },
  { to: "/training/attendance", label: "Attendance", icon: CalendarCheck },
  { to: "/training/assessments", label: "Assessments", icon: FileSpreadsheet },
  { to: "/training/fees", label: "Fee Collection", icon: Wallet },
  { to: "/training/certificates", label: "Certificates", icon: Award },
  { to: "/training/profile", label: "My Profile", icon: User },
];

export default function TrainingLayout() {
  return (
    <PortalLayout profilePath="/training/profile" title="Training" subtitle="Vocational Training Portal" accent="emerald" navItems={TRAINING_NAV}>
      <Outlet />
    </PortalLayout>
  );
}
