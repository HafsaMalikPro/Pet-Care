import {
  Activity, BarChart3, Bell, Bot, Building2, CalendarDays, CalendarRange, ClipboardList, CreditCard, FileText, FlaskConical, Flag, HeartPulse, Home,
  LayoutDashboard, LifeBuoy, MessageSquare, PackageSearch, PawPrint, Pill, Receipt, ScrollText, Settings, ShieldCheck, Sparkles, Star, Stethoscope,
  Syringe, Users, UtensilsCrossed, Warehouse, Scissors, BookOpen, Server, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** clinic permission(s): shown when the member has ANY */
  perms?: string[];
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export const OWNER_NAV: NavGroup[] = [
  { items: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/pets', label: 'My pets', icon: PawPrint },
    { href: '/appointments', label: 'Appointments', icon: CalendarDays },
    { href: '/clinics', label: 'Find a clinic', icon: Building2 },
  ] },
  { label: 'Health', items: [
    { href: '/medical-records', label: 'Medical records', icon: FileText },
    { href: '/vaccinations', label: 'Vaccinations', icon: Syringe },
    { href: '/medications', label: 'Medications', icon: Pill },
    { href: '/preventive-care', label: 'Preventive care', icon: ShieldCheck },
    { href: '/laboratory', label: 'Lab results', icon: FlaskConical },
  ] },
  { label: 'Daily care', items: [
    { href: '/nutrition', label: 'Nutrition & feeding', icon: UtensilsCrossed },
    { href: '/activity', label: 'Weight & activity', icon: Activity },
    { href: '/grooming', label: 'Grooming & dental', icon: Scissors },
    { href: '/caregivers', label: 'Household & caregivers', icon: Users },
  ] },
  { label: 'More', items: [
    { href: '/messages', label: 'Messages', icon: MessageSquare },
    { href: '/billing', label: 'Invoices', icon: Receipt },
    { href: '/reports', label: 'Reports & passport', icon: ScrollText },
    { href: '/assistant', label: 'Care assistant', icon: Bot },
    { href: '/notifications', label: 'Notifications', icon: Bell },
    { href: '/settings', label: 'Settings', icon: Settings },
    { href: '/support', label: 'Help & support', icon: LifeBuoy },
  ] },
];

export const CLINIC_NAV: NavGroup[] = [
  { items: [
    { href: '/clinic/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/clinic/appointments', label: 'Appointments', icon: ClipboardList, perms: ['clinic:appointments.view'] },
    { href: '/clinic/calendar', label: 'Calendar', icon: CalendarRange, perms: ['clinic:appointments.view'] },
    { href: '/clinic/patients', label: 'Patients', icon: PawPrint, perms: ['clinic:patients.view'] },
  ] },
  { label: 'Clinical', items: [
    { href: '/clinic/consultations', label: 'Consultations', icon: Stethoscope, perms: ['clinic:clinical.read'] },
    { href: '/clinic/prescriptions', label: 'Prescriptions', icon: Pill, perms: ['clinic:prescriptions.read'] },
    { href: '/clinic/laboratory', label: 'Laboratory', icon: FlaskConical, perms: ['clinic:lab.order', 'clinic:lab.process', 'clinic:lab.review'] },
    { href: '/clinic/pharmacy', label: 'Pharmacy', icon: PackageSearch, perms: ['clinic:pharmacy.manage'] },
  ] },
  { label: 'Operations', items: [
    { href: '/clinic/billing', label: 'Billing', icon: CreditCard, perms: ['clinic:billing.view'] },
    { href: '/clinic/inventory', label: 'Inventory', icon: Warehouse, perms: ['clinic:inventory.manage'] },
    { href: '/clinic/messages', label: 'Messages', icon: MessageSquare, perms: ['clinic:messages.manage'] },
    { href: '/clinic/reviews', label: 'Reviews', icon: Star, perms: ['clinic:reviews.respond'] },
    { href: '/clinic/reports', label: 'Reports', icon: BarChart3, perms: ['clinic:reports.view'] },
  ] },
  { label: 'Administration', items: [
    { href: '/clinic/doctors', label: 'Doctors & schedules', icon: HeartPulse, perms: ['clinic:doctors.manage'] },
    { href: '/clinic/staff', label: 'Staff', icon: Users, perms: ['clinic:staff.manage'] },
    { href: '/clinic/branches', label: 'Branches & hours', icon: Home, perms: ['clinic:settings.manage'] },
    { href: '/clinic/settings', label: 'Clinic settings', icon: Settings, perms: ['clinic:settings.manage', 'clinic:services.manage'] },
  ] },
];

export const ADMIN_NAV: NavGroup[] = [
  { items: [
    { href: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/users', label: 'Users', icon: Users },
    { href: '/admin/clinics', label: 'Clinics', icon: Building2 },
    { href: '/admin/verification', label: 'Verification', icon: ShieldCheck },
    { href: '/admin/doctors', label: 'Veterinarians', icon: Stethoscope },
  ] },
  { label: 'Platform', items: [
    { href: '/admin/catalogs', label: 'Catalogs', icon: BookOpen },
    { href: '/admin/drug-interactions', label: 'Drug interactions', icon: Pill },
    { href: '/admin/subscriptions', label: 'Access tiers', icon: Sparkles },
    { href: '/admin/reviews', label: 'Reviews', icon: Star },
    { href: '/admin/content', label: 'Content', icon: FileText },
    { href: '/admin/support', label: 'Support', icon: LifeBuoy },
    { href: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { href: '/admin/audit-logs', label: 'Audit logs', icon: ScrollText },
    { href: '/admin/system', label: 'System health', icon: Server },
    { href: '/admin/settings', label: 'Settings & flags', icon: Flag },
  ] },
];

/**
 * Groups and items the member may see. Items with `perms` need ANY of them; groups left empty are dropped.
 * `permissions` undefined = no clinic filtering (owner/admin navigation). This is UX only: the API enforces access.
 */
export function visibleNav(groups: NavGroup[], permissions?: string[]): NavGroup[] {
  return groups
    .map((g) => ({ ...g, items: g.items.filter((it) => !it.perms || !permissions || it.perms.some((p) => permissions.includes(p))) }))
    .filter((g) => g.items.length > 0);
}

/**
 * Whether the member may open `pathname` directly: the longest nav entry that prefixes the path decides, with the same
 * any-of rule as the sidebar. Pages without a nav entry, or entries without `perms`, are allowed. UX only: the API
 * enforces access; this keeps a direct URL from rendering a half-empty page for someone it is hidden from.
 */
export function pageAllowed(groups: NavGroup[], pathname: string, permissions: string[]): boolean {
  const items = groups.flatMap((g) => g.items).filter((it) => pathname === it.href || pathname.startsWith(`${it.href}/`));
  const best = items.sort((a, b) => b.href.length - a.href.length)[0];
  return !best?.perms || best.perms.some((p) => permissions.includes(p));
}
