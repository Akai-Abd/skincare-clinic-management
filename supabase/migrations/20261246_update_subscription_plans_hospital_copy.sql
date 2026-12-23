-- Migration: 20261246_update_subscription_plans_hospital_copy
-- Purpose: Replace remaining "clinic"/"clinics" wording in seeded
--          `public.subscription_plans` descriptions and feature bullets
--          with "hospital"/"hospitals" while keeping slugs and any other
--          custom plan copy intact.
--
-- Rollback (manual):
--   UPDATE public.subscription_plans
--   SET
--       description = CASE
--           WHEN slug = 'starter-monthly'
--                AND description = 'Flexible month-to-month plan for solo practitioners and small hospitals.'
--               THEN 'Flexible month-to-month plan for solo practitioners and small clinics.'
--           WHEN slug = 'growth-6-month'
--                AND description = 'Best balance of value and flexibility for growing multi-specialty hospitals.'
--               THEN 'Best balance of value and flexibility for growing multi-specialty clinics.'
--           ELSE description
--       END,
--       features = COALESCE((
--           SELECT jsonb_agg(
--               CASE elem.value
--                   WHEN '1 hospital location' THEN to_jsonb('1 clinic location'::text)
--                   WHEN '2 hospital locations' THEN to_jsonb('2 clinic locations'::text)
--                   WHEN '5 hospital locations' THEN to_jsonb('5 clinic locations'::text)
--                   ELSE to_jsonb(elem.value)
--               END
--               ORDER BY elem.ord
--           )
--           FROM jsonb_array_elements_text(features) WITH ORDINALITY AS elem(value, ord)
--       ), features),
--       updated_at = NOW()
--   WHERE slug IN ('starter-monthly', 'growth-6-month', 'clinic-annual');

UPDATE public.subscription_plans
SET
    description = CASE
        WHEN slug = 'starter-monthly'
             AND description = 'Flexible month-to-month plan for solo practitioners and small clinics.'
            THEN 'Flexible month-to-month plan for solo practitioners and small hospitals.'
        WHEN slug = 'growth-6-month'
             AND description = 'Best balance of value and flexibility for growing multi-specialty clinics.'
            THEN 'Best balance of value and flexibility for growing multi-specialty hospitals.'
        ELSE description
    END,
    features = COALESCE((
        SELECT jsonb_agg(
            CASE elem.value
                WHEN '1 clinic location' THEN to_jsonb('1 hospital location'::text)
                WHEN '2 clinic locations' THEN to_jsonb('2 hospital locations'::text)
                WHEN '5 clinic locations' THEN to_jsonb('5 hospital locations'::text)
                ELSE to_jsonb(elem.value)
            END
            ORDER BY elem.ord
        )
        FROM jsonb_array_elements_text(features) WITH ORDINALITY AS elem(value, ord)
    ), features),
    updated_at = NOW()
WHERE slug IN ('starter-monthly', 'growth-6-month', 'clinic-annual')
  AND (
      (slug = 'starter-monthly' AND description = 'Flexible month-to-month plan for solo practitioners and small clinics.')
      OR (slug = 'growth-6-month' AND description = 'Best balance of value and flexibility for growing multi-specialty clinics.')
      OR features ?| ARRAY['1 clinic location', '2 clinic locations', '5 clinic locations']
  );
