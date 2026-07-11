-- Task: per-currency "total cash brought" on external plans.
-- Stores the traveller's cash breakdown per currency, e.g.
--   [{"currency":"USD","amount":500},{"currency":"THB","amount":2000}]
-- trips.total_cash stays the derived LAK-equivalent (converted with the
-- trip's rates at write time) so all existing kip-based displays keep working.
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "cash_amounts" jsonb;
