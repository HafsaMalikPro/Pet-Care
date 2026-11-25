-- Database-level double-booking prevention (Part 7.3).
-- Two active appointments may never overlap for the same doctor, or for the same pet.
-- Columns are UTC timestamps (Prisma DateTime), hence tsrange. DRAFT rows (temporary reservations) block the slot until they expire.
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_endAt_after_startAt" CHECK ("endAt" > "startAt");

ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_doctor_no_overlap"
  EXCLUDE USING gist (
    "doctorId" WITH =,
    tsrange("startAt", "endAt", '[)') WITH &&
  )
  WHERE ("status" IN ('DRAFT', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'RESCHEDULE_REQUESTED'));

ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_pet_no_overlap"
  EXCLUDE USING gist (
    "petId" WITH =,
    tsrange("startAt", "endAt", '[)') WITH &&
  )
  WHERE ("status" IN ('DRAFT', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'RESCHEDULE_REQUESTED'));

-- Reviews: rating 1..5
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);

-- Inventory cannot go negative
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_qty_nonnegative" CHECK ("quantityOnHand" >= 0);
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_qty_nonnegative" CHECK ("quantity" >= 0);

