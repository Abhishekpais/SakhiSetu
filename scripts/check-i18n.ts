import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { en } from "../src/lib/i18n/en";
import { hi } from "../src/lib/i18n/hi";
import { kn } from "../src/lib/i18n/kn";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const used = new Set<string>();
const dynamic: string[] = [];

for (const file of walk("src")) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/t\(locale,\s*"([^"]+)"/g)) {
    if (match[1]) used.add(match[1]);
  }
  for (const match of text.matchAll(/t\(locale,\s*`([^`]+)`/g)) {
    if (match[1]) dynamic.push(`${file}: ${match[1]}`);
  }
}

const statuses = [
  "DRAFT", "QUOTED", "SAMPLE_PENDING", "SAMPLE_APPROVED", "VOTING", "VOTE_PASSED",
  "VOTE_REJECTED", "IN_PRODUCTION", "DELIVERY_PENDING", "DELIVERED", "PAYOUT_READY",
  "CLOSED", "REQUESTED", "ACCEPTED", "DECLINED", "VERIFIED", "OPEN", "RESOLVED",
];
for (const status of statuses) used.add(`status.${status}`);

const categories = ["GARMENTS", "FOOD", "HANDICRAFTS"];
for (const category of categories) used.add(`category.${category}`);

const nextSteps = [
  "addCostLines", "shareQuote", "awaitBuyerSample", "openVote", "collectBallots",
  "allocateWork", "reviseOrDrop", "markReady", "awaitBuyerDelivery", "startPayout",
  "closedArchive",
];
for (const step of nextSteps) used.add(`nextStep.${step}`);

const flashes = [
  "saved", "recorded", "sent", "accepted", "declined", "orderCreated", "sampleApproved",
  "paid", "deliveryApproved", "voteOpen", "vote_passed", "vote_rejected", "allocated",
  "handoffVerified", "readyForDelivery", "minutesSaved", "payoutSent",
  "disputeOpen", "disputeSettled", "resetQueued", "resetNeedsApproval", "approved",
  "policyPending", "shgCreated", "leaderCreated", "rulingPending", "reconciled",
  "integrationOk", "scriptSaved",
];
for (const flash of flashes) used.add(`flash.${flash}`);

const errors = [
  "INVALID", "LOCKED_15", "LOCKED_RESET", "PIN_WEAK", "PIN_WRONG", "NOT_FOUND",
  "NOT_ALLOWED", "BLOCKED", "ALREADY",
];
for (const error of errors) used.add(`errors.${error}`);

const missing = [...used].filter((key) => !(key in en)).sort();
console.log(`keys used: ${used.size}`);
console.log(`missing (${missing.length}):`);
for (const key of missing) console.log(`  ${key}`);

// A key present only in English silently reads out English inside a Hindi or
// Kannada screen, so every shipped locale must carry the whole English set.
const dictionaries: [string, Record<string, string>][] = [
  ["hi", hi as Record<string, string>],
  ["kn", kn as Record<string, string>],
];
for (const [name, dict] of dictionaries) {
  const gaps = Object.keys(en).filter((key) => !(key in dict)).sort();
  console.log(`${name} missing (${gaps.length}):`);
  for (const key of gaps.slice(0, 40)) console.log(`  ${key}`);
}
if (dynamic.length > 0) {
  console.log("dynamic keys to review:");
  for (const row of dynamic) console.log(`  ${row}`);
}
