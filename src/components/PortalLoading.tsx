export default function PortalLoading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-48 rounded-[10px] bg-line/60" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="h-24 rounded-card bg-line/40" />
        <div className="h-24 rounded-card bg-line/40" />
        <div className="h-24 rounded-card bg-line/40" />
        <div className="h-24 rounded-card bg-line/40" />
      </div>
      <div className="h-44 rounded-card bg-line/35" />
    </div>
  );
}
