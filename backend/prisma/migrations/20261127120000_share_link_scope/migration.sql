-- Share links can be limited to vaccination proof (for boarding facilities, groomers, daycare). Additive.
ALTER TABLE "pet_share_links" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'SUMMARY';
ALTER TABLE "pet_share_links" ADD CONSTRAINT "pet_share_links_scope_check" CHECK ("scope" IN ('SUMMARY', 'VACCINATIONS'));
