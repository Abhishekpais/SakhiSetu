import { Badge } from "@/components/ui";
import {
  SAMPLE_STATUS_LABEL,
  SAMPLE_STATUS_STEP,
  type SampleWorkflowStatus,
} from "@/lib/services/sample-workflow";

const MILESTONES = [
  { label: "1. Requirement", minStep: 1 },
  { label: "2. SHG Vote", minStep: 3 },
  { label: "3. Sample Prep", minStep: 6 },
  { label: "4. Buyer Review", minStep: 8 },
  { label: "5. Final SHG Vote", minStep: 12 },
  { label: "6. Bulk Production", minStep: 13 },
];

export function SampleWorkflowProgress({ status }: { status: string }) {
  const key = (status in SAMPLE_STATUS_LABEL
    ? status
    : "BUYER_REQUIREMENT_RECEIVED") as SampleWorkflowStatus;
  const step = SAMPLE_STATUS_STEP[key];
  const label = SAMPLE_STATUS_LABEL[key];
  const isRejected = key === "SHG_REJECTED" || key === "MODIFICATION_REQUESTED";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted">Workflow Stage ({step}/17)</span>
        <Badge tone={isRejected ? "warning" : step >= 13 ? "success" : "info"}>{label}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {MILESTONES.map((m) => {
          const active = step >= m.minStep;
          return (
            <div
              key={m.label}
              className={`rounded-[8px] border px-2 py-1.5 text-center text-[11px] font-semibold ${
                active
                  ? "border-teal bg-[#eef5f3] text-teal"
                  : "border-line bg-surface-low text-muted"
              }`}
            >
              {m.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}
