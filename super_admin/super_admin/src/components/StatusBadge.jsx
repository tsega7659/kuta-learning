const STYLES = {
  FREE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PAID: "bg-amber-50 text-amber-700 border-amber-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  INACTIVE: "bg-slate-100 text-slate-600 border-slate-200",
  SUSPENDED: "bg-rose-50 text-rose-700 border-rose-200",
  UNUSED: "bg-sky-50 text-sky-700 border-sky-200",
  REDEEMED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REVOKED: "bg-rose-50 text-rose-700 border-rose-200",
  UNTAGGED: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-amber-50 text-amber-700 border-amber-200",
  FULLY_TAGGED: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export default function StatusBadge({ status, label }) {
  const cls = STYLES[status] || "bg-slate-100 text-slate-700 border-slate-200";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold tracking-wide uppercase border ${cls}`}
    >
      {label || status}
    </span>
  );
}
