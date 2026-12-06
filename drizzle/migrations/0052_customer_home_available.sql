-- Migration 0052: Track whether people were available at home during People Master registration
-- Allows partial capture (GPS, photo, ward/tole) when home is unavailable, to be completed later.

ALTER TABLE public.customer_master
  ADD COLUMN IF NOT EXISTS home_available boolean NOT NULL DEFAULT true;

NOTIFY pgrst, 'reload schema';
