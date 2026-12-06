import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.constants';
import { PublicCacheService } from '../redis/public-cache.service';

export interface GeoResult {
  label: string;
  latitude: number;
  longitude: number;
  city?: string;
  country?: string;
}

/** Results for a query are cached this long (the same address resolves the same way). */
const GEO_CACHE_SECONDS = 6 * 3600;
/** Provider-wide pacing across all API instances: Nominatim's policy allows at most 1 request per second. */
const PROVIDER_SPACING_MS = { nominatim: 1_100, google: 100 } as const;
const PROVIDER_TIMEOUT_MS = 5_000;
export const GEO_MAX_QUERY = 200;

class ProviderBusy extends Error {}

/**
 * Maps/geocoding provider abstraction (Part 6.1): business logic depends only on this interface.
 * Providers: Nominatim (OpenStreetMap, default), Google Geocoding (GOOGLE_MAPS_API_KEY), or none.
 *
 * Abuse protection (SEC-07): queries are normalized and length-capped; results are cached in Redis (keyed by a hash
 * of the query, so keys have a fixed size); provider calls are paced through one Redis slot shared by all instances,
 * so the server can never exceed the provider's limit however much traffic arrives. When the slot is busy the caller
 * gets an empty result that is not cached. Every provider call has a timeout. The anonymous HTTP endpoint is
 * additionally rate-limited per IP (clinics.controller.ts).
 */
@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  constructor(private readonly config: ConfigService, @Inject(REDIS) private readonly redis: Redis, private readonly cache: PublicCacheService) {}

  get provider() {
    return this.config.get<'none' | 'nominatim' | 'google'>('integrations.maps.provider') ?? 'none';
  }

  async search(query: string, limit = 5): Promise<GeoResult[]> {
    const q = query.trim().replace(/\s+/g, ' ').slice(0, GEO_MAX_QUERY);
    // Tests never reach a real provider unless they opt in (and then point NOMINATIM_URL at a local fake).
    if (q.length < 2 || this.provider === 'none' || (process.env.NODE_ENV === 'test' && process.env.GEOCODER_TEST_ALLOW !== '1')) return [];
    const provider = this.provider;
    const key = `geo:${provider}:${limit}:${createHash('sha256').update(q.toLowerCase()).digest('hex')}`;
    try {
      return await this.cache.wrap(key, GEO_CACHE_SECONDS, async () => {
        const slot = await this.redis.set(`geo:slot:${provider}`, '1', 'PX', PROVIDER_SPACING_MS[provider], 'NX');
        if (!slot) throw new ProviderBusy();
        return this.callProvider(provider, q, limit);
      });
    } catch (e) {
      if (!(e instanceof ProviderBusy)) this.logger.warn(`Geocoding failed: ${(e as Error).message}`);
      return [];
    }
  }

  private async callProvider(provider: 'nominatim' | 'google', q: string, limit: number): Promise<GeoResult[]> {
    const signal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
    if (provider === 'google') {
      const key = this.config.get<string>('integrations.maps.googleApiKey');
      const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&key=${key}`, { signal });
      if (!res.ok) throw new Error(`Google geocoding HTTP ${res.status}`);
      const json = (await res.json()) as { results: { formatted_address: string; geometry: { location: { lat: number; lng: number } }; address_components: { long_name: string; short_name: string; types: string[] }[] }[] };
      return json.results.slice(0, limit).map((r) => ({
        label: r.formatted_address, latitude: r.geometry.location.lat, longitude: r.geometry.location.lng,
        city: r.address_components.find((c) => c.types.includes('locality'))?.long_name,
        country: r.address_components.find((c) => c.types.includes('country'))?.short_name,
      }));
    }
    const base = this.config.get<string>('integrations.maps.nominatimUrl');
    const res = await fetch(`${base}/search?format=jsonv2&addressdetails=1&limit=${limit}&q=${encodeURIComponent(q)}`, { signal, headers: { 'User-Agent': 'PetCare/1.0 (veterinary clinic directory)', Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const json = (await res.json()) as { display_name: string; lat: string; lon: string; address?: { city?: string; town?: string; village?: string; country_code?: string } }[];
    return json.slice(0, limit).map((r) => ({ label: r.display_name, latitude: Number(r.lat), longitude: Number(r.lon), city: r.address?.city ?? r.address?.town ?? r.address?.village, country: r.address?.country_code?.toUpperCase() }));
  }
}

@Global()
@Module({ providers: [GeocodingService], exports: [GeocodingService] })
export class GeocodingModule {}
