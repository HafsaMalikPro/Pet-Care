/**
 * Realistic QA data for an ISOLATED test environment, created only through the public API (like a real client).
 *
 *   QA_API=http://localhost:4000 QA_OUT=/path/qa-accounts.json npx tsx scripts/qa-seed.ts
 *
 * Refuses to run against anything but localhost. Needs the API's "log" email driver (verification links are read
 * from ~/.petcare/mail) and the demo seed (admin@demo.petcare.local for content and clinic verification).
 * Honours rate limits (waits for Retry-After) instead of loosening them.
 */
import { createHash, createHmac, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const API = (process.env.QA_API ?? 'http://localhost:4000').replace(/\/+$/, '') + '/api/v1';
const OUT = process.env.QA_OUT ?? join(process.cwd(), 'qa-accounts.json');
const PASSWORD = process.env.QA_PASSWORD ?? 'Harbour-Lantern-57';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'DemoPassword123';
if (!/^https?:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+(\.[a-z0-9-]+)*\.localhost)(:\d+)?\//.test(API + '/')) throw new Error(`QA seed only runs against localhost or *.localhost (got ${API})`);

type Json = Record<string, unknown>;
interface Session { email: string; token: string; id: string; name: string }
const log = (...a: unknown[]) => console.log('•', ...a);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const dayIso = (n: number) => daysAgo(-n).toISOString().slice(0, 10);

async function call<T = Json>(method: string, path: string, opts: { token?: string; clinic?: string; body?: unknown; expect?: number[]; idem?: boolean } = {}): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.clinic) headers['X-Clinic-Id'] = opts.clinic;
    if (opts.idem) headers['Idempotency-Key'] = randomUUID();
    const res = await fetch(API + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    if (res.status === 429) {
      const wait = (Number(res.headers.get('retry-after') ?? 20) + 1) * 1000;
      log(`rate limited on ${method} ${path}; waiting ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const text = await res.text();
    const body = text ? JSON.parse(text) : {};
    if (!(opts.expect ?? [200, 201, 202]).includes(res.status)) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 400)}`);
    return (body.data ?? body) as T;
  }
  throw new Error(`${method} ${path}: still rate limited`);
}

/** Production-like stacks send real email over SMTP: read it from Mailpit's API (QA_MAILPIT_URL, e.g. http://localhost:8025). */
async function mailpitToken(base: string, email: string, since: number, subject = /verify/i): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=20`)).json()) as { messages: { ID: string; Subject: string; Created: string }[] };
    for (const m of list.messages ?? []) {
      if (!subject.test(m.Subject) || Date.parse(m.Created) < since - 5000) continue;
      const msg = (await (await fetch(`${base}/api/v1/message/${m.ID}`)).json()) as { Text: string };
      const t = /token=([^\s&]+)/.exec(msg.Text);
      if (t) return decodeURIComponent(t[1]);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no ${subject} email for ${email} in Mailpit`);
}

async function verificationToken(email: string, since: number): Promise<string> {
  if (process.env.QA_MAILPIT_URL) return mailpitToken(process.env.QA_MAILPIT_URL, email, since);
  const dir = join(homedir(), '.petcare', 'mail');
  for (let i = 0; i < 60; i++) {
    const files = (await fs.readdir(dir).catch(() => [] as string[])).sort().reverse().slice(0, 300).filter((n) => Number(n.split('-')[0]) >= since);
    for (const f of files) {
      const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8')) as { to: string; subject: string; text: string };
      const t = m.to === email && /verify/i.test(m.subject) ? /token=([^\s&]+)/.exec(m.text) : null;
      if (t) return decodeURIComponent(t[1]);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no verification email for ${email}`);
}

async function user(firstName: string, lastName: string, key: string, timezone = 'Europe/London'): Promise<Session> {
  const email = `qa.${key}@qa.petcare.test`;
  const since = Date.now();
  await call('POST', '/auth/register', { body: { email, password: PASSWORD, firstName, lastName, timezone, acceptTerms: true } });
  const token = await verificationToken(email, since);
  if (token) await call('POST', '/auth/verify-email', { body: { token }, expect: [200, 201, 400, 404, 409, 410] });
  const login = await call<{ accessToken: string; user: { id: string } }>('POST', '/auth/login', { body: { email, password: PASSWORD } });
  return { email, token: login.accessToken, id: login.user.id, name: `${firstName} ${lastName}` };
}
// ── Platform-admin MFA (production requires it: ADMIN_MFA_REQUIRED) ──
let adminTotpSecret: string | null = process.env.QA_ADMIN_TOTP_SECRET ?? null;
let lastTotpStep = 0;
function totpCode(secretB32: string, step: number): string {
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const bytes: number[] = [];
  for (const ch of secretB32.replace(/=+$/, '').toUpperCase()) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; } }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}
/** A code from a time step not used yet (the server rejects a reused step). */
async function freshTotp(secret: string): Promise<string> {
  let step = Math.floor(Date.now() / 30_000);
  if (step <= lastTotpStep) { await new Promise((r) => setTimeout(r, (lastTotpStep + 1) * 30_000 - Date.now() + 250)); step = lastTotpStep + 1; }
  lastTotpStep = step;
  return totpCode(secret, step);
}
async function adminStepUp(admin: Session) {
  await call('POST', '/auth/step-up', { token: admin.token, body: { password: DEMO_PASSWORD, ...(adminTotpSecret ? { mfaCode: await freshTotp(adminTotpSecret) } : {}) } });
}
/** Enrols the demo admin in TOTP through the API when the deployment requires admin MFA. */
async function ensureAdminMfa(admin: Session) {
  const probe = await call<{ error?: { code: string } }>('GET', '/admin/analytics', { token: admin.token, expect: [200, 403] });
  if (probe?.error?.code !== 'ADMIN_MFA_REQUIRED') return;
  log('enrolling the demo admin in two-factor authentication (required in production)');
  await adminStepUp(admin);
  const setup = await call<{ secret: string }>('POST', '/auth/mfa/setup', { token: admin.token, body: {} });
  adminTotpSecret = setup.secret;
  await call('POST', '/auth/mfa/enable', { token: admin.token, body: { code: await freshTotp(setup.secret) } });
}
async function demo(email: string): Promise<Session> {
  const body = { email, password: DEMO_PASSWORD, ...(adminTotpSecret && email.startsWith('admin@') ? { mfaCode: await freshTotp(adminTotpSecret) } : {}) };
  const login = await call<{ accessToken: string; user: { id: string } }>('POST', '/auth/login', { body });
  return { email, token: login.accessToken, id: login.user.id, name: email };
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
async function upload(initPath: string, completePath: (id: string) => string, meta: Json, s: Session, clinic?: string) {
  const init = await call<{ document: { id: string }; version: number; upload: { url: string } }>('POST', initPath, { token: s.token, clinic, body: { ...meta, fileName: `${String(meta.title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') } });
  const put = await fetch(init.upload.url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: PDF });
  if (!put.ok) throw new Error(`upload PUT ${put.status}`);
  await call('POST', completePath(init.document.id), { token: s.token, clinic, body: {} });
  return init.document.id;
}

async function main() {
  const admin = await demo('admin@demo.petcare.local');
  await ensureAdminMfa(admin);
  const accounts: Json[] = [];
  const remember = (s: Session, role: string, notes = '') => accounts.push({ name: s.name, email: s.email, password: PASSWORD, role, notes });

  // ── People ────────────────────────────────────────────────────────────
  log('registering and verifying users');
  const amelia = await user('Amelia', 'Hart', 'amelia');
  const rahul = await user('Rahul', 'Mehta', 'rahul');
  const sofia = await user('Sofía', 'Rossi', 'sofia');
  const daniel = await user('Daniel', "O'Connor", 'daniel');
  const zoe = await user('Zoë', 'Bennett', 'zoe');
  const hannah = await user('Hannah', 'Kim', 'hannah'); // empty-state owner: no pets
  const liam = await user('Liam', 'Walsh', 'liam'); // pet sitter for Amelia
  const grace = await user('Grace', 'Adeyemi', 'grace'); // clinic admin, Riverside
  const priya = await user('Priya', 'Nair', 'priya'); // vet, Riverside
  const tom = await user('Tom', 'Fletcher', 'tom'); // reception, Riverside
  const ana = await user('Ana', 'Silva', 'ana'); // lab technician, Riverside
  const marcus = await user('Marcus', 'Lee', 'marcus'); // pharmacist, Riverside
  const ewan = await user('Ewan', 'Campbell', 'ewan'); // clinic admin + vet, Northern Paws
  for (const [s, r, n] of [[amelia, 'Pet owner', '3 pets, household with a pet sitter, full care history'], [rahul, 'Pet owner', '2 pets, appointments and lab results'], [sofia, 'Pet owner', '1 cat, invoices and reviews'], [daniel, 'Pet owner', '1 rabbit, large weight/activity history'], [zoe, 'Pet owner', '1 dog shared with Northern Paws'], [hannah, 'Pet owner', 'No pets (empty states)'], [liam, 'Pet sitter (household)', 'Time-limited access to Amelia\'s dogs'], [grace, 'Clinic admin', 'Riverside Veterinary Hospital'], [priya, 'Veterinarian', 'Riverside Veterinary Hospital'], [tom, 'Receptionist', 'Riverside Veterinary Hospital'], [ana, 'Lab technician', 'Riverside Veterinary Hospital'], [marcus, 'Pharmacist', 'Riverside Veterinary Hospital'], [ewan, 'Clinic admin + veterinarian', 'Northern Paws Clinic']] as const) remember(s, r, n);

  // ── Clinics ───────────────────────────────────────────────────────────
  async function clinic(owner: Session, name: string, city: string, lat: number, lng: number, services: [string, string, number, number][]) {
    const c = await call<{ id: string }>('POST', '/clinics', { token: owner.token, body: { name, legalName: `${name} Ltd`, registrationNumber: `RCVS-${Math.floor(Math.random() * 90000 + 10000)}`, country: 'GB', email: `hello@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, phone: '+44 20 7946 0000', currency: 'GBP', responsibleVetName: owner.name, iAmVeterinarian: true, mainBranch: { name: `${city} main`, addressLine1: `${Math.floor(Math.random() * 200) + 1} High Street`, city, postalCode: 'AB1 2CD', country: 'GB', timezone: 'Europe/London', latitude: lat, longitude: lng, phone: '+44 20 7946 0000' } } });
    const login = await call<{ accessToken: string }>('POST', '/auth/login', { body: { email: owner.email, password: PASSWORD } });
    owner.token = login.accessToken;
    const H = { token: owner.token, clinic: c.id };
    const profile = await call<{ branches: { id: string }[] }>('GET', '/clinic/profile', H);
    const branchId = profile.branches[0].id;
    await call('PATCH', '/clinic/profile', { ...H, body: { description: `${name} is a friendly, fully equipped small-animal practice in ${city} with in-house laboratory and pharmacy.`, facilities: ['Digital X-ray', 'In-house laboratory', 'Pharmacy', 'Parking'], emergencyServices: true } });
    await call('PUT', `/clinic/branches/${branchId}/opening-hours`, { ...H, body: { days: Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, isClosed: d === 0, opensAt: '08:00', closesAt: '19:00' })) } });
    await call('PUT', '/clinic/settings', { ...H, body: { minLeadTimeMinutes: 0, maxAdvanceDays: 60, requireConfirmation: true, allowOwnerReschedule: true } });
    const svc: string[] = [];
    for (const [sname, cat, mins, price] of services) svc.push((await call<{ id: string }>('POST', '/clinic/services', { ...H, body: { name: sname, category: cat, durationMinutes: mins, price, supportedSpecies: ['DOG', 'CAT', 'RABBIT'] } })).id);
    const doctors = await call<{ id: string }[]>('GET', '/clinic/doctors', H);
    const doctorId = doctors[0].id;
    await call('PATCH', `/clinic/doctors/${doctorId}`, { ...H, body: { acceptsOnlineBooking: true, specializations: ['General practice'], bio: 'Qualified in 2014; special interest in preventive medicine.', experienceYears: 11 } });
    await call('PUT', `/clinic/doctors/${doctorId}/schedule`, { ...H, body: { rows: Array.from({ length: 6 }, (_, i) => ({ branchId, dayOfWeek: i + 1, startTime: '08:30', endTime: '18:30', slotMinutes: 30 })) } });
    await upload('/clinic/verification/documents', (id) => `/clinic/verification/documents/${id}/versions/1/complete`, { title: 'Practice registration certificate' }, owner, c.id);
    await call('POST', '/clinic/verification/submit', { ...H, body: {} });
    await adminStepUp(admin);
    await call('POST', `/admin/clinics/${c.id}/verification`, { token: admin.token, body: { action: 'START_REVIEW', notes: 'Documents received' }, expect: [200, 409] });
    await call('POST', `/admin/clinics/${c.id}/verification`, { token: admin.token, body: { action: 'APPROVE', notes: 'Registration checked against the RCVS register' } });
    return { id: c.id, branchId, services: svc, doctorId, H };
  }
  log('registering and verifying clinics');
  const riverside = await clinic(grace, 'Riverside Veterinary Hospital', 'London', 51.5072, -0.1276, [['Consultation', 'Consultation', 30, 55], ['Annual vaccination', 'Vaccination', 30, 65], ['Dental scale and polish', 'Dental', 60, 240], ['Blood panel', 'Laboratory', 30, 95]]);
  const northern = await clinic(ewan, 'Northern Paws Clinic', 'Manchester', 53.4808, -2.2426, [['Consultation', 'Consultation', 20, 48], ['Nurse clinic', 'Consultation', 20, 30], ['Microchipping', 'Other', 15, 25]]);
  const R = riverside.H;
  // Staff with distinct roles; Priya is a second vet with her own schedule.
  for (const [s, roles] of [[priya, ['VETERINARIAN']], [tom, ['RECEPTIONIST']], [ana, ['LAB_TECHNICIAN']], [marcus, ['PHARMACIST']]] as const) await call('POST', '/clinic/staff', { ...R, body: { email: s.email, roles } });
  // Adding a VETERINARIAN to the staff creates their (linked) doctor profile; complete that one instead of adding another.
  const staff = await call<{ id: string; email: string; doctor: { id: string } | null }[]>('GET', '/clinic/staff', R);
  const priyaDoctor = staff.find((m) => m.email === priya.email)?.doctor;
  if (!priyaDoctor) throw new Error('expected an automatic doctor profile for the veterinarian');
  await call('PATCH', `/clinic/doctors/${priyaDoctor.id}`, { ...R, body: { displayName: 'Dr Priya Nair', bio: 'Feline medicine and internal medicine.', experienceYears: 8, specializations: ['Feline medicine', 'Internal medicine'], acceptsOnlineBooking: true } });
  await call('PUT', `/clinic/doctors/${priyaDoctor.id}/schedule`, { ...R, body: { rows: Array.from({ length: 5 }, (_, i) => ({ branchId: riverside.branchId, dayOfWeek: i + 1, startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00', slotMinutes: 30 })) } });
  await call('POST', `/clinic/doctors/${priyaDoctor.id}/credentials`, { ...R, body: { type: 'LICENSE', title: 'RCVS registration', licenseNumber: 'RCVS-7781234', country: 'GB' } });
  await call('POST', '/clinic/holidays', { ...R, body: { date: dayIso(40), name: 'Staff training day' } });
  await call('POST', '/clinic/departments', { ...R, body: { name: 'Surgery' } });
  await call('POST', '/clinic/departments', { ...R, body: { name: 'Diagnostic imaging' } });

  // Inventory: enough items to paginate, some low stock, some expiring.
  log('stocking inventory');
  const meds = [['Meloxicam 1.5 mg/ml oral suspension 10 ml', 'MEDICATION', 'bottle'], ['Amoxicillin/clavulanate 250 mg tablets', 'MEDICATION', 'tablet'], ['Carprofen 50 mg tablets', 'MEDICATION', 'tablet'], ['Maropitant 16 mg tablets', 'MEDICATION', 'tablet'], ['Fipronil spot-on (medium dog)', 'MEDICATION', 'pipette'], ['Milbemycin/praziquantel tablets', 'MEDICATION', 'tablet'], ['DHPPi vaccine', 'VACCINE', 'dose'], ['Feline RCP vaccine', 'VACCINE', 'dose'], ['Rabies vaccine', 'VACCINE', 'dose'], ['Sterile gauze swabs 10 cm', 'SUPPLY', 'pack'], ['Surgical gloves size M', 'SUPPLY', 'box'], ['Elizabethan collar 20 cm', 'SUPPLY', 'unit'], ['Renal support diet 2 kg', 'FOOD', 'bag'], ['Hypoallergenic diet 1.5 kg', 'FOOD', 'bag']] as const;
  const stock: Record<string, string> = {};
  for (let i = 0; i < 28; i++) {
    const [name, category, unit] = meds[i % meds.length];
    const label = i < meds.length ? name : `${name} (branch stock ${Math.floor(i / meds.length) + 1})`;
    const item = await call<{ id: string }>('POST', '/clinic/inventory', { ...R, body: { sku: `RVH-${String(i + 1).padStart(4, '0')}`, name: label, category, unit, reorderLevel: 10, unitCost: 1.5 + i, unitPrice: 3 + i * 1.75 } });
    stock[label] = item.id;
    const qty = i % 5 === 0 ? 4 : 40 + i; // every fifth item below its reorder level
    await call('POST', `/clinic/inventory/${item.id}/receive`, { ...R, body: { lotNumber: `LOT${2026}${i}`, quantity: qty, expiryDate: i % 7 === 0 ? dayIso(20) : dayIso(400), unitCost: 1.5 + i } });
  }

  // ── Content (blog, library, help) ────────────────────────────────────
  log('publishing content');
  const articles: [string, string, string, string, string, string?][] = [
    ['BLOG', 'welcome-to-petcare', 'Welcome to PetCare', 'News', 'How PetCare keeps your pet’s records, reminders and appointments in one place.'],
    ['BLOG', 'preparing-for-your-first-vet-visit', 'Preparing for your first vet visit', 'Tips', 'A short checklist so the first appointment goes smoothly for you and your pet.'],
    ['BLOG', 'summer-heat-safety', 'Keeping pets safe in summer heat', 'Seasonal', 'Signs of heatstroke, safe walking times and how to keep indoor pets cool.'],
    ['BLOG', 'how-reminders-work', 'How PetCare reminders work', 'Product', 'Vaccination, medication and follow-up reminders, quiet hours and channels explained.'],
    ['BLOG', 'adopting-a-senior-pet', 'Adopting a senior pet', 'Stories', 'What to expect, which checks to book, and why older pets make wonderful companions.'],
    ['LIBRARY', 'dental-care-at-home', 'Dental care at home', 'Dental', 'Daily brushing, safe chews and when to book a professional cleaning.', 'WSAVA Global Dental Guidelines (2020)'],
    ['LIBRARY', 'healthy-weight-for-dogs', 'Keeping your dog at a healthy weight', 'Nutrition', 'Body condition scoring, portion control and exercise for a healthy weight.', 'WSAVA Global Nutrition Guidelines (2011)'],
    ['HELP', 'sharing-records-with-a-clinic', 'Sharing records with a clinic', 'Records', 'How to give a clinic access to your pet’s history, and how to take it back.'],
  ];
  for (const [type, slug, title, category, excerpt, source] of articles) {
    const body = `${excerpt}\n\n## In short\n- Keep records up to date after every visit.\n- Ask your veterinarian about anything that worries you.\n- PetCare never replaces a clinical examination.\n\n## More detail\n${title} is one of the most common questions owners ask. This article summarises the practical steps and links to your clinic for advice specific to your pet.`;
    const a = await call<{ id: string }>('POST', '/admin/content', { token: admin.token, body: { type, slug: `${slug}-${Date.now().toString(36)}`, title, excerpt, body, category, ...(source ? { source } : {}) } });
    await call('POST', `/admin/content/${a.id}/status`, { token: admin.token, body: { status: 'PUBLISHED' } });
  }

  // ── Pets and owner records ────────────────────────────────────────────
  log('creating pets and health records');
  const breeds = async (code: string) => (await call<{ id: string; name: string }[]>('GET', `/species/${code}/breeds`)).map((b) => b.id);
  const [dogBreeds, catBreeds] = [await breeds('DOG'), await breeds('CAT')];
  async function pet(o: Session, body: Json) { return call<{ id: string; name: string }>('POST', '/pets', { token: o.token, body }); }
  const bella = await pet(amelia, { name: 'Bella', speciesCode: 'DOG', breedId: dogBreeds[0], gender: 'FEMALE', dateOfBirth: '2019-04-12', weightKg: 24.5, neuterStatus: 'NEUTERED', color: 'Golden', microchipNumber: `985112${Date.now().toString().slice(-9)}`, targetWeightKg: 23, dailyActivityGoalMin: 60, specialCareInstructions: 'Nervous during nail trims; reward with treats.' });
  const max = await pet(amelia, { name: 'Max', speciesCode: 'DOG', breedId: dogBreeds[3] ?? dogBreeds[0], gender: 'MALE', dateOfBirth: '2024-02-01', weightKg: 12.2, neuterStatus: 'INTACT', color: 'Black and tan' });
  const luna = await pet(amelia, { name: 'Luna', speciesCode: 'CAT', breedId: catBreeds[0], gender: 'FEMALE', dateOfBirth: '2016-09-30', weightKg: 4.1, neuterStatus: 'NEUTERED', color: 'Tabby', dietaryRestrictions: 'Renal diet only' });
  const milo = await pet(rahul, { name: 'Milo', speciesCode: 'CAT', breedId: catBreeds[2] ?? catBreeds[0], gender: 'MALE', dateOfBirth: '2021-06-15', weightKg: 5.3, neuterStatus: 'NEUTERED' });
  const rocky = await pet(rahul, { name: 'Rocky', speciesCode: 'DOG', breedText: 'Labrador cross', gender: 'MALE', estimatedAgeMonths: 84, weightKg: 31.8, neuterStatus: 'NEUTERED' });
  const coco = await pet(sofia, { name: 'Coco', speciesCode: 'CAT', gender: 'FEMALE', dateOfBirth: '2022-11-03', weightKg: 3.6 });
  const thumper = await pet(daniel, { name: 'Thumper', speciesCode: 'RABBIT', gender: 'MALE', dateOfBirth: '2023-03-20', weightKg: 2.1, foodPreferences: 'Timothy hay, fresh greens' });
  const biscuit = await pet(zoe, { name: 'Biscuit', speciesCode: 'DOG', breedText: 'Cocker spaniel', gender: 'MALE', dateOfBirth: '2020-08-08', weightKg: 14.9 });
  const A = { token: amelia.token };
  await call('POST', `/pets/${bella.id}/allergies`, { ...A, body: { allergen: 'Chicken protein', reaction: 'Itchy skin and ear infections', severity: 'MODERATE' } });
  await call('POST', `/pets/${luna.id}/conditions`, { ...A, body: { name: 'Chronic kidney disease (IRIS stage 2)', status: 'MANAGED', diagnosedAt: '2025-02-10' } });
  await call('POST', `/pets/${bella.id}/insurance`, { ...A, body: { provider: 'PetGuard Lifetime', policyNumber: 'PGL-448812', coverage: 'Lifetime cover, £7,000 per year', validFrom: '2025-04-01', validTo: '2026-12-31', contactPhone: '+44 800 000 1234' } });
  await call('POST', `/pets/${bella.id}/emergency-contacts`, { ...A, body: { name: 'James Hart', relationship: 'Partner', phone: '+44 7700 900123' } });
  // vaccinations: up to date, due soon and overdue
  await call('POST', `/pets/${bella.id}/vaccinations`, { ...A, body: { vaccineName: 'DHPPi', administeredAt: '2025-12-02', nextDueAt: dayIso(10), clinicName: 'Riverside Veterinary Hospital', batchNumber: 'DH2291' } });
  await call('POST', `/pets/${bella.id}/vaccinations`, { ...A, body: { vaccineName: 'Leptospirosis L4', administeredAt: '2024-10-01', nextDueAt: '2025-10-01' } });
  await call('POST', `/pets/${luna.id}/vaccinations`, { ...A, body: { vaccineName: 'Feline RCP', administeredAt: '2026-03-15', nextDueAt: '2027-03-15' } });
  // weight & activity trends (large series for Daniel's rabbit)
  for (let i = 8; i >= 1; i--) await call('POST', `/pets/${bella.id}/weight`, { ...A, body: { weightKg: Number((25.6 - (8 - i) * 0.15).toFixed(2)), measuredAt: daysAgo(i * 14).toISOString() } });
  for (let i = 60; i >= 1; i--) await call('POST', `/pets/${thumper.id}/weight`, { token: daniel.token, body: { weightKg: Number((1.8 + (60 - i) * 0.005).toFixed(3)), measuredAt: daysAgo(i * 3).toISOString(), notes: i % 10 === 0 ? 'Monthly check' : undefined } });
  for (let d = 13; d >= 0; d--) await call('POST', `/pets/${bella.id}/activity`, { ...A, body: { type: d % 3 ? 'WALK' : 'PLAY', startedAt: new Date(daysAgo(d).setUTCHours(7, 30, 0, 0)).toISOString(), durationMinutes: 35 + (d % 4) * 10, distanceKm: d % 3 ? 2.5 + (d % 2) : undefined } }).catch(() => undefined);
  for (let d = 30; d >= 1; d--) await call('POST', `/pets/${thumper.id}/activity`, { token: daniel.token, body: { type: 'PLAY', startedAt: daysAgo(d).toISOString(), durationMinutes: 20 + (d % 5) * 5 } });
  await call('POST', `/pets/${bella.id}/feeding-plans`, { ...A, body: { foodName: 'Hypoallergenic adult kibble', foodType: 'DRY', portionAmount: 160, portionUnit: 'g', timesOfDay: ['07:30', '18:00'], remindersEnabled: true } });
  await call('POST', `/pets/${bella.id}/feeding-logs`, { ...A, body: { fedAt: daysAgo(0.2).toISOString(), foodName: 'Hypoallergenic adult kibble', amount: 160, unit: 'g' } });
  await call('POST', `/pets/${luna.id}/nutrition-logs`, { ...A, body: { date: '2025-02-12', kind: 'DIET_CHANGE', description: 'Switched to a renal support diet after kidney disease diagnosis.' } });
  await call('POST', `/pets/${bella.id}/grooming`, { ...A, body: { type: 'NAIL_TRIM', performedAt: daysAgo(12).toISOString(), performedBy: 'Paws & Claws Grooming', nextDueAt: dayIso(30) } });
  await call('POST', `/pets/${bella.id}/dental`, { ...A, body: { type: 'BRUSHING', performedAt: daysAgo(1).toISOString(), nextDueAt: dayIso(1) } });
  await call('POST', `/pets/${luna.id}/medications`, { ...A, body: { prescriberName: 'Dr Patel, Old Town Vets', items: [{ medicationName: 'Benazepril', strength: '2.5 mg', dosage: '1/2 tablet', route: 'Oral', frequency: 'Once daily', timesOfDay: ['08:00'], startDate: dayIso(-30) }] } });
  await call('POST', `/pets/${bella.id}/medical-records`, { ...A, body: { recordType: 'NOTE', title: 'Limping after beach walk', occurredAt: daysAgo(20).toISOString(), summary: 'Mild limp on right fore for one day; resolved with rest.' } });
  await upload(`/pets/${bella.id}/documents`, (id) => `/documents/${id}/versions/1/complete`, { title: 'Previous vet history (Old Town Vets)', category: 'MEDICAL_RECORD' }, amelia);

  // Household: Liam is a pet sitter for the dogs for two weeks.
  log('household and caregiver access');
  const [hh] = await call<{ id: string }[]>('GET', '/households', A);
  await call('PATCH', `/households/${hh.id}`, { ...A, body: { name: 'The Hart household' } });
  const invitedAt = Date.now();
  await call('POST', `/households/${hh.id}/invitations`, { ...A, body: { email: liam.email, role: 'PET_SITTER', petIds: [bella.id, max.id], permissions: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS', 'VIEW_MEDICAL_RECORDS'], accessExpiresAt: daysAgo(-14).toISOString() } });
  const inviteMail = async () => {
    if (process.env.QA_MAILPIT_URL) return mailpitToken(process.env.QA_MAILPIT_URL, liam.email, invitedAt, /shared pet care|invit/i);
    const dir = join(homedir(), '.petcare', 'mail');
    for (let i = 0; i < 60; i++) { // sent by the worker through the outbox: poll
      for (const f of (await fs.readdir(dir)).sort().reverse().slice(0, 100).filter((n) => Number(n.split('-')[0]) >= invitedAt)) { const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8')); if (m.to === liam.email && /shared pet care|invit/i.test(m.subject) && /token=/.test(m.text)) return decodeURIComponent(/token=([^\s&]+)/.exec(m.text)![1]); }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('no invitation email');
  };
  await call('POST', '/invitations/accept', { token: liam.token, body: { token: await inviteMail() } });
  await call('POST', `/pets/${bella.id}/care-assignments`, { ...A, body: { userId: liam.id, taskType: 'WALKING', schedule: 'Mornings, 7:30' } });
  await call('POST', `/pets/${bella.id}/activity`, { token: liam.token, body: { type: 'WALK', startedAt: daysAgo(0.1).toISOString(), durationMinutes: 45, notes: 'Logged by the pet sitter' } });

  // ── Clinic care: consent, appointments, consultations, prescriptions, lab, invoices, reviews ──
  log('appointments and clinical records');
  for (const [o, p, c] of [[amelia, bella, riverside], [amelia, luna, riverside], [rahul, milo, riverside], [rahul, rocky, riverside], [sofia, coco, riverside], [zoe, biscuit, northern]] as const) await call('POST', `/pets/${p.id}/clinic-access`, { token: o.token, body: { clinicId: c.id, scope: 'FULL' } });
  async function slots(c: typeof riverside, fromDays: number, days = 3, serviceIdx = 0) {
    const av = await call<{ days: { slots: { startAt: string; doctorId?: string }[] }[] }>('GET', `/clinics/${c.id}/availability?branchId=${c.branchId}&serviceId=${c.services[serviceIdx]}&from=${dayIso(fromDays)}&days=${days}`);
    return av.days.flatMap((d) => d.slots).map((s) => s.startAt);
  }
  async function book(o: Session, p: { id: string }, c: typeof riverside, startAt: string, reason: string, serviceIdx = 0) {
    return call<{ id: string }>('POST', '/appointments', { token: o.token, idem: true, body: { petId: p.id, clinicId: c.id, branchId: c.branchId, serviceId: c.services[serviceIdx], startAt, reason } });
  }
  // Completed visits today (check-in is allowed on the day): book, confirm, check in, consult, sign.
  const todaySlots = await slots(riverside, 0, 1);
  const completed: { appt: string; owner: Session; pet: { id: string; name: string }; consultation: string }[] = [];
  for (const [o, p, reason, dx] of [[amelia, bella, 'Itchy ears for a week', 'Otitis externa (bilateral)'], [rahul, milo, 'Vomiting since yesterday', 'Acute gastritis'], [sofia, coco, 'Annual health check', 'Healthy adult cat'], [amelia, luna, 'Kidney disease recheck', 'Chronic kidney disease, stable']] as const) {
    const startAt = todaySlots.shift();
    if (!startAt) { log('no more slots today; skipping completed visit for', p.name); continue; }
    const a = await book(o, p, riverside, startAt, reason);
    await call('POST', `/clinic/appointments/${a.id}/confirm`, R);
    await call('POST', `/appointments/${a.id}/check-in`, R);
    const c = await call<{ id: string; version: number }>('POST', '/clinic/consultations', { ...R, body: { appointmentId: a.id } });
    await call('POST', `/clinic/consultations/${c.id}/observations`, { ...R, body: { temperatureC: 38.6, heartRateBpm: 96, respiratoryRate: 24 } });
    await call('POST', `/clinic/consultations/${c.id}/diagnoses`, { ...R, body: { name: dx } });
    await call('PATCH', `/clinic/consultations/${c.id}`, { ...R, body: { version: c.version, subjective: reason, objective: 'Bright, alert and responsive. Hydration normal.', assessment: dx, plan: 'Treatment as prescribed; recheck in 2 weeks if not improving.', followUpDate: dayIso(14), followUpInstructions: 'Book a recheck if symptoms persist.' } });
    await call('POST', `/clinic/consultations/${c.id}/treatments`, { ...R, body: { type: 'MEDICATION', name: 'Topical ear treatment', status: 'ACTIVE' } }).catch(() => undefined);
    await call('POST', `/clinic/consultations/${c.id}/sign`, R);
    completed.push({ appt: a.id, owner: o, pet: p, consultation: c.id });
  }
  // Prescription with pharmacy dispensing
  if (completed[0]) {
    const rx = await call<{ id: string; items: { id: string }[] }>('POST', '/prescriptions', { ...R, body: { petId: bella.id, consultationId: completed[0].consultation, items: [{ medicationName: 'Meloxicam', strength: '1.5 mg/ml', dosage: '0.8 ml', route: 'Oral', frequency: 'Once daily with food', timesOfDay: ['08:00'], startDate: today(), durationDays: 7, quantity: '10 ml', refillsAllowed: 1 }] } });
    const marcusLogin = await call<{ accessToken: string }>('POST', '/auth/login', { body: { email: marcus.email, password: PASSWORD } });
    const P = { token: marcusLogin.accessToken, clinic: riverside.id };
    const order = await call<{ id: string }>('POST', '/clinic/pharmacy/orders', { ...P, body: { prescriptionId: rx.id, prescriptionItemId: rx.items[0].id, inventoryItemId: stock['Meloxicam 1.5 mg/ml oral suspension 10 ml'], quantity: 1 } });
    await call('POST', `/clinic/pharmacy/orders/${order.id}/dispense`, P);
  }
  // Lab: Milo's blood panel processed by the lab technician and reviewed by the vet (released to the owner)
  const labOrder = await call<{ id: string }>('POST', '/lab-orders', { ...R, body: { petId: milo.id, priority: 'ROUTINE', laboratory: 'In-house', items: [{ testType: 'BLOOD', testName: 'Biochemistry panel' }, { testType: 'BLOOD', testName: 'Complete blood count' }] } });
  const anaLogin = await call<{ accessToken: string }>('POST', '/auth/login', { body: { email: ana.email, password: PASSWORD } });
  const L = { token: anaLogin.accessToken, clinic: riverside.id };
  await call('POST', `/clinic/lab-orders/${labOrder.id}/status`, { ...L, body: { status: 'SAMPLE_COLLECTED' } });
  await call('POST', `/clinic/lab-orders/${labOrder.id}/status`, { ...L, body: { status: 'PROCESSING' } });
  const res = await call<{ results: { id: string }[] }>('POST', `/lab-orders/${labOrder.id}/results`, { ...L, body: { resultDate: new Date().toISOString(), laboratory: 'In-house', values: [{ analyte: 'ALT', value: '142', unit: 'U/L', referenceLow: 10, referenceHigh: 100 }, { analyte: 'Creatinine', value: '120', unit: 'µmol/L', referenceLow: 70, referenceHigh: 160 }, { analyte: 'Haematocrit', value: '38', unit: '%', referenceLow: 30, referenceHigh: 45 }] } });
  await call('POST', `/clinic/lab-results/${res.results[0].id}/review`, { ...R, body: { vetComments: 'Mildly raised ALT; recheck in 4 weeks.' } });
  // A pending lab order for the pending list
  await call('POST', '/lab-orders', { ...R, body: { petId: rocky.id, priority: 'URGENT', items: [{ testType: 'URINE', testName: 'Urinalysis' }] } });
  // Invoices: two issued, one draft
  for (const v of completed.slice(0, 2)) {
    const draft = await call<{ items: Json[] }>('GET', `/clinic/invoices/draft-from-appointment/${v.appt}`, R);
    const inv = await call<{ id: string }>('POST', '/clinic/invoices', { ...R, body: { petId: v.pet.id, appointmentId: v.appt, items: [...draft.items, { type: 'MEDICATION', description: 'Meloxicam 1.5 mg/ml 10 ml', quantity: 1, unitPrice: 18.5, taxRatePercent: 20 }] } });
    await call('POST', `/clinic/invoices/${inv.id}/issue`, R);
  }
  await call('POST', '/clinic/invoices', { ...R, body: { petId: rocky.id, items: [{ type: 'OTHER', description: 'Nail clip (draft)', quantity: 1, unitPrice: 12 }] } });
  // Reviews from completed visits, a clinic response, a report
  const reviewBodies = ['Dr Adeyemi was calm and thorough with Bella’s ears. Clear explanation and follow-up plan.', 'Milo was seen quickly and the team called the next day to check on him.', 'Friendly reception and no waiting. Coco hates vets but coped well.'];
  for (const [i, v] of completed.slice(0, 3).entries()) await call('POST', `/appointments/${v.appt}/review`, { token: v.owner.token, body: { rating: [5, 4, 5][i], body: reviewBodies[i] } }).catch((e) => log('review skipped:', String(e).slice(0, 120)));
  const clinicReviews = await call<{ id: string }[]>('GET', '/clinic/reviews', R);
  if (clinicReviews[0]) await call('POST', `/clinic/reviews/${clinicReviews[0].id}/respond`, { ...R, body: { text: 'Thank you, Amelia. We are glad Bella is feeling better!' } });

  // Upcoming bookings (pending and confirmed) at both clinics
  const future = await slots(riverside, 2, 5);
  for (const [o, p, reason] of [[amelia, max, 'Puppy vaccination booster'], [rahul, rocky, 'Stiff after exercise'], [amelia, bella, 'Recheck ears']] as const) await book(o, p, riverside, future.splice(Math.floor(future.length / 3), 1)[0], reason);
  const fn = await slots(northern, 3, 5);
  const zoeAppt = await book(zoe, biscuit, northern, fn[2], 'Ear scratching');
  await call('POST', `/clinic/appointments/${zoeAppt.id}/confirm`, northern.H);

  // Messages and support
  log('messages, support and notifications');
  const conv = await call<{ id: string }>('POST', '/conversations', { token: rahul.token, body: { clinicId: riverside.id, petId: milo.id, subject: 'Milo’s blood results', body: 'Hi, should Milo stay on the bland diet until the recheck?' } });
  await call('POST', `/clinic/conversations/${conv.id}/messages`, { ...R, body: { body: 'Hi Rahul, yes please: bland diet for 3 more days, then mix in his usual food gradually.' } });
  await call('POST', `/conversations/${conv.id}/messages`, { token: rahul.token, body: { body: 'Great, thank you!' } });
  for (const [o, subject, category, body] of [[sofia, 'Invoice shows the wrong pet name', 'BILLING', 'My invoice from Riverside lists “Cocoa” instead of Coco.'], [daniel, 'How do I export my rabbit’s records?', 'MEDICAL_RECORDS', 'I am moving house and need Thumper’s full history for the new vet.'], [hannah, 'Cannot find my clinic', 'CLINIC', 'My clinic in Leeds is not listed yet. Can they join?']] as const) await call('POST', '/support/tickets', { token: o.token, body: { subject, category, body } });

  await fs.writeFile(OUT, JSON.stringify({ createdAt: new Date().toISOString(), password: PASSWORD, accounts, ...(adminTotpSecret ? { adminTotpSecret } : {}), demoAccounts: ['admin@demo.petcare.local', 'vet@demo.petcare.local', 'reception@demo.petcare.local', 'owner@demo.petcare.local'], clinics: { riverside: riverside.id, northern: northern.id }, pets: { bella: bella.id, max: max.id, luna: luna.id, milo: milo.id, rocky: rocky.id, coco: coco.id, thumper: thumper.id, biscuit: biscuit.id } }, null, 2));
  log(`done: ${accounts.length} accounts, written to ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
