-- SakhiSetu backend check — run in pgAdmin Query Tool (F5) or: psql -f scripts/backend-check.sql
-- Safe: SELECT only. Nothing here writes or deletes.

\echo '=== 1. TABLES + ROW COUNTS ==='
SELECT relname AS table_name, n_live_tup AS rows
FROM pg_stat_user_tables
ORDER BY relname;

\echo '=== 2. ORDERS: money must add up (total = price + fee) ==='
SELECT code,
       status,
       units,
       "marginPct"                                  AS margin_pct,
       "feePct"                                     AS fee_pct,
       "pricePaise" / 100.0                         AS price_rs,
       "feePaise" / 100.0                           AS fee_rs,
       "totalPaise" / 100.0                         AS total_rs,
       ("totalPaise" - "pricePaise" - "feePaise")   AS math_error_paise
FROM "Order"
ORDER BY code;

\echo '=== 3. PAYOUT vs ORDER PRICE (payout must equal the price the buyer paid) ==='
-- A payout goes to the SHG account for the whole order price; pay slips are the
-- per-member split of that money, so slips_rs is deliberately NOT equal to payout_rs.
SELECT o.code,
       p.status                                        AS payout_status,
       p.provider,
       p.attempts,
       p."failureReason",
       o."pricePaise" / 100.0                          AS price_rs,
       p."amountPaise" / 100.0                          AS payout_rs,
       (p."amountPaise" - o."pricePaise")               AS gap_paise,
       COUNT(ps.id)                                    AS slips,
       COALESCE(SUM(ps.units), 0)                      AS slip_units
FROM "Order" o
LEFT JOIN "PaySlip" ps ON ps."orderId" = o.id
LEFT JOIN LATERAL (
  SELECT * FROM "Payout" WHERE "orderId" = o.id ORDER BY id DESC LIMIT 1
) p ON TRUE
GROUP BY o.id, o.code, o.units, o."pricePaise", p.status, p.provider, p.attempts, p."failureReason", p."amountPaise"
ORDER BY o.code;

\echo '=== 4. LEDGER: newest 15 events (append-only — next id is always +1) ==='
SELECT id, kind, "amountPaise" / 100.0 AS amount_rs, memo, "createdBy", "correctsId", "createdAt"
FROM "LedgerEvent"
ORDER BY id DESC
LIMIT 15;
SELECT COUNT(*) AS correction_entries FROM "LedgerEvent" WHERE "correctsId" IS NOT NULL;

\echo '=== 5. VOTES + BALLOTS ==='
SELECT o.code, v.status AS vote_status, v."quorumPct", v."requiresTwoThirds",
       (SELECT COUNT(*) FROM "Ballot" b WHERE b."voteId" = v.id)               AS ballots_cast,
       (SELECT COUNT(*) FROM "Member" m WHERE m."shgId" = o."shgId")           AS eligible_members
FROM "Vote" v
JOIN "Order" o ON o.id = v."orderId"
ORDER BY v.id DESC;

\echo '=== 6. LOGIN SECURITY: anyone locked out or with failed attempts? ==='
SELECT "loginId", role, "failedCount", "lockedUntil", "mustChangePin", "lastLoginAt"
FROM "User"
WHERE "failedCount" > 0 OR "lockedUntil" IS NOT NULL OR "mustChangePin" = TRUE
ORDER BY "failedCount" DESC;
SELECT COUNT(*) AS open_sessions FROM "Session";

\echo '=== 7. AUDIT TRAIL: newest 15 actions ==='
SELECT id, "actorRole", action, target, COALESCE("targetId", '-') AS target_id, "createdAt"
FROM "AuditLog"
ORDER BY id DESC
LIMIT 15;

\echo '=== 8. INTEGRITY: things that should never happen (every count must be 0) ==='
SELECT 'orders with bad money math (total <> price + fee)' AS problem, COUNT(*) AS n
  FROM "Order" WHERE "totalPaise" <> "pricePaise" + "feePaise"
UNION ALL
SELECT 'negative ledger amount on a credit event', COUNT(*)
  FROM "LedgerEvent" WHERE "amountPaise" < 0 AND kind <> 'PAYOUT_SENT'
UNION ALL
SELECT 'payout amount <> order price', COUNT(*)
  FROM "Payout" p JOIN "Order" o ON o.id = p."orderId" WHERE p."amountPaise" <> o."pricePaise"
UNION ALL
SELECT 'pay slip units <> order units (where slips exist)', COUNT(*) FROM (
  SELECT o.id FROM "Order" o JOIN "PaySlip" ps ON ps."orderId" = o.id
  GROUP BY o.id, o.units HAVING SUM(ps.units) <> o.units
) bad
UNION ALL
SELECT 'duplicate payout idempotency keys', COUNT(*) FROM (
  SELECT "idempotencyKey" FROM "Payout" GROUP BY "idempotencyKey" HAVING COUNT(*) > 1
) dup
UNION ALL
SELECT 'duplicate webhook deliveries (idempotency broken)', COUNT(*) FROM (
  SELECT provider, "externalId" FROM "WebhookEvent"
  GROUP BY provider, "externalId" HAVING COUNT(*) > 1
) dup2
UNION ALL
SELECT 'invoice lines (product + materials + transport + fee) <> total', COUNT(*)
  FROM "Invoice" WHERE "productPaise" + "materialPaise" + "transportPaise" + "feePaise" <> "totalPaise"
UNION ALL
SELECT 'pay slips exceed the labour budget', COUNT(*) FROM (
  SELECT o.id FROM "Order" o
  JOIN "Quote" q ON q."orderId" = o.id
  JOIN "PaySlip" ps ON ps."orderId" = o.id
  GROUP BY o.id, q."labourPaise" HAVING SUM(ps."amountPaise") > q."labourPaise"
) overpaid;
