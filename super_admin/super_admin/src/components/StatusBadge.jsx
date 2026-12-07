const STYLES = {
  FREE: "bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25",
  PAID: "bg-orange-50 text-[#d95314] border-orange-200",
  PREVIEW: "bg-violet-50 text-violet-700 border-violet-200",
  ACTIVE: "bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25",
  INACTIVE: "bg-slate-100 text-slate-600 border-slate-200",
  SUSPENDED: "bg-rose-50 text-rose-700 border-rose-200",
  UNUSED: "bg-slate-50 text-[#0B3A63] border-slate-300",
  REDEEMED: "bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25",
  REVOKED: "bg-rose-50 text-rose-700 border-rose-200",
  UNTAGGED: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-orange-50 text-[#d95314] border-orange-200",
  FULLY_TAGGED: "bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25",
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
