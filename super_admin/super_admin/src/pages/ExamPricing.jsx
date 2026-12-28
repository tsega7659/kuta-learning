import { useEffect, useMemo, useState } from "react";
import { SlidersHorizontal, X, CheckCircle2, XCircle, Receipt, Image as ImageIcon } from "lucide-react";
import { api } from "../api/client";
import StatusBadge from "../components/StatusBadge";

const resolveUploadUrl = (url) => {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  const base = (api.defaults.baseURL || "").replace(/\/api\/?$/, "");
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
};

const DEFAULT_FORM = {
  scopeLevel: "EXAM",
  gradeLevel: "",
  subjectId: "",
  examId: "",
  accessType: "PAID",
  shortNotesAccess: "FREE",
  perExamPrice: "",
  subjectExamsPrice: "",
  yearExamsPrice: "",
  allSubjectsExamPrice: "",
  shortNotesPrice: "",
  allShortNotesPrice: "",
};

const SCOPE_LABELS = {
  EXAM: "Single Exam",
  MULTI_EXAM: "Multiple Exams",
  SUBJECT: "Subject Bundle",
  YEAR: "Full Year Bundle",
  ALL_SUBJECTS: "All Subjects Bundle",
};

export default function ExamPricing() {
  const [activeView, setActiveView] = useState("pricing");
  const [rules, setRules] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [exams, setExams] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [purchaseFilter, setPurchaseFilter] = useState("ALL");
  const [processingPurchaseId, setProcessingPurchaseId] = useState(null);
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

  // Screenshot preview / reject modal
  const [previewPurchase, setPreviewPurchase] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadPricing = async () => {
    setLoading(true);
    setError("");
    try {
      const [pricingRes, purchasesRes] = await Promise.all([
        api.get("/super-admin/pricing"),
        api.get("/super-admin/exam-purchases"),
      ]);
      setRules(pricingRes.data.rules || []);
      setSubjects(pricingRes.data.subjects || []);
      setExams(pricingRes.data.exams || []);
      setPurchases(purchasesRes.data.purchases || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load pricing & purchases");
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
      const rule =
        ruleLookup.byExam.get(e.id) ||
        ruleLookup.bySubject.get(`${e.subjectId}:${e.gradeLevel}`) ||
        ruleLookup.bySubject.get(`${e.subjectId}:ALL`) ||
        ruleLookup.byGrade.get(e.gradeLevel);
      const status = rule?.accessType || e.accessType || (e.isPremium ? "PAID" : "FREE");
      if (accessFilter !== "ALL" && status !== accessFilter) return false;
      return true;
    });
  }, [exams, gradeFilter, subjectFilter, yearFilter, accessFilter, ruleLookup]);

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
      shortNotesAccess:
        existing?.shortNotesAccess ||
        (existing?.shortNotesPrice != null && existing.shortNotesPrice > 0 ? "PAID" : "FREE"),
      perExamPrice: existing?.perExamPrice != null ? String(existing.perExamPrice) : "",
      subjectExamsPrice: existing?.subjectExamsPrice != null ? String(existing.subjectExamsPrice) : "",
      yearExamsPrice: existing?.yearExamsPrice != null ? String(existing.yearExamsPrice) : "",
      allSubjectsExamPrice: existing?.allSubjectsExamPrice != null ? String(existing.allSubjectsExamPrice) : "",
      shortNotesPrice: existing?.shortNotesPrice != null ? String(existing.shortNotesPrice) : "",
      allShortNotesPrice: existing?.allShortNotesPrice != null ? String(existing.allShortNotesPrice) : "",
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
        shortNotesAccess: form.shortNotesAccess,
        perExamPrice: form.perExamPrice || null,
        subjectExamsPrice: form.subjectExamsPrice || null,
        yearExamsPrice: form.yearExamsPrice || null,
        allSubjectsExamPrice: form.allSubjectsExamPrice || null,
        shortNotesPrice: form.shortNotesPrice || null,
        allShortNotesPrice: form.allShortNotesPrice || null,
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

  const handlePurchaseAction = async (purchaseId, action, reason = "") => {
    setProcessingPurchaseId(purchaseId);
    setError("");
    try {
      await api.post(
        `/super-admin/exam-purchases/${purchaseId}/${action}`,
        action === "cancel" && reason.trim() ? { reason: reason.trim() } : undefined
      );
      setPreviewPurchase(null);
      setRejectReason("");
      await loadPricing();
    } catch (err) {
      setError(err.response?.data?.message || `Failed to ${action} purchase`);
    } finally {
      setProcessingPurchaseId(null);
    }
  };

  const pendingPurchasesCount = useMemo(
    () => purchases.filter((p) => p.status === "PENDING").length,
    [purchases]
  );

  const filteredPurchases = useMemo(() => {
    if (purchaseFilter === "ALL") return purchases;
    return purchases.filter((p) => p.status === purchaseFilter);
  }, [purchases, purchaseFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Exam Business Logic &amp; Bundle Pricing
          </h2>
          <p className="text-xs text-slate-500">
            Configure per-exam, full-subject, and all-subjects pricing for national exams and short notes, and confirm student payments.
          </p>
        </div>

        {/* View Switcher + Grade-level quick actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 mr-2">
            <button
              type="button"
              onClick={() => setActiveView("pricing")}
              className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                activeView === "pricing"
                  ? "bg-[#0F4C81] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Pricing Matrix
            </button>
            <button
              type="button"
              onClick={() => setActiveView("purchases")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                activeView === "purchases"
                  ? "bg-[#0F4C81] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Purchases
              {pendingPurchasesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#f26522] text-white text-[10px] font-bold">
                  {pendingPurchasesCount}
                </span>
              )}
            </button>
          </div>

          {activeView === "pricing" && [6, 8, 12].map((g) => (
            <button
              key={g}
              onClick={() =>
                openModal({
                  scopeLevel: "GRADE",
                  gradeLevel: g,
                  title: `Configure Grade ${g} Pricing & Bundles`,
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

      {activeView === "purchases" ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">Status:</span>
              {["ALL", "PENDING", "PAID", "CANCELLED"].map((statusOption) => (
                <button
                  key={statusOption}
                  type="button"
                  onClick={() => setPurchaseFilter(statusOption)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer ${
                    purchaseFilter === statusOption
                      ? "bg-[#0F4C81] text-white border-[#0F4C81]"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {statusOption}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500">
              Showing {filteredPurchases.length} purchase(s)
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Scope</th>
                    <th className="px-4 py-2.5">Covers</th>
                    <th className="px-4 py-2.5">Items</th>
                    <th className="px-4 py-2.5">Payment</th>
                    <th className="px-4 py-2.5 text-right">Amount (ETB)</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        Loading student purchase requests...
                      </td>
                    </tr>
                  ) : filteredPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No purchase requests found.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchases.map((p) => {
                      const coverage = p.includesExams && p.includesShortNotes
                        ? "Exams + Short Notes"
                        : p.includesShortNotes
                        ? "Short Notes Only"
                        : "Exams Only";
                      const itemsLabel = p.allSubjects
                        ? `All Subjects (Grade ${p.gradeLevel || "-"})`
                        : p.scopeLevel === "YEAR" && p.year
                        ? `Year ${p.year} All Subjects (Grade ${p.gradeLevel || "-"})`
                        : p.subjectNames?.length
                        ? `${p.subjectNames.join(", ")}${p.gradeLevel ? ` · Grade ${p.gradeLevel}` : ""}`
                        : p.examTitles?.length
                        ? p.examTitles.join(", ")
                        : "—";

                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {p.student?.studentProfile?.name || "Student"}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {p.student?.email}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-700">
                            {SCOPE_LABELS[p.scopeLevel] || p.scopeLevel}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{coverage}</td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate" title={itemsLabel}>
                            {itemsLabel}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-col gap-1 items-start">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                p.paymentMethod === "SCREENSHOT"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-sky-100 text-sky-800"
                              }`}>
                                {p.paymentMethod || "CHAPA"}
                              </span>
                              {p.paymentScreenshotUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewPurchase(p);
                                    setRejectReason(p.rejectionReason || "");
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81] hover:underline cursor-pointer"
                                >
                                  <ImageIcon className="w-3 h-3" />
                                  View Receipt
                                </button>
                              )}
                              {p.paymentReference && (
                                <span className="text-[10px] text-slate-500">
                                  Ref: {p.paymentReference}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                            {p.amount}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={p.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {p.status === "PENDING" ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={processingPurchaseId === p.id}
                                  onClick={() => handlePurchaseAction(p.id, "confirm")}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded disabled:opacity-60 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  disabled={processingPurchaseId === p.id}
                                  onClick={() => handlePurchaseAction(p.id, "cancel")}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded border border-rose-200 disabled:opacity-60 cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {p.paidAt ? new Date(p.paidAt).toLocaleDateString() : "Closed"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Grade Bundle Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[6, 8, 12].map((g) => {
              const gRule = ruleLookup.byGrade.get(g);
              const notesStatus = gRule?.shortNotesAccess || "FREE";
              return (
                <div key={g} className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-[#0B3A63]">
                      Grade {g} Rules (Exams: {gRule?.accessType || "FREE"} · Notes: {notesStatus})
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      1 Year:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.yearExamsPrice != null ? `${gRule.yearExamsPrice} ETB` : "Sum"}
                      </span>
                      {" · "}
                      All Exams:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.allSubjectsExamPrice != null ? `${gRule.allSubjectsExamPrice} ETB` : "Sum"}
                      </span>
                      {" · "}
                      All Notes:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.allShortNotesPrice != null ? `${gRule.allShortNotesPrice} ETB` : "Sum"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openModal({
                        scopeLevel: "GRADE",
                        gradeLevel: g,
                        title: `Configure Grade ${g} Pricing & Bundles`,
                      })
                    }
                    className="px-2 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#edf4fa] rounded border border-[#0F4C81]/25 cursor-pointer"
                  >
                    Edit
                  </button>
                </div>
              );
            })}
          </div>

          {/* Subject-Level Rules Strip (National Exams & Short Notes per Subject) */}
          {subjects.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-[#0B3A63]">
                  Subject Rules (National Exams &amp; Short Notes)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Click a subject to set Subject Exams &amp; Short Notes access/pricing
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {subjects.map((sub) => {
                  const g = gradeFilter !== "ALL" ? gradeFilter : "";
                  const sRule =
                    ruleLookup.bySubject.get(`${sub.id}:${g || "ALL"}`) ||
                    ruleLookup.bySubject.get(`${sub.id}:12`) ||
                    ruleLookup.bySubject.get(`${sub.id}:ALL`);
                  const isNotesPaid = sRule?.shortNotesAccess === "PAID";
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() =>
                        openModal({
                          scopeLevel: "SUBJECT",
                          gradeLevel: g,
                          subjectId: sub.id,
                          title: `Configure Subject Rule: ${sub.name}${g ? ` (Grade ${g})` : ""}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border border-slate-200 bg-slate-50 hover:bg-[#edf4fa] hover:border-[#0F4C81]/30 text-slate-800 cursor-pointer"
                    >
                      <span>{sub.name}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        isNotesPaid
                          ? "bg-orange-100 text-[#d95314]"
                          : "bg-emerald-100 text-emerald-700"
                      }`}>
                        Notes: {isNotesPaid ? `${sRule?.shortNotesPrice ?? "PAID"} ETB` : "FREE"}
                      </span>
                    </button>
                  );
                })}
              </div>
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
            <option value="PREVIEW">PREVIEW</option>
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
                <th className="px-4 py-2.5 text-right">Exam only (ETB)</th>
                <th className="px-4 py-2.5 text-right">Subject Bundle (ETB)</th>
                <th className="px-4 py-2.5 text-right">Short notes (ETB)</th>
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
                  const accessStatus =
                    rule?.accessType || exam.accessType || (exam.isPremium ? "PAID" : "FREE");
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
                          : rule?.perExamPrice != null
                          ? `${rule.perExamPrice}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {accessStatus === "FREE"
                          ? "0"
                          : rule?.subjectExamsPrice != null
                          ? `${rule.subjectExamsPrice}`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {rule?.shortNotesPrice != null
                          ? `${rule.shortNotesPrice}`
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
                  National Exam Access
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {["FREE", "PAID", "PREVIEW"].map((t) => (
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
                {form.accessType === "PREVIEW" && (
                  <p className="mt-2 text-[11px] text-slate-500">
                    Students can try the first five questions before purchasing.
                  </p>
                )}
              </div>

              {form.scopeLevel !== "EXAM" && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Short Notes Access
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {["FREE", "PAID"].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, shortNotesAccess: t }))}
                        className={`py-2 text-xs font-semibold rounded-md border cursor-pointer ${
                          form.shortNotesAccess === t
                            ? "bg-[#f26522] text-white border-[#f26522]"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(form.accessType !== "FREE" || form.shortNotesAccess !== "FREE") && (
                <div className="grid grid-cols-2 gap-3">
                  {form.accessType !== "FREE" && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Exam only (ETB, one-time)
                      </label>
                      <input
                        type="number"
                        required={form.scopeLevel === "EXAM"}
                        min="0"
                        step="0.01"
                        value={form.perExamPrice}
                        onChange={(e) => setForm({ ...form, perExamPrice: e.target.value })}
                        placeholder="Single exam price"
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}
                  {(form.scopeLevel !== "EXAM" && form.shortNotesAccess !== "FREE") && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Short notes / subject (ETB)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.shortNotesPrice}
                        onChange={(e) => setForm({ ...form, shortNotesPrice: e.target.value })}
                        placeholder="Price per subject notes"
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}
                  {form.accessType !== "FREE" &&
                    (form.scopeLevel === "SUBJECT" || form.scopeLevel === "GRADE") && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Full subject exams (ETB)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.subjectExamsPrice}
                          onChange={(e) =>
                            setForm({ ...form, subjectExamsPrice: e.target.value })
                          }
                          placeholder="All exams in 1 subject"
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}
                  {form.scopeLevel === "GRADE" && (
                    <>
                      {form.accessType !== "FREE" && (
                        <>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              One year all exams (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.yearExamsPrice}
                              onChange={(e) =>
                                setForm({ ...form, yearExamsPrice: e.target.value })
                              }
                              placeholder="All subjects for 1 year"
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              All subjects exams (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.allSubjectsExamPrice}
                              onChange={(e) =>
                                setForm({ ...form, allSubjectsExamPrice: e.target.value })
                              }
                              placeholder="Pay once for all subjects"
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        </>
                      )}
                      {form.shortNotesAccess !== "FREE" && (
                        <div className="col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            All subjects short notes bundle (ETB)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.allShortNotesPrice}
                            onChange={(e) =>
                              setForm({ ...form, allShortNotesPrice: e.target.value })
                            }
                            placeholder="Pay once to unlock all subjects' short notes"
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}
                    </>
                  )}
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

      {/* Payment Screenshot Review Modal */}
      {previewPurchase && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Payment Receipt Verification
                </h3>
                <p className="text-[11px] text-slate-500">
                  {previewPurchase.student?.studentProfile?.name || "Student"} · {previewPurchase.amount} ETB
                </p>
              </div>
              <button
                onClick={() => setPreviewPurchase(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {previewPurchase.paymentReference && (
                <div className="text-xs text-slate-700">
                  <span className="font-semibold">Transaction Ref:</span> {previewPurchase.paymentReference}
                </div>
              )}
              {previewPurchase.paymentNotes && (
                <div className="text-xs text-slate-700">
                  <span className="font-semibold">Student Note:</span> {previewPurchase.paymentNotes}
                </div>
              )}
              <div className="border border-slate-200 rounded-md overflow-hidden bg-slate-50 flex items-center justify-center max-h-96">
                <img
                  src={resolveUploadUrl(previewPurchase.paymentScreenshotUrl)}
                  alt="Payment screenshot"
                  className="max-h-96 w-auto object-contain"
                />
              </div>
              <a
                href={resolveUploadUrl(previewPurchase.paymentScreenshotUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-block text-xs font-semibold text-[#0F4C81] hover:underline"
              >
                Open full-size receipt in new tab
              </a>
              {previewPurchase.status === "PENDING" && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Rejection reason (optional, used if cancelling)
                  </label>
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="e.g. Receipt is blurry or amount does not match"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={processingPurchaseId === previewPurchase.id}
                      onClick={() => handlePurchaseAction(previewPurchase.id, "cancel", rejectReason)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded disabled:opacity-60 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={processingPurchaseId === previewPurchase.id}
                      onClick={() => handlePurchaseAction(previewPurchase.id, "confirm")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve &amp; Unlock
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
