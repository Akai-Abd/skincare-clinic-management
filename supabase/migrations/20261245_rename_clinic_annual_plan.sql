-- Migration: 20261245_rename_clinic_annual_plan
-- Purpose: Rename the seeded `clinic-annual` plan display name and description
--          from "Clinic" to "Hospital" while preserving the `clinic-annual` slug
--          for backward compatibility with existing references and orders.
--
-- Rollback (manual):
--   UPDATE public.subscription_plans
--   SET
--       name = 'Clinic Annual',
--       description = 'Full-year value for established multi-location clinics and polyclinics.',
--       updated_at = NOW()
--   WHERE slug = 'clinic-annual'
--     AND (
--         name = 'Hospital Annual'
--         OR description = 'Full-year value for established multi-location hospitals and polyclinics.'
--     );

UPDATE public.subscription_plans
SET
    name = CASE
        WHEN name = 'Clinic Annual' THEN 'Hospital Annual'
        ELSE name
    END,
    description = CASE
        WHEN description = 'Full-year value for established multi-location clinics and polyclinics.'
            THEN 'Full-year value for established multi-location hospitals and polyclinics.'
        ELSE description
    END,
    updated_at = NOW()
WHERE slug = 'clinic-annual'
  AND (
      name = 'Clinic Annual'
      OR description = 'Full-year value for established multi-location clinics and polyclinics.'
  );
