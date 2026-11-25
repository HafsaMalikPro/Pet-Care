import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, CLINIC_NAV, OWNER_NAV, visibleNav } from './nav';

const hrefs = (groups: ReturnType<typeof visibleNav>) => groups.flatMap((g) => g.items.map((i) => i.href));

describe('Role-based navigation', () => {
  it('a receptionist sees scheduling and patients, not clinical, billing or admin areas', () => {
    const h = hrefs(visibleNav(CLINIC_NAV, ['clinic:appointments.view', 'clinic:patients.view']));
    expect(h).toEqual(['/clinic/dashboard', '/clinic/appointments', '/clinic/calendar', '/clinic/patients']);
  });
  it('drops groups with nothing visible', () => {
    const groups = visibleNav(CLINIC_NAV, ['clinic:billing.view']);
    expect(groups.map((g) => g.label)).toEqual([undefined, 'Operations']);
  });
  it('an item needing any of several permissions appears with just one', () => {
    expect(hrefs(visibleNav(CLINIC_NAV, ['clinic:lab.review']))).toContain('/clinic/laboratory');
    expect(hrefs(visibleNav(CLINIC_NAV, ['clinic:services.manage']))).toContain('/clinic/settings');
  });
  it('owner and admin navigation is not filtered by clinic permissions', () => {
    expect(hrefs(visibleNav(OWNER_NAV))).toHaveLength(OWNER_NAV.flatMap((g) => g.items).length);
    expect(hrefs(visibleNav(ADMIN_NAV))).toContain('/admin/audit-logs');
  });
  it('offers no payment destinations (payments are out of scope)', () => {
    const all = [...OWNER_NAV, ...CLINIC_NAV, ...ADMIN_NAV].flatMap((g) => g.items.map((i) => `${i.href} ${i.label}`)).join(' ');
    expect(all).not.toMatch(/pay(ment)?s?\b|checkout|stripe/i);
  });
});

describe('pageAllowed (direct URL access in the clinic workspace)', () => {
  it('follows the same permissions as the sidebar, including nested pages', async () => {
    const { CLINIC_NAV, pageAllowed } = await import('./nav');
    const admin = ['clinic:settings.manage', 'clinic:prescriptions.read', 'clinic:inventory.manage'];
    expect(pageAllowed(CLINIC_NAV, '/clinic/pharmacy', admin)).toBe(false);
    expect(pageAllowed(CLINIC_NAV, '/clinic/pharmacy', ['clinic:pharmacy.manage'])).toBe(true);
    expect(pageAllowed(CLINIC_NAV, '/clinic/consultations/123', ['clinic:prescriptions.read'])).toBe(false);
    expect(pageAllowed(CLINIC_NAV, '/clinic/consultations/123', ['clinic:clinical.read'])).toBe(true);
    expect(pageAllowed(CLINIC_NAV, '/clinic/dashboard', [])).toBe(true);
    expect(pageAllowed(CLINIC_NAV, '/clinic/unknown-page', [])).toBe(true);
  });
});
