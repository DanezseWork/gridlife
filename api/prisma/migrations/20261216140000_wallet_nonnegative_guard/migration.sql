-- ============================================================================
-- Wallet balances can never go below zero (gridlife schema only)
-- ============================================================================
-- Balances are derived on read (sum of incoming minus outgoing transactions),
-- so the guard is a row trigger on "Transaction". It runs after every insert,
-- update and delete and re-checks the balance of each wallet the row touched.
-- It covers every write path: the REST API, planned-transaction auto-posts and
-- the gridlife.* assistant SQL functions (log_spend, checkin, ...).
--
-- Existing rows are not validated: the trigger only fires on new changes.
-- The error message starts with GRIDLIFE_WALLET_NEGATIVE so the API can map it
-- to a 400 response.

CREATE OR REPLACE FUNCTION gridlife._assert_wallet_nonnegative(p_wallet_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_name TEXT;
  v_balance NUMERIC;
BEGIN
  IF p_wallet_id IS NULL THEN
    RETURN;
  END IF;

  SELECT w."name" INTO v_name FROM gridlife."Wallet" w WHERE w."id" = p_wallet_id;
  IF v_name IS NULL THEN
    RETURN; -- wallet is being deleted
  END IF;

  SELECT COALESCE(SUM(CASE WHEN t."toWalletId" = p_wallet_id THEN t."amount" ELSE 0 END), 0)
       - COALESCE(SUM(CASE WHEN t."fromWalletId" = p_wallet_id THEN t."amount" ELSE 0 END), 0)
    INTO v_balance
    FROM gridlife."Transaction" t
   WHERE t."fromWalletId" = p_wallet_id OR t."toWalletId" = p_wallet_id;

  IF v_balance < 0 THEN
    RAISE EXCEPTION 'GRIDLIFE_WALLET_NEGATIVE: Not enough in %. This would leave it at %.',
      v_name, to_char(v_balance, 'FM999999999990.00')
      USING ERRCODE = 'check_violation',
            HINT = 'Log the income or transfer that funds it first, or sync the wallet with an adjustment.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._transaction_wallet_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Money leaving a wallet (new or edited spend/transfer).
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM gridlife._assert_wallet_nonnegative(NEW."fromWalletId");
  END IF;

  -- Removing or redirecting money that came into a wallet can also empty it.
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM gridlife._assert_wallet_nonnegative(OLD."toWalletId");
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS "Transaction_wallet_nonnegative" ON gridlife."Transaction";
CREATE TRIGGER "Transaction_wallet_nonnegative"
  AFTER INSERT OR UPDATE OR DELETE ON gridlife."Transaction"
  FOR EACH ROW
  EXECUTE FUNCTION gridlife._transaction_wallet_guard();

REVOKE EXECUTE ON FUNCTION gridlife._assert_wallet_nonnegative(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION gridlife._transaction_wallet_guard() FROM PUBLIC;
