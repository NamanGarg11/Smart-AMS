export function ReportCoverageNotice({ unknown }: { unknown: boolean }) {
  if (!unknown) return null;
  return <p className="mb-5 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
    Some historical enrollment is unknown. These totals cover recorded rosters only.
  </p>;
}
