"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { StepBar, inputClass, Badge } from "@/components/ui";
import { formatRupees, rupeesToPaise } from "@/lib/money";

type Labels = {
  steps: string[];
  title: string;
  category: string;
  units: string;
  unitLabel: string;
  dueDate: string;
  group: string;
  material: string;
  labour: string;
  transport: string;
  margin: string;
  next: string;
  back: string;
  submit: string;
  review: string;
  price: string;
  fee: string;
  total: string;
  formula: string;
  noFee: string;
  categories: Record<string, string>;
};

export function OrderWizard({
  action,
  labels,
  feePct,
  groups,
  defaultShgId,
  selectFieldName = "shgId",
  showLocationFilter = true,
}: {
  action: (formData: FormData) => void;
  labels: Labels;
  feePct: number;
  groups: { id: string; name: string; village: string }[];
  defaultShgId: string;
  selectFieldName?: string;
  showLocationFilter?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState(defaultShgId);
  const [units, setUnits] = useState(120);
  const [materialSource, setMaterialSource] = useState<"advance" | "buyer_supplied">("advance");
  const [material, setMaterial] = useState("12000");
  const [labour, setLabour] = useState("9000");
  const [costsEdited, setCostsEdited] = useState(false);
  const [transport, setTransport] = useState("1500");
  const [marginPct, setMarginPct] = useState(20);

  const materialPaise = materialSource === "buyer_supplied" ? 0 : safePaise(material);
  const labourPaise = safePaise(labour);
  const transportPaise = safePaise(transport);
  const cost = materialPaise + labourPaise + transportPaise;
  const pricePaise = marginPct >= 100 ? cost : Math.ceil((cost * 100) / (100 - marginPct));
  const marginPaise = pricePaise - cost;
  const feePaise = Math.round((pricePaise * feePct) / 100);
  const totalPaise = pricePaise + feePaise;

  const locations = Array.from(new Set(groups.map((g) => g.village).filter(Boolean))).sort();
  const filteredGroups =
    showLocationFilter && locationFilter
      ? groups.filter((g) => g.village === locationFilter)
      : groups;
  const activeGroupId = filteredGroups.some((g) => g.id === selectedGroupId)
    ? selectedGroupId
    : (filteredGroups[0]?.id ?? "");

  const stepValid = [
    title.trim().length > 1 && units > 0 && Boolean(activeGroupId),
    (materialSource === "buyer_supplied" || materialPaise >= 0) && labourPaise > 0,
    marginPct >= 0 && marginPct < 100,
    true,
  ][step];

  return (
    <form action={action} className="space-y-4">
      <StepBar steps={labels.steps} current={step} />
      <input type="hidden" name="transport" value={transport} />
      <input type="hidden" name="marginPct" value={marginPct} />

      <div className={step === 0 ? "" : "hidden"} aria-hidden={step !== 0}>
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.title}</span>
          <input name="title" value={title} onChange={(event) => setTitle(event.target.value)} required className={inputClass} />
        </label>
        {showLocationFilter && locations.length > 0 ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">Filter by location</span>
              <select
                aria-label="Filter by location"
                value={locationFilter}
                onChange={(event) => {
                  const nextLoc = event.target.value;
                  setLocationFilter(nextLoc);
                  const matching = nextLoc ? groups.filter((g) => g.village === nextLoc) : groups;
                  if (matching[0] && !matching.some((g) => g.id === selectedGroupId)) {
                    setSelectedGroupId(matching[0].id);
                  }
                }}
                className={inputClass}
              >
                <option value="">All locations ({groups.length})</option>
                {locations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">
                {labels.group} ({filteredGroups.length})
              </span>
              <select
                name={selectFieldName}
                value={activeGroupId}
                onChange={(event) => setSelectedGroupId(event.target.value)}
                className={inputClass}
              >
                {filteredGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name} · {group.village}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <label className="mt-3 block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.group}</span>
            <select
              name={selectFieldName}
              value={activeGroupId}
              onChange={(event) => setSelectedGroupId(event.target.value)}
              className={inputClass}
            >
              {filteredGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} · {group.village}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.category}</span>
          <select name="category" className={inputClass} defaultValue="GARMENTS">
            {Object.entries(labels.categories).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.units}</span>
            <input
              name="units"
              type="number"
              min={1}
              value={units}
              onChange={(event) => {
                const next = Number(event.target.value);
                setUnits(next);
                if (!costsEdited && Number.isFinite(next) && next > 0) {
                  if (materialSource !== "buyer_supplied") setMaterial(String(Math.round(next * 100)));
                  setLabour(String(Math.round(next * 75)));
                }
              }}
              required
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.unitLabel}</span>
            <input name="unitLabel" defaultValue="pieces" className={inputClass} />
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.dueDate}</span>
          <input name="dueAt" type="date" required className={inputClass} />
        </label>
      </div>

      <div className={step === 1 ? "" : "hidden"} aria-hidden={step !== 1}>
        <div className="mb-4 rounded-[10px] border border-line bg-surface-low p-3">
          <p className="mb-2 text-sm font-bold text-ink">Raw Material Sourcing</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMaterialSource("advance")}
              className={`min-h-[40px] rounded-[8px] border px-3 text-sm font-semibold transition-colors ${
                materialSource === "advance"
                  ? "border-teal bg-teal text-white"
                  : "border-line bg-white text-ink"
              }`}
            >
              Provide raw material advance (₹)
            </button>
            <button
              type="button"
              onClick={() => {
                setMaterialSource("buyer_supplied");
                setMaterial("0");
              }}
              className={`min-h-[40px] rounded-[8px] border px-3 text-sm font-semibold transition-colors ${
                materialSource === "buyer_supplied"
                  ? "border-teal bg-teal text-white"
                  : "border-line bg-white text-ink"
              }`}
            >
              Buyer supplies raw materials directly
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.material}</span>
            <input
              name="material"
              inputMode="decimal"
              value={materialSource === "buyer_supplied" ? "0" : material}
              readOnly={materialSource === "buyer_supplied"}
              onChange={(event) => {
                setCostsEdited(true);
                setMaterial(event.target.value);
              }}
              required
              className={`${inputClass} ${materialSource === "buyer_supplied" ? "bg-surface-low text-muted" : ""}`}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.labour}</span>
            <input
              name="labour"
              inputMode="decimal"
              value={labour}
              onChange={(event) => {
                setCostsEdited(true);
                setLabour(event.target.value);
              }}
              required
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.transport}</span>
            <input
              inputMode="decimal"
              value={transport}
              onChange={(event) => setTransport(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">{labels.margin}</span>
            <input
              type="number"
              min={0}
              max={90}
              value={marginPct}
              onChange={(event) => setMarginPct(Number(event.target.value))}
              className={inputClass}
            />
          </label>
        </div>
      </div>

      <div className={step === 2 ? "" : "hidden"} aria-hidden={step !== 2}>
        <div className="rounded-card border-2 border-line bg-card p-4">
          <dl className="space-y-1 text-ink">
            <div className="flex justify-between">
              <dt>{labels.material}</dt>
              <dd className="tabular-nums">{formatRupees(materialPaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{labels.labour}</dt>
              <dd className="tabular-nums">{formatRupees(labourPaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{labels.transport}</dt>
              <dd className="tabular-nums">{formatRupees(transportPaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{labels.margin}</dt>
              <dd className="tabular-nums">{formatRupees(marginPaise)}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-1">
              <dt>{labels.price}</dt>
              <dd className="font-bold tabular-nums">{formatRupees(pricePaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{labels.fee}</dt>
              <dd className="tabular-nums">{formatRupees(feePaise)}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-1 text-lg">
              <dt className="font-bold">{labels.total}</dt>
              <dd className="font-bold tabular-nums">{formatRupees(totalPaise)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-sm text-muted">{labels.noFee}</p>
        </div>
      </div>

      <div className={step === 3 ? "" : "hidden"} aria-hidden={step !== 3}>
        <div className="rounded-card border-2 border-teal bg-[#eef5f3] p-4">
          <Badge tone="info">{labels.review}</Badge>
          <p className="mt-2 text-lg font-bold text-ink">{title}</p>
          <p className="text-muted">
            {units} · {formatRupees(totalPaise)}
          </p>
          <p className="mt-2 text-sm text-ink">{labels.formula}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => setStep((value) => value - 1)}
            className="min-h-[44px] rounded-card border-2 border-line bg-white px-4 font-semibold text-ink"
          >
            {labels.back}
          </button>
        ) : null}
        {step < 3 ? (
          <button
            type="button"
            disabled={!stepValid}
            onClick={() => setStep((value) => value + 1)}
            className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-semibold text-white disabled:opacity-50"
          >
            {labels.next}
          </button>
        ) : (
          <SubmitButton
            pendingText="Creating order..."
            className="min-h-[48px] rounded-card border-2 border-teal bg-teal px-5 font-bold text-white"
          >
            {labels.submit}
          </SubmitButton>
        )}
      </div>
    </form>
  );
}

function safePaise(value: string): number {
  try {
    return rupeesToPaise(value || "0");
  } catch {
    return 0;
  }
}
