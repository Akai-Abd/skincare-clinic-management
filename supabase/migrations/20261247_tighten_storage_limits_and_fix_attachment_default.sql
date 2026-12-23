-- Tighten private PHI bucket file size limits to match client-side WebP compression targets
-- and fix clinical_attachments.category default to satisfy its CHECK constraint.

UPDATE storage.buckets
SET file_size_limit = 1048576 -- 1 MB
WHERE id = 'patient-photos';

UPDATE storage.buckets
SET file_size_limit = 2097152 -- 2 MB
WHERE id = 'treatment-photos';

UPDATE storage.buckets
SET file_size_limit = 5242880 -- 5 MB
WHERE id = 'clinical-attachments';

-- Previously defaulted to 'document', which is not allowed by the category CHECK constraint.
ALTER TABLE public.clinical_attachments
    ALTER COLUMN category SET DEFAULT 'other';
