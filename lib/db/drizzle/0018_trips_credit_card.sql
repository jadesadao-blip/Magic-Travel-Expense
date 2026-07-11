-- Task: credit card as a second funding source on external plans.
-- trips.credit_card_amounts stores the per-currency credit limit breakdown,
--   e.g. [{"currency":"USD","amount":1000}] (same shape as cash_amounts).
-- trips.total_credit is the derived LAK-equivalent (converted with the trip's
--   rates at write time), mirroring the total_cash/cash_amounts contract.
-- daily_expenses.payment_method records how an external expense was paid
--   ('CASH' | 'CREDIT_CARD'); NULL means cash (legacy rows / employee trips).
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "credit_card_amounts" jsonb;
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "total_credit" double precision;
ALTER TABLE "daily_expenses" ADD COLUMN IF NOT EXISTS "payment_method" text;
