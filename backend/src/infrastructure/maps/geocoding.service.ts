import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface GeoResult {
  label: string;
  latitude: number;
  longitude: number;
  city?: string;
  country?: string;
}

/**
 * Maps/geocoding provider abstraction (Part 6.1): business logic depends only on this interface.
 * Providers: Nominatim (OpenStreetMap, default; respects its usage policy with a generic UA and low volume),
 * Google Geocoding (GOOGLE_MAPS_API_KEY), or none.
 */
@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  constructor(private readonly config: ConfigService) {}

  get provider() {
    return this.config.get<'none' | 'nominatim' | 'google'>('integrations.maps.provider') ?? 'none';
  }

  async search(query: string, limit = 5): Promise<GeoResult[]> {
    const q = query.trim();
    if (!q || this.provider === 'none' || process.env.NODE_ENV === 'test') return [];
    try {
      if (this.provider === 'google') {
        const key = this.config.get<string>('integrations.maps.googleApiKey');
        const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&key=${key}`);
        const json = (await res.json()) as { results: { formatted_address: string; geometry: { location: { lat: number; lng: number } }; address_components: { long_name: string; short_name: string; types: string[] }[] }[] };
        return json.results.slice(0, limit).map((r) => ({
          label: r.formatted_address, latitude: r.geometry.location.lat, longitude: r.geometry.location.lng,
          city: r.address_components.find((c) => c.types.includes('locality'))?.long_name,
          country: r.address_components.find((c) => c.types.includes('country'))?.short_name,
        }));
      }
      const base = this.config.get<string>('integrations.maps.nominatimUrl');
      const res = await fetch(`${base}/search?format=jsonv2&addressdetails=1&limit=${limit}&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'PetCare/1.0 (veterinary clinic directory)', Accept: 'application/json' } });
      if (!res.ok) return [];
      const json = (await res.json()) as { display_name: string; lat: string; lon: string; address?: { city?: string; town?: string; village?: string; country_code?: string } }[];
      return json.map((r) => ({ label: r.display_name, latitude: Number(r.lat), longitude: Number(r.lon), city: r.address?.city ?? r.address?.town ?? r.address?.village, country: r.address?.country_code?.toUpperCase() }));
    } catch (e) {
      this.logger.warn(`Geocoding failed: ${(e as Error).message}`);
      return [];
    }
  }
}

@Global()
@Module({ providers: [GeocodingService], exports: [GeocodingService] })
export class GeocodingModule {}
