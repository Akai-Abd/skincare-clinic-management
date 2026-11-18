-- Migration: Low-stock inventory threshold and multi-session treatment tracking

-- 1. Add low-stock alert threshold to medicine_catalog / medicines
DO $$ 
BEGIN 
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'medicine_catalog') THEN
        ALTER TABLE medicine_catalog ADD COLUMN IF NOT EXISTS min_stock_alert INTEGER DEFAULT 10;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'medicines') THEN
        ALTER TABLE medicines ADD COLUMN IF NOT EXISTS min_stock_alert INTEGER DEFAULT 10;
    END IF;
END $$;

-- 2. Add session tracking columns to treatments
ALTER TABLE treatments 
ADD COLUMN IF NOT EXISTS session_number INTEGER DEFAULT 1;

ALTER TABLE treatments 
ADD COLUMN IF NOT EXISTS total_sessions INTEGER DEFAULT 1;
