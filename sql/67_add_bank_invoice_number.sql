-- ============================================================================
-- EASY GOLD MARKETING REPORT - BANK INVOICE NUMBER SUPPORT
-- Run once in the Supabase SQL Editor before importing the new export layout.
-- Safe to run repeatedly.
-- ============================================================================

ALTER TABLE public.monthly_data
ADD COLUMN IF NOT EXISTS bank_invoice_number TEXT;

COMMENT ON COLUMN public.monthly_data.bank_invoice_number IS
    'External bank settlement or invoice reference from the daily export.';

-- Make the new field visible to PostgREST immediately.
NOTIFY pgrst, 'reload schema';
