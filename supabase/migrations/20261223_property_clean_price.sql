-- Add the owner's clean price (cista cena) separate from the client-facing price.
-- Mirrors the web app's property_clean_price schema. Nullable: older rows stay
-- NULL and Lina falls back to the published price (see src/pricing/cleanPrice.ts).
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS clean_price numeric;
