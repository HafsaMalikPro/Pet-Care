import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { toMinutes, zonedDateParts } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AvailabilityService } from '../scheduling/availability.service';
import { PublicCacheService } from '../../infrastructure/redis/public-cache.service';

export interface DirectoryQuery {
  q?: string;
  country?: string;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  specialty?: string;
  service?: string;
  species?: string;
  emergency?: boolean;
  openNow?: boolean;
  minRating?: number;
  maxPrice?: number;
  includeUnverified?: boolean;
  onlineBooking?: boolean;
  page: number;
  pageSize: number;
}

const PUBLIC_STATUSES = ['VERIFIED'] as const;
/** Upper bound on clinics considered per search; refine the query beyond this (keeps a single search bounded). */
const DIRECTORY_MAX_CANDIDATES = 2_000;
/** "Next available" hint on listings is cached briefly (PERF-08); booking always uses live availability. */
const NEXT_AVAILABLE_TTL_SECONDS = 60;

/** Public clinic & doctor discovery (Part 6). Verified clinics are clearly distinguished from unverified listings. */
@Injectable()
export class ClinicDirectoryService {
  constructor(private readonly prisma: PrismaService, private readonly availability: AvailabilityService, private readonly storage: StorageService, private readonly cache: PublicCacheService) {}

  private nextAvailableCached(clinicId: string) {
    return this.cache.wrap(`clinic-next-available:${clinicId}`, NEXT_AVAILABLE_TTL_SECONDS, () => this.availability.nextAvailable(clinicId, 14));
  }

  private async imageUrl(key: string | null) {
    return key ? (await this.storage.getDownloadUrl(key, 'image', 'image/*')).url : null;
  }

  async search(q: DirectoryQuery) {
    const where: Prisma.ClinicWhereInput = {
      closedAt: null,
      verificationStatus: q.includeUnverified ? { in: ['VERIFIED', 'PENDING', 'UNDER_REVIEW'] } : { in: [...PUBLIC_STATUSES] },
      ...(q.country ? { country: q.country.toUpperCase() } : {}),
      ...(q.city ? { branches: { some: { city: { equals: q.city, mode: 'insensitive' }, isActive: true } } } : {}),
      // Text search and the emergency filter are both OR groups: combine them with AND (previously the emergency
      // filter's OR overwrote the text search's).
      AND: [
        ...(q.q ? [{ OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { description: { contains: q.q, mode: 'insensitive' as const } }, { branches: { some: { city: { contains: q.q, mode: 'insensitive' as const } } } }] }] : []),
        ...(q.emergency ? [{ OR: [{ emergencyServices: true }, { branches: { some: { emergencyAvailable: true } } }] }] : []),
      ],
      ...(q.minRating ? { ratingAverage: { gte: q.minRating } } : {}),
      ...(q.specialty ? { doctors: { some: { isActive: true, specializations: { some: { name: { contains: q.specialty, mode: 'insensitive' } } } } } } : {}),
      services: {
        some: {
          isActive: true,
          ...(q.service ? { OR: [{ name: { contains: q.service, mode: 'insensitive' } }, { category: { equals: q.service, mode: 'insensitive' } }] } : {}),
          ...(q.species ? { supportedSpecies: { has: q.species } } : {}),
          ...(q.maxPrice ? { price: { lte: q.maxPrice } } : {}),
          ...(q.onlineBooking ? { onlineBookable: true } : {}),
        },
      },
    };
    let ids: string[] | null = null;
    const distance = new Map<string, number>();
    if (q.lat != null && q.lng != null) {
      const radius = Math.min(q.radiusKm ?? 25, 500);
      // Haversine distance to the nearest active branch.
      const rows = await this.prisma.$queryRaw<{ clinicId: string; km: number }[]>`
        SELECT "clinicId", MIN(6371 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(latitude::float - ${q.lat}) / 2), 2) + COS(RADIANS(${q.lat})) * COS(RADIANS(latitude::float)) * POWER(SIN(RADIANS(longitude::float - ${q.lng}) / 2), 2)))) AS km
        FROM clinic_branches WHERE "isActive" = true AND latitude IS NOT NULL AND longitude IS NOT NULL GROUP BY "clinicId"`;
      for (const r of rows) if (r.km <= radius) distance.set(r.clinicId, Math.round(r.km * 10) / 10);
      ids = [...distance.keys()];
    }
    const fullWhere: Prisma.ClinicWhereInput = ids ? { AND: [where, { id: { in: ids } }] } : where;
    // Phase 1 (PERF-03): order and filter IDs only (plus opening hours when "open now" is requested), so memory and
    // transfer stay small however many clinics match. Phase 2 loads the full listing for the requested page only.
    const order: Prisma.ClinicOrderByWithRelationInput[] = [{ verificationStatus: 'asc' }, { ratingAverage: 'desc' }, { name: 'asc' }];
    const candidates: { id: string }[] = q.openNow
      ? (await this.prisma.clinic.findMany({ where: fullWhere, orderBy: order, take: DIRECTORY_MAX_CANDIDATES, select: { id: true, branches: { where: { isActive: true }, select: { timezone: true, openingHours: true } } } }))
          .filter((c) => c.branches.some((b) => this.isOpen(b.openingHours, b.timezone)))
      : await this.prisma.clinic.findMany({ where: fullWhere, orderBy: order, take: DIRECTORY_MAX_CANDIDATES, select: { id: true } });
    let orderedIds = candidates.map((c) => c.id);
    if (ids) orderedIds = orderedIds.sort((a, b) => (distance.get(a) ?? 0) - (distance.get(b) ?? 0));
    const total = orderedIds.length;
    const pageIds = orderedIds.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const position = new Map(pageIds.map((id, i) => [id, i]));
    const pageRows = (await this.prisma.clinic.findMany({
      where: { id: { in: pageIds } },
      include: {
        branches: { where: { isActive: true }, include: { openingHours: true }, orderBy: { isMain: 'desc' } },
        services: { where: { isActive: true }, select: { price: true, category: true, name: true, supportedSpecies: true } },
        doctors: { where: { isActive: true }, select: { id: true, specializations: { select: { name: true } } } },
      },
    })).sort((a, b) => position.get(a.id)! - position.get(b.id)!);
    const data = await Promise.all(pageRows.map(async (c) => {
      const prices = c.services.map((s) => s.price.toNumber());
      const main = c.branches[0];
      return {
        id: c.id, slug: c.slug, name: c.name, description: c.description, country: c.country, currency: c.currency,
        verified: c.verificationStatus === 'VERIFIED', verificationStatus: c.verificationStatus, isDemo: c.isDemo,
        logoUrl: await this.imageUrl(c.logoKey), emergencyServices: c.emergencyServices || c.branches.some((b) => b.emergencyAvailable),
        ratingAverage: c.ratingAverage.toNumber(), ratingCount: c.ratingCount,
        priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
        city: main?.city ?? null, address: main ? [main.addressLine1, main.city].join(', ') : null, branchCount: c.branches.length,
        openNow: c.branches.some((b) => this.isOpen(b.openingHours, b.timezone)), distanceKm: distance.get(c.id) ?? null,
        specialties: [...new Set(c.doctors.flatMap((d) => d.specializations.map((s) => s.name)))].slice(0, 6),
        serviceCategories: [...new Set(c.services.map((s) => s.category))],
        species: [...new Set(c.services.flatMap((s) => s.supportedSpecies))],
        nextAvailable: await this.nextAvailableCached(c.id),
      };
    }));
    return paginate(data, total, q);
  }

  isOpen(hours: { dayOfWeek: number; opensAt: string | null; closesAt: string | null; isClosed: boolean }[], tz: string) {
    const { dayOfWeek, hhmm } = zonedDateParts(new Date(), tz);
    const h = hours.find((x) => x.dayOfWeek === dayOfWeek);
    if (!h || h.isClosed || !h.opensAt || !h.closesAt) return false;
    const now = toMinutes(hhmm);
    return now >= toMinutes(h.opensAt) && now < toMinutes(h.closesAt);
  }

  async profile(idOrSlug: string) {
    const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
    const c = await this.prisma.clinic.findFirst({
      where: { ...(isUuid ? { id: idOrSlug } : { slug: idOrSlug }), closedAt: null, verificationStatus: { in: ['VERIFIED', 'PENDING', 'UNDER_REVIEW'] } },
      include: {
        branches: { where: { isActive: true }, include: { openingHours: { orderBy: { dayOfWeek: 'asc' } } }, orderBy: { isMain: 'desc' } },
        services: { where: { isActive: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] },
        departments: { select: { id: true, name: true } },
        doctors: { where: { isActive: true }, include: { specializations: { select: { name: true } }, credentials: { where: { status: 'VERIFIED' }, select: { type: true, title: true, country: true } } }, orderBy: { displayName: 'asc' } },
      },
    });
    if (!c) throw Errors.notFound('Clinic');
    const reviews = await this.prisma.review.findMany({ where: { clinicId: c.id, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, take: 10, include: { author: { select: { profile: { select: { firstName: true } } } }, doctor: { select: { displayName: true } }, service: { select: { name: true } } } });
    return {
      id: c.id, slug: c.slug, name: c.name, description: c.description, country: c.country, currency: c.currency, email: c.email, phone: c.phone, website: c.website,
      verified: c.verificationStatus === 'VERIFIED', verificationStatus: c.verificationStatus, isDemo: c.isDemo, facilities: c.facilities, emergencyServices: c.emergencyServices,
      policies: c.policies, ratingAverage: c.ratingAverage.toNumber(), ratingCount: c.ratingCount, departments: c.departments,
      logoUrl: await this.imageUrl(c.logoKey), coverUrl: await this.imageUrl(c.coverKey),
      branches: c.branches.map((b) => ({ ...b, latitude: b.latitude?.toNumber() ?? null, longitude: b.longitude?.toNumber() ?? null, openNow: this.isOpen(b.openingHours, b.timezone) })),
      services: c.services.map((s) => ({ id: s.id, name: s.name, category: s.category, description: s.description, durationMinutes: s.durationMinutes, price: s.price.toNumber(), supportedSpecies: s.supportedSpecies, consultationType: s.consultationType, onlineBookable: s.onlineBookable })),
      doctors: await Promise.all(c.doctors.map((d) => this.doctorCard(d))),
      reviews: reviews.map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, createdAt: r.createdAt, verified: r.isVerifiedAppointment, author: r.author.profile?.firstName ?? 'Pet owner', doctor: r.doctor?.displayName ?? null, service: r.service?.name ?? null, clinicResponse: r.clinicResponse, clinicRespondedAt: r.clinicRespondedAt })),
    };
  }

  async doctorCard(d: { id: string; displayName: string; photoKey: string | null; bio: string | null; qualifications: string[]; experienceYears: number | null; languages: string[]; consultationTypes: string[]; speciesTreated: string[]; acceptsOnlineBooking: boolean; ratingAverage: Prisma.Decimal; ratingCount: number; specializations: { name: string }[]; credentials?: { type: string; title: string; country: string | null }[] }) {
    return {
      id: d.id, displayName: d.displayName, photoUrl: await this.imageUrl(d.photoKey), bio: d.bio, qualifications: d.qualifications, experienceYears: d.experienceYears,
      languages: d.languages, consultationTypes: d.consultationTypes, speciesTreated: d.speciesTreated, acceptsOnlineBooking: d.acceptsOnlineBooking,
      ratingAverage: d.ratingAverage.toNumber(), ratingCount: d.ratingCount, specializations: d.specializations.map((s) => s.name),
      // Only credentials verified by PetCare administrators are shown as verified (Part 6.3).
      verifiedCredentials: d.credentials ?? [],
      licenseVerified: (d.credentials ?? []).some((c) => c.type === 'LICENSE'),
    };
  }

  async doctors(q: { q?: string; specialty?: string; language?: string; species?: string; consultationType?: string; city?: string; country?: string; page: number; pageSize: number }) {
    const where: Prisma.DoctorWhereInput = {
      isActive: true,
      clinic: { closedAt: null, verificationStatus: 'VERIFIED', ...(q.country ? { country: q.country.toUpperCase() } : {}), ...(q.city ? { branches: { some: { city: { equals: q.city, mode: 'insensitive' } } } } : {}) },
      ...(q.q ? { OR: [{ displayName: { contains: q.q, mode: 'insensitive' } }, { clinic: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
      ...(q.specialty ? { specializations: { some: { name: { contains: q.specialty, mode: 'insensitive' } } } } : {}),
      ...(q.language ? { languages: { has: q.language } } : {}),
      ...(q.species ? { speciesTreated: { has: q.species } } : {}),
      ...(q.consultationType ? { consultationTypes: { has: q.consultationType as 'IN_PERSON' } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.doctor.findMany({ where, include: { specializations: { select: { name: true } }, credentials: { where: { status: 'VERIFIED' }, select: { type: true, title: true, country: true } }, clinic: { select: { id: true, name: true, slug: true, isDemo: true, branches: { where: { isMain: true }, select: { city: true } } } } }, orderBy: [{ ratingAverage: 'desc' }, { displayName: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.doctor.count({ where }),
    ]);
    return paginate(await Promise.all(rows.map(async (d) => ({ ...(await this.doctorCard(d)), clinic: { id: d.clinic.id, name: d.clinic.name, slug: d.clinic.slug, city: d.clinic.branches[0]?.city ?? null, isDemo: d.clinic.isDemo } }))), total, q);
  }

  async doctor(id: string) {
    const d = await this.prisma.doctor.findFirst({
      where: { id, isActive: true, clinic: { closedAt: null, verificationStatus: { in: ['VERIFIED', 'PENDING', 'UNDER_REVIEW'] } } },
      include: { specializations: { select: { name: true } }, credentials: { where: { status: 'VERIFIED' }, select: { type: true, title: true, country: true } }, clinic: { select: { id: true, name: true, slug: true, verificationStatus: true } }, schedules: { include: { branch: { select: { id: true, name: true, city: true } } }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] } },
    });
    if (!d) throw Errors.notFound('Doctor');
    const reviews = await this.prisma.review.findMany({ where: { doctorId: id, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, take: 10, include: { author: { select: { profile: { select: { firstName: true } } } } } });
    return { ...(await this.doctorCard(d)), clinic: d.clinic, schedule: d.schedules.map((s) => ({ dayOfWeek: s.dayOfWeek, startTime: s.startTime, endTime: s.endTime, branch: s.branch })), reviews: reviews.map((r) => ({ id: r.id, rating: r.rating, body: r.body, createdAt: r.createdAt, verified: r.isVerifiedAppointment, author: r.author.profile?.firstName ?? 'Pet owner' })) };
  }
}
