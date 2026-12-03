import { useEffect, useState } from "react";
import { Users, BookOpen, Calendar, Building2, KeyRound, RefreshCw } from "lucide-react";
import { api } from "../api/client";

function KpiCard({ title, value, sub, icon: Icon }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-slate-500">{title}</span>
        <Icon className="w-4 h-4 text-slate-400" />
      </div>
      <div className="text-2xl font-semibold text-slate-900 tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-1">{sub}</div>}
    </div>
  );
}

export default function Overview() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/super-admin/analytics");
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  if (loading && !data) {
    return <div className="text-xs text-slate-500 py-8">Loading analytics overview...</div>;
  }

  if (error && !data) {
    return (
      <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-md">
        {error}
      </div>
    );
  }

  const { students, content, licensing, gradeBreakdown = [], recentBatches = [] } = data || {};

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Platform Overview</h2>
          <p className="text-xs text-slate-500">
            Real-time student enrollment, exam inventory, and B2B activation key metrics.
          </p>
        </div>
        <button
          onClick={loadAnalytics}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiCard
          title="Total Students"
          value={students?.total ?? 0}
          sub={`${students?.paying ?? 0} premium accounts`}
          icon={Users}
        />
        <KpiCard
          title="Total Exams"
          value={content?.totalExams ?? 0}
          sub={`${content?.freeExams ?? 0} Free · ${content?.paidExams ?? 0} Paid`}
          icon={BookOpen}
        />
        <KpiCard
          title="Exam Years Covered"
          value={content?.yearsCount ?? 0}
          sub={
            content?.availableYears?.length
              ? `${content.availableYears[content.availableYears.length - 1]} – ${content.availableYears[0]} (${content.totalSubjects} subjects)`
              : `${content?.totalSubjects ?? 0} subjects`
          }
          icon={Calendar}
        />
        <KpiCard
          title="Partner Schools"
          value={licensing?.totalSchools ?? 0}
          sub={`${licensing?.activeSchools ?? 0} active institutions`}
          icon={Building2}
        />
        <KpiCard
          title="Activation Keys"
          value={licensing?.totalKeysGenerated ?? 0}
          sub={`${licensing?.redeemedKeys ?? 0} Redeemed · ${licensing?.availableKeys ?? 0} Available (${licensing?.redemptionRate ?? 0}%)`}
          icon={KeyRound}
        />
      </div>

      {/* Grade Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
            Grade 6, 8 &amp; 12 Breakdown
          </h3>
          <span className="text-[11px] text-slate-500">Students &amp; Exam Monetization</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                <th className="px-4 py-2.5">Grade</th>
                <th className="px-4 py-2.5 text-right">Students</th>
                <th className="px-4 py-2.5 text-right">Total Exams</th>
                <th className="px-4 py-2.5 text-right">Free Exams</th>
                <th className="px-4 py-2.5 text-right">Paid Exams</th>
                <th className="px-4 py-2.5 text-right">Years Covered</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {gradeBreakdown.map((row) => (
                <tr key={row.gradeLevel} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    Grade {row.gradeLevel}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                    {row.students}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                    {row.totalExams}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[#0F4C81] font-semibold">
                    {row.freeExams}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[#d95314] font-semibold">
                    {row.paidExams}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                    {row.yearsCovered > 0
                      ? `${row.yearsCovered} (${row.minYear}–${row.maxYear})`
                      : "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent License Batches */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
            Recent License Batches
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                <th className="px-4 py-2.5">School</th>
                <th className="px-4 py-2.5">Scope</th>
                <th className="px-4 py-2.5">Years</th>
                <th className="px-4 py-2.5 text-right">Quantity</th>
                <th className="px-4 py-2.5 text-right">Redeemed</th>
                <th className="px-4 py-2.5 text-right">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {recentBatches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    No license batches generated yet.
                  </td>
                </tr>
              ) : (
                recentBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{b.schoolName}</td>
                    <td className="px-4 py-2.5 text-slate-700">
                      Grade {b.gradeLevel} · {b.subjectName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                      {b.startYear}–{b.endYear}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{b.quantity}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#0F4C81] font-semibold">
                      {b.redeemed}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#d95314] font-semibold">
                      {b.unused}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
