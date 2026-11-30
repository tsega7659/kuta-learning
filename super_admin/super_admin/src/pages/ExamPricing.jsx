import { useEffect, useMemo, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { api } from "../api/client";
import StatusBadge from "../components/StatusBadge";

const DEFAULT_FORM = {
  scopeLevel: "EXAM",
  gradeLevel: "",
  subjectId: "",
  examId: "",
  accessType: "PAID",
  monthlyPrice: "99",
  quarterlyPrice: "249",
  annualPrice: "699",
  perSubjectPrice: "80",
  perExamPrice: "50",
};

export default function ExamPricing() {
  const [rules, setRules] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [gradeFilter, setGradeFilter] = useState("ALL");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [accessFilter, setAccessFilter] = useState("ALL");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTitle, setModalTitle] = useState("");
  const [form, setForm] = useState(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);

  const loadPricing = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/super-admin/pricing");
      setRules(data.rules || []);
      setSubjects(data.subjects || []);
      setExams(data.exams || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load pricing rules");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPricing();
  }, []);

  const availableYears = useMemo(() => {
    return Array.from(new Set(exams.map((e) => e.year))).sort((a, b) => b - a);
  }, [exams]);

  const ruleLookup = useMemo(() => {
    const byExam = new Map();
    const bySubject = new Map();
    const byGrade = new Map();
    for (const r of rules) {
      if (!r.isActive) continue;
      if (r.scopeLevel === "EXAM" && r.examId) byExam.set(r.examId, r);
      else if (r.scopeLevel === "SUBJECT" && r.subjectId) {
        bySubject.set(`${r.subjectId}:${r.gradeLevel || "ALL"}`, r);
      } else if (r.scopeLevel === "GRADE" && r.gradeLevel) {
        byGrade.set(r.gradeLevel, r);
      }
    }
    return { byExam, bySubject, byGrade };
  }, [rules]);

  const getEffectiveRule = (exam) => {
    return (
      ruleLookup.byExam.get(exam.id) ||
      ruleLookup.bySubject.get(`${exam.subjectId}:${exam.gradeLevel}`) ||
      ruleLookup.bySubject.get(`${exam.subjectId}:ALL`) ||
      ruleLookup.byGrade.get(exam.gradeLevel) ||
      null
    );
  };

  const filteredExams = useMemo(() => {
    return exams.filter((e) => {
      if (gradeFilter !== "ALL" && e.gradeLevel !== Number(gradeFilter)) return false;
      if (subjectFilter !== "ALL" && e.subjectId !== subjectFilter) return false;
      if (yearFilter !== "ALL" && e.year !== Number(yearFilter)) return false;
      const status = e.isPremium ? "PAID" : "FREE";
      if (accessFilter !== "ALL" && status !== accessFilter) return false;
      return true;
    });
  }, [exams, gradeFilter, subjectFilter, yearFilter, accessFilter]);

  const openModal = ({ scopeLevel, gradeLevel = "", subjectId = "", examId = "", title }) => {
    let existing = null;
    if (scopeLevel === "EXAM") existing = ruleLookup.byExam.get(examId);
    else if (scopeLevel === "SUBJECT") {
      existing = ruleLookup.bySubject.get(`${subjectId}:${gradeLevel || "ALL"}`);
    } else if (scopeLevel === "GRADE") {
      existing = ruleLookup.byGrade.get(Number(gradeLevel));
    }

    setModalTitle(title);
    setForm({
      scopeLevel,
      gradeLevel: gradeLevel ? String(gradeLevel) : "",
      subjectId: subjectId || "",
      examId: examId || "",
      accessType: existing?.accessType || "PAID",
      monthlyPrice: existing?.monthlyPrice != null ? String(existing.monthlyPrice) : "99",
      quarterlyPrice: existing?.quarterlyPrice != null ? String(existing.quarterlyPrice) : "249",
      annualPrice: existing?.annualPrice != null ? String(existing.annualPrice) : "699",
      perSubjectPrice: existing?.perSubjectPrice != null ? String(existing.perSubjectPrice) : "80",
      perExamPrice: existing?.perExamPrice != null ? String(existing.perExamPrice) : "50",
    });
    setModalOpen(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.post("/super-admin/pricing", {
        scopeLevel: form.scopeLevel,
        gradeLevel: form.gradeLevel ? Number(form.gradeLevel) : null,
        subjectId: form.subjectId || null,
        examId: form.examId || null,
        accessType: form.accessType,
        monthlyPrice: form.monthlyPrice,
        quarterlyPrice: form.quarterlyPrice,
        annualPrice: form.annualPrice,
        perSubjectPrice: form.perSubjectPrice,
        perExamPrice: form.perExamPrice,
        isActive: true,
      });
      setModalOpen(false);
      await loadPricing();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save pricing rule");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Exam Business Logic &amp; Pricing Rules
          </h2>
          <p className="text-xs text-slate-500">
            Configure FREE vs. PAID access at the Grade, Subject, or individual Exam (Year) level in ETB.
          </p>
        </div>

        {/* Grade-level quick actions */}
        <div className="flex items-center gap-2">
          {[6, 8, 12].map((g) => (
            <button
              key={g}
              onClick={() =>
                openModal({
                  scopeLevel: "GRADE",
                  gradeLevel: g,
                  title: `Configure Grade ${g} Pricing Rule`,
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-white border border-gray-200 rounded-md hover:bg-[#edf4fa] hover:border-[#0F4C81]/30 text-[#0B3A63] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#f26522]" />
              Grade {g} Rule
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-md">
          {error}
        </div>
      )}

      {/* Quick-Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Grade:</span>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
          >
            <option value="ALL">All Grades</option>
            <option value="6">Grade 6</option>
            <option value="8">Grade 8</option>
            <option value="12">Grade 12</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Subject:</span>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
          >
            <option value="ALL">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Year:</span>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
          >
            <option value="ALL">All Years</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Access:</span>
          <select
            value={accessFilter}
            onChange={(e) => setAccessFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
          >
            <option value="ALL">All</option>
            <option value="FREE">FREE</option>
            <option value="PAID">PAID</option>
          </select>
        </div>

        {subjectFilter !== "ALL" && (
          <button
            onClick={() => {
              const subj = subjects.find((s) => s.id === subjectFilter);
              openModal({
                scopeLevel: "SUBJECT",
                gradeLevel: gradeFilter !== "ALL" ? gradeFilter : "",
                subjectId: subjectFilter,
                title: `Configure Subject Rule: ${subj?.name || ""}${
                  gradeFilter !== "ALL" ? ` (Grade ${gradeFilter})` : ""
                }`,
              });
            }}
            className="ml-auto px-2.5 py-1 text-xs font-semibold bg-[#edf4fa] text-[#0F4C81] border border-[#0F4C81]/20 rounded hover:bg-[#dceaf7] cursor-pointer"
          >
            Apply Rule to Selected Subject
          </button>
        )}
      </div>

      {/* Exam Pricing Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                <th className="px-4 py-2.5">Grade</th>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Year</th>
                <th className="px-4 py-2.5">Stream</th>
                <th className="px-4 py-2.5">Access</th>
                <th className="px-4 py-2.5 text-right">Monthly (ETB)</th>
                <th className="px-4 py-2.5 text-right">Per Subject</th>
                <th className="px-4 py-2.5 text-right">Per Exam</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    Loading exam pricing matrix...
                  </td>
                </tr>
              ) : filteredExams.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    No exams match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredExams.map((exam) => {
                  const rule = getEffectiveRule(exam);
                  const accessStatus = exam.isPremium ? "PAID" : "FREE";
                  return (
                    <tr key={exam.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        Grade {exam.gradeLevel}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">{exam.subject?.name}</td>
                      <td className="px-4 py-2.5 tabular-nums text-slate-700">{exam.year}</td>
                      <td className="px-4 py-2.5 text-slate-500">{exam.stream || "COMMON"}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={accessStatus} />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {accessStatus === "FREE"
                          ? "0"
                          : rule?.monthlyPrice != null
                          ? `${rule.monthlyPrice}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {accessStatus === "FREE"
                          ? "0"
                          : rule?.perSubjectPrice != null
                          ? `${rule.perSubjectPrice}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {accessStatus === "FREE"
                          ? "0"
                          : rule?.perExamPrice != null
                          ? `${rule.perExamPrice}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() =>
                            openModal({
                              scopeLevel: "EXAM",
                              gradeLevel: exam.gradeLevel,
                              subjectId: exam.subjectId,
                              examId: exam.id,
                              title: `Configure ${exam.subject?.name} (${exam.year}) · Grade ${exam.gradeLevel}`,
                            })
                          }
                          className="px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#edf4fa] rounded border border-[#0F4C81]/25 cursor-pointer"
                        >
                          Configure
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pricing Configuration Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-md">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">{modalTitle}</h3>
              <button
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Access Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {["FREE", "PAID"].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, accessType: t }))}
                      className={`py-2 text-xs font-semibold rounded-md border cursor-pointer ${
                        form.accessType === t
                          ? "bg-[#0F4C81] text-white border-[#0F4C81]"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {form.accessType === "PAID" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Monthly Pass (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.monthlyPrice}
                      onChange={(e) => setForm({ ...form, monthlyPrice: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Quarterly Pass (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.quarterlyPrice}
                      onChange={(e) => setForm({ ...form, quarterlyPrice: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Annual Pass (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.annualPrice}
                      onChange={(e) => setForm({ ...form, annualPrice: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Per-Subject (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.perSubjectPrice}
                      onChange={(e) => setForm({ ...form, perSubjectPrice: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Per-Exam Paper (ETB)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.perExamPrice}
                      onChange={(e) => setForm({ ...form, perExamPrice: e.target.value })}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#f26522] hover:bg-[#d95314] rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Rule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
