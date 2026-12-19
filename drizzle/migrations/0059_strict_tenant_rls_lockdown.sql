-- Migration 0059: Strict Tenant Isolation (Drop leftover USING(true) authenticated SELECT policies)
-- Every table below already has an owner-scoped policy (auth.uid() = owner_id).
-- Removing the legacy *_select_authenticated policies prevents cross-tenant reads
-- (including app_configuration.admin_pin, vendors, expenses, items, fixed assets, trips, and R/P ledger).

DROP POLICY IF EXISTS "app_configuration_select_authenticated" ON public.app_configuration;
DROP POLICY IF EXISTS "trip_log_select_authenticated" ON public.trip_log;
DROP POLICY IF EXISTS "vendor_master_select_authenticated" ON public.vendor_master;
DROP POLICY IF EXISTS "vendor_ledger_select_authenticated" ON public.vendor_ledger;
DROP POLICY IF EXISTS "item_master_select_authenticated" ON public.item_master;
DROP POLICY IF EXISTS "expense_records_select_authenticated" ON public.expense_records;
DROP POLICY IF EXISTS "fixed_asset_master_select_authenticated" ON public.fixed_asset_master;
DROP POLICY IF EXISTS "rp_accounts_select_authenticated" ON public.rp_accounts;
DROP POLICY IF EXISTS "rp_transactions_select_authenticated" ON public.rp_transactions;
DROP POLICY IF EXISTS "rp_counters_select_authenticated" ON public.rp_counters;

NOTIFY pgrst, 'reload schema';
