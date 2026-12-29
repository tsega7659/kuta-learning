import { useEffect, useMemo, useState } from "react";
import {
  SlidersHorizontal,
  X,
  CheckCircle2,
  XCircle,
  Receipt,
  BookOpen,
  FileText,
  Image as ImageIcon,
} from "lucide-react";
import { api } from "../api/client";
import StatusBadge from "../components/StatusBadge";
import TablePagination from "../components/TablePagination";

const resolveUploadUrl = (url) => {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  const base = (api.defaults.baseURL || "").replace(/\/api\/?$/, "");
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
};

const DEFAULT_FORM = {
  mode: "EXAMS", // "EXAMS" | "NOTES"
  existingRuleId: null,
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
  previewPerExamPrice: "",
  previewSubjectExamsPrice: "",
  previewYearExamsPrice: "",
  previewAllSubjectsExamPrice: "",
  shortNotesPrice: "",
  allShortNotesPrice: "",
};

const ruleSourceBadge = (rule, scopeFallbackLabel = "Default") => {
  if (!rule) {
    return (
      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-500">
        {scopeFallbackLabel}
      </span>
    );
  }
  if (rule.scopeLevel === "EXAM") {
    return (
      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
        Exam Override
      </span>
    );
  }
  if (rule.scopeLevel === "SUBJECT") {
    return (
      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        Subject Rule
      </span>
    );
  }
  return (
    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-50 text-sky-700 border border-sky-200">
      Grade Rule
    </span>
  );
};

const SCOPE_LABELS = {
  EXAM: "Single Exam",
  MULTI_EXAM: "Multiple Exams",
  SUBJECT: "Subject Bundle",
  YEAR: "Full Year Bundle",
  ALL_SUBJECTS: "All Subjects Bundle",
};

const paginate = (items, page, pageSize) => {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return items.slice(start, start + pageSize);
};

export default function ExamPricing() {
  const [activeView, setActiveView] = useState("exams"); // "exams" | "notes" | "purchases"
  const [rules, setRules] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [exams, setExams] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [purchaseFilter, setPurchaseFilter] = useState("ALL");
  const [processingPurchaseId, setProcessingPurchaseId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Exam Filters
  const [gradeFilter, setGradeFilter] = useState("ALL");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [accessFilter, setAccessFilter] = useState("ALL");

  // Short Notes Filters
  const [notesGradeFilter, setNotesGradeFilter] = useState("ALL");
  const [notesSubjectFilter, setNotesSubjectFilter] = useState("ALL");
  const [notesAccessFilter, setNotesAccessFilter] = useState("ALL");

  // Pagination state (independent per tab)
  const [examsPage, setExamsPage] = useState(1);
  const [examsPageSize, setExamsPageSize] = useState(10);
  const [notesPage, setNotesPage] = useState(1);
  const [notesPageSize, setNotesPageSize] = useState(10);
  const [purchasesPage, setPurchasesPage] = useState(1);
  const [purchasesPageSize, setPurchasesPageSize] = useState(10);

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

  const availableYears = useMemo(
    () => Array.from(new Set(exams.map((e) => e.year))).sort((a, b) => b - a),
    [exams]
  );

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

  // Status comes ONLY from explicit EXAM or SUBJECT rules; GRADE rules provide default prices only
  const getEffectiveExamStatusRule = (exam) =>
    ruleLookup.byExam.get(exam.id) ||
    ruleLookup.bySubject.get(`${exam.subjectId}:${exam.gradeLevel}`) ||
    ruleLookup.bySubject.get(`${exam.subjectId}:ALL`) ||
    null;

  const getEffectiveNotesStatusRule = (subjectId, gradeLevel) =>
    ruleLookup.bySubject.get(`${subjectId}:${gradeLevel}`) ||
    ruleLookup.bySubject.get(`${subjectId}:ALL`) ||
    null;

  // Filtered Exams
  const filteredExams = useMemo(() => {
    return exams.filter((e) => {
      if (gradeFilter !== "ALL" && e.gradeLevel !== Number(gradeFilter)) return false;
      if (subjectFilter !== "ALL" && e.subjectId !== subjectFilter) return false;
      if (yearFilter !== "ALL" && e.year !== Number(yearFilter)) return false;
      const statusRule = getEffectiveExamStatusRule(e);
      const status = statusRule?.accessType || (e.isPremium ? "PAID" : "FREE");
      if (accessFilter !== "ALL" && status !== accessFilter) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exams, gradeFilter, subjectFilter, yearFilter, accessFilter, ruleLookup]);

  // Build Short Notes rows: Grade × Subject (independent of National Exams)
  const shortNoteRows = useMemo(() => {
    const targetGrades = [6, 8, 12];
    const rows = [];
    for (const grade of targetGrades) {
      for (const sub of subjects) {
        const applies = Array.isArray(sub.gradeLevels)
          ? grade === 12
            ? sub.gradeLevels.some((g) => [9, 10, 11, 12].includes(g))
            : sub.gradeLevels.includes(grade)
          : true;
        if (!applies) continue;

        const statusRule = getEffectiveNotesStatusRule(sub.id, grade);
        const gradeRule = ruleLookup.byGrade.get(grade) || null;
        const notesStatus =
          statusRule?.shortNotesAccess ||
          (statusRule?.shortNotesPrice != null && statusRule.shortNotesPrice > 0 ? "PAID" : "FREE");

        rows.push({
          key: `${grade}:${sub.id}`,
          gradeLevel: grade,
          subject: sub,
          rule: statusRule,
          gradeRule,
          notesStatus,
          customPrice: statusRule?.shortNotesPrice ?? null,
          effectivePrice: statusRule?.shortNotesPrice ?? gradeRule?.shortNotesPrice ?? null,
          allShortNotesPrice: gradeRule?.allShortNotesPrice ?? null,
        });
      }
    }
    return rows.filter((row) => {
      if (notesGradeFilter !== "ALL" && row.gradeLevel !== Number(notesGradeFilter)) return false;
      if (notesSubjectFilter !== "ALL" && row.subject.id !== notesSubjectFilter) return false;
      if (notesAccessFilter !== "ALL" && row.notesStatus !== notesAccessFilter) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjects, ruleLookup, notesGradeFilter, notesSubjectFilter, notesAccessFilter]);

  const filteredPurchases = useMemo(() => {
    if (purchaseFilter === "ALL") return purchases;
    return purchases.filter((p) => p.status === purchaseFilter);
  }, [purchases, purchaseFilter]);

  // Reset pagination when filters change
  useEffect(() => {
    setExamsPage(1);
  }, [gradeFilter, subjectFilter, yearFilter, accessFilter]);
  useEffect(() => {
    setNotesPage(1);
  }, [notesGradeFilter, notesSubjectFilter, notesAccessFilter]);
  useEffect(() => {
    setPurchasesPage(1);
  }, [purchaseFilter]);

  const pagedExams = useMemo(
    () => paginate(filteredExams, examsPage, examsPageSize),
    [filteredExams, examsPage, examsPageSize]
  );
  const pagedNotes = useMemo(
    () => paginate(shortNoteRows, notesPage, notesPageSize),
    [shortNoteRows, notesPage, notesPageSize]
  );
  const pagedPurchases = useMemo(
    () => paginate(filteredPurchases, purchasesPage, purchasesPageSize),
    [filteredPurchases, purchasesPage, purchasesPageSize]
  );

  const openModal = ({
    mode = "EXAMS",
    scopeLevel,
    gradeLevel = "",
    subjectId = "",
    examId = "",
    title,
  }) => {
    let existing = null;
    if (scopeLevel === "EXAM") existing = ruleLookup.byExam.get(examId);
    else if (scopeLevel === "SUBJECT") {
      existing =
        ruleLookup.bySubject.get(`${subjectId}:${gradeLevel || "ALL"}`) ||
        ruleLookup.bySubject.get(`${subjectId}:ALL`);
    } else if (scopeLevel === "GRADE") {
      existing = ruleLookup.byGrade.get(Number(gradeLevel));
    }

    setModalTitle(title);
    setForm({
      mode,
      existingRuleId: existing?.id || null,
      scopeLevel,
      gradeLevel: gradeLevel ? String(gradeLevel) : "",
      subjectId: subjectId || "",
      examId: examId || "",
      // Preserve existing opposite-product settings so editing Exams never overwrites Short Notes & vice versa
      accessType: existing?.accessType || (scopeLevel === "GRADE" ? "FREE" : mode === "EXAMS" ? "PAID" : "FREE"),
      shortNotesAccess:
        existing?.shortNotesAccess ||
        (existing?.shortNotesPrice != null && existing.shortNotesPrice > 0 ? "PAID" : "FREE"),
      perExamPrice: existing?.perExamPrice != null ? String(existing.perExamPrice) : "",
      subjectExamsPrice:
        existing?.subjectExamsPrice != null ? String(existing.subjectExamsPrice) : "",
      yearExamsPrice: existing?.yearExamsPrice != null ? String(existing.yearExamsPrice) : "",
      allSubjectsExamPrice:
        existing?.allSubjectsExamPrice != null ? String(existing.allSubjectsExamPrice) : "",
      previewPerExamPrice:
        existing?.previewPerExamPrice != null ? String(existing.previewPerExamPrice) : "",
      previewSubjectExamsPrice:
        existing?.previewSubjectExamsPrice != null ? String(existing.previewSubjectExamsPrice) : "",
      previewYearExamsPrice:
        existing?.previewYearExamsPrice != null ? String(existing.previewYearExamsPrice) : "",
      previewAllSubjectsExamPrice:
        existing?.previewAllSubjectsExamPrice != null ? String(existing.previewAllSubjectsExamPrice) : "",
      shortNotesPrice: existing?.shortNotesPrice != null ? String(existing.shortNotesPrice) : "",
      allShortNotesPrice:
        existing?.allShortNotesPrice != null ? String(existing.allShortNotesPrice) : "",
    });
    setModalOpen(true);
  };

  const handleRemoveOverride = async () => {
    if (!form.existingRuleId) return;
    setSaving(true);
    setError("");
    try {
      await api.delete(`/super-admin/pricing/${form.existingRuleId}`);
      setModalOpen(false);
      await loadPricing();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to remove override");
    } finally {
      setSaving(false);
    }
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
        perExamPrice: form.perExamPrice !== "" ? form.perExamPrice : null,
        subjectExamsPrice: form.subjectExamsPrice !== "" ? form.subjectExamsPrice : null,
        yearExamsPrice: form.yearExamsPrice !== "" ? form.yearExamsPrice : null,
        allSubjectsExamPrice: form.allSubjectsExamPrice !== "" ? form.allSubjectsExamPrice : null,
        previewPerExamPrice: form.previewPerExamPrice !== "" ? form.previewPerExamPrice : null,
        previewSubjectExamsPrice:
          form.previewSubjectExamsPrice !== "" ? form.previewSubjectExamsPrice : null,
        previewYearExamsPrice:
          form.previewYearExamsPrice !== "" ? form.previewYearExamsPrice : null,
        previewAllSubjectsExamPrice:
          form.previewAllSubjectsExamPrice !== "" ? form.previewAllSubjectsExamPrice : null,
        shortNotesPrice: form.shortNotesPrice !== "" ? form.shortNotesPrice : null,
        allShortNotesPrice: form.allShortNotesPrice !== "" ? form.allShortNotesPrice : null,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Business Logic &amp; Bundle Pricing
          </h2>
          <p className="text-xs text-slate-500">
            Configure National Exams and Short Notes independently, and approve student Chapa or screenshot payments.
          </p>
        </div>

        {/* 3 Independent Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setActiveView("exams")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                activeView === "exams"
                  ? "bg-[#0F4C81] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Exams Pricing
            </button>
            <button
              type="button"
              onClick={() => setActiveView("notes")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                activeView === "notes"
                  ? "bg-[#f26522] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Short Notes
            </button>
            <button
              type="button"
              onClick={() => setActiveView("purchases")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded cursor-pointer ${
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
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-md">
          {error}
        </div>
      )}

      {/* ──────────────────── TAB 1: EXAMS PRICING ──────────────────── */}
      {activeView === "exams" && (
        <div className="space-y-4">
          <div className="bg-sky-50 border border-sky-200 text-sky-900 text-xs p-3 rounded-md space-y-2">
            <div>
              <strong>All exams are FREE by default.</strong> Grade cards below set your{" "}
              <strong>default price template</strong> only — they do <strong>not</strong> lock any exam. Mark each exam (or subject) as <strong>PAID</strong> or <strong>PREVIEW</strong> to activate it; leave its price blank to inherit the Grade default.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 text-[11px]">
              <div className="bg-white/80 border border-sky-200 rounded px-2.5 py-1.5">
                <div className="font-bold text-[#0B3A63]">Single Exam</div>
                <div className="text-slate-600">1 exam paper only (e.g. just 2017 Math).</div>
              </div>
              <div className="bg-white/80 border border-sky-200 rounded px-2.5 py-1.5">
                <div className="font-bold text-[#0B3A63]">Subject Bundle (Full Subject)</div>
                <div className="text-slate-600">All years of 1 subject (e.g. every Math exam).</div>
              </div>
              <div className="bg-white/80 border border-sky-200 rounded px-2.5 py-1.5">
                <div className="font-bold text-[#0B3A63]">One Year Bundle</div>
                <div className="text-slate-600">All subjects for 1 year (e.g. all 2017 exams).</div>
              </div>
              <div className="bg-white/80 border border-sky-200 rounded px-2.5 py-1.5">
                <div className="font-bold text-[#0B3A63]">All Subjects Bundle</div>
                <div className="text-slate-600">Every subject &amp; every year in this grade.</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[6, 8, 12].map((g) => {
              const gRule = ruleLookup.byGrade.get(g);
              return (
                <div
                  key={g}
                  className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-bold text-[#0B3A63]">
                      Grade {g} Default Exam Prices
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      Exam:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.perExamPrice != null ? `${gRule.perExamPrice} ETB` : "—"}
                      </span>
                      {" · "}
                      Subject:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.subjectExamsPrice != null ? `${gRule.subjectExamsPrice} ETB` : "—"}
                      </span>
                      {" · "}
                      1 Year:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.yearExamsPrice != null ? `${gRule.yearExamsPrice} ETB` : "—"}
                      </span>
                      {" · "}
                      All:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.allSubjectsExamPrice != null
                          ? `${gRule.allSubjectsExamPrice} ETB`
                          : "—"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openModal({
                        mode: "EXAMS",
                        scopeLevel: "GRADE",
                        gradeLevel: g,
                        title: `Grade ${g} Default Exam Prices`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#edf4fa] rounded border border-[#0F4C81]/25 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    Edit
                  </button>
                </div>
              );
            })}
          </div>

          {/* Exam Filters */}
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
                    mode: "EXAMS",
                    scopeLevel: "SUBJECT",
                    gradeLevel: gradeFilter !== "ALL" ? gradeFilter : "",
                    subjectId: subjectFilter,
                    title: `Configure Subject Exams: ${subj?.name || ""}${
                      gradeFilter !== "ALL" ? ` (Grade ${gradeFilter})` : ""
                    }`,
                  });
                }}
                className="ml-auto px-2.5 py-1 text-xs font-semibold bg-[#edf4fa] text-[#0F4C81] border border-[#0F4C81]/20 rounded hover:bg-[#dceaf7] cursor-pointer"
              >
                Set Subject Exams Rule
              </button>
            )}
          </div>

          {/* Exams Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                    <th className="px-4 py-2.5">Grade</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Year</th>
                    <th className="px-4 py-2.5">Stream</th>
                    <th className="px-4 py-2.5">Exam Status</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5 text-right">Exam Only (ETB)</th>
                    <th className="px-4 py-2.5 text-right">Subject Bundle (ETB)</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        Loading national exams pricing...
                      </td>
                    </tr>
                  ) : pagedExams.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        No exams match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    pagedExams.map((exam) => {
                      const statusRule = getEffectiveExamStatusRule(exam);
                      const gradeRule = ruleLookup.byGrade.get(exam.gradeLevel) || null;
                      const accessStatus =
                        statusRule?.accessType || (exam.isPremium ? "PAID" : "FREE");
                      const isPreviewExam = accessStatus === "PREVIEW";
                      const defaultPerExam = isPreviewExam
                        ? gradeRule?.previewPerExamPrice ?? gradeRule?.perExamPrice ?? null
                        : gradeRule?.perExamPrice ?? null;
                      const defaultSubjectPrice = isPreviewExam
                        ? gradeRule?.previewSubjectExamsPrice ?? gradeRule?.subjectExamsPrice ?? null
                        : gradeRule?.subjectExamsPrice ?? null;
                      const effectivePerExamPrice =
                        statusRule?.perExamPrice ?? defaultPerExam;
                      const effectiveSubjectPrice =
                        statusRule?.subjectExamsPrice ?? defaultSubjectPrice;
                      const isPerExamDefault =
                        statusRule?.perExamPrice == null && defaultPerExam != null;
                      const isSubjectDefault =
                        statusRule?.subjectExamsPrice == null && defaultSubjectPrice != null;
                      return (
                        <tr key={exam.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            Grade {exam.gradeLevel}
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">{exam.subject?.name}</td>
                          <td className="px-4 py-2.5 tabular-nums text-slate-700">{exam.year}</td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {exam.stream || "COMMON"}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={accessStatus} />
                          </td>
                          <td className="px-4 py-2.5">
                            {ruleSourceBadge(statusRule, "Default (Free)")}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {accessStatus === "FREE"
                              ? "0"
                              : effectivePerExamPrice != null
                              ? `${effectivePerExamPrice}${isPerExamDefault ? " (def)" : ""}`
                              : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {accessStatus === "FREE"
                              ? "0"
                              : effectiveSubjectPrice != null
                              ? `${effectiveSubjectPrice}${isSubjectDefault ? " (def)" : ""}`
                              : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              onClick={() =>
                                openModal({
                                  mode: "EXAMS",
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
            <TablePagination
              total={filteredExams.length}
              page={examsPage}
              pageSize={examsPageSize}
              onPageChange={setExamsPage}
              onPageSizeChange={setExamsPageSize}
              label="exams"
            />
          </div>
        </div>
      )}

      {/* ──────────────────── TAB 2: SHORT NOTES (INDEPENDENT) ──────────────────── */}
      {activeView === "notes" && (
        <div className="space-y-4">
          <div className="bg-orange-50 border border-orange-200 text-orange-900 text-xs p-3 rounded-md">
            <strong>All short notes are FREE by default.</strong> Grade cards set your{" "}
            <strong>default short notes prices</strong> only — they do <strong>not</strong> lock any subject. Mark each subject below as <strong>PAID</strong> to charge for it (leave price blank to inherit the Grade default).
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[6, 8, 12].map((g) => {
              const gRule = ruleLookup.byGrade.get(g);
              return (
                <div
                  key={g}
                  className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-bold text-[#0B3A63]">
                      Grade {g} Default Notes Prices
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      Per Subject:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.shortNotesPrice != null ? `${gRule.shortNotesPrice} ETB` : "—"}
                      </span>
                      {" · "}
                      All Notes Bundle:{" "}
                      <span className="font-semibold text-slate-900">
                        {gRule?.allShortNotesPrice != null
                          ? `${gRule.allShortNotesPrice} ETB`
                          : "Sum"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openModal({
                        mode: "NOTES",
                        scopeLevel: "GRADE",
                        gradeLevel: g,
                        title: `Grade ${g} Default Short Notes Prices`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#d95314] hover:bg-orange-50 rounded border border-orange-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    Edit
                  </button>
                </div>
              );
            })}
          </div>

          {/* Short Notes Filters */}
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Grade:</span>
              <select
                value={notesGradeFilter}
                onChange={(e) => setNotesGradeFilter(e.target.value)}
                className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
              >
                <option value="ALL">All Grades</option>
                <option value="6">Grade 6</option>
                <option value="8">Grade 8</option>
                <option value="12">Grade 12 (9–12)</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Subject:</span>
              <select
                value={notesSubjectFilter}
                onChange={(e) => setNotesSubjectFilter(e.target.value)}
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
              <span className="text-[11px] font-medium text-slate-500">Notes Access:</span>
              <select
                value={notesAccessFilter}
                onChange={(e) => setNotesAccessFilter(e.target.value)}
                className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
              >
                <option value="ALL">All</option>
                <option value="FREE">FREE</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          </div>

          {/* Short Notes Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                    <th className="px-4 py-2.5">Grade</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Stream</th>
                    <th className="px-4 py-2.5">Short Notes Status</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5 text-right">Subject Notes (ETB)</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        Loading short notes pricing...
                      </td>
                    </tr>
                  ) : pagedNotes.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No subjects match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    pagedNotes.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          Grade {row.gradeLevel}
                        </td>
                        <td className="px-4 py-2.5 text-slate-800">{row.subject.name}</td>
                        <td className="px-4 py-2.5 text-slate-500">
                          {row.subject.stream || "COMMON"}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={row.notesStatus} />
                        </td>
                        <td className="px-4 py-2.5">
                          {ruleSourceBadge(row.rule, "Default (Free)")}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {row.notesStatus === "FREE"
                            ? "0"
                            : row.effectivePrice != null
                            ? `${row.effectivePrice}${row.customPrice == null && row.gradeRule?.shortNotesPrice != null ? " (def)" : ""}`
                            : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            onClick={() =>
                              openModal({
                                mode: "NOTES",
                                scopeLevel: "SUBJECT",
                                gradeLevel: row.gradeLevel,
                                subjectId: row.subject.id,
                                title: `Configure Short Notes: ${row.subject.name} (Grade ${row.gradeLevel})`,
                              })
                            }
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#d95314] hover:bg-orange-50 rounded border border-orange-200 cursor-pointer"
                          >
                            Configure
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              total={shortNoteRows.length}
              page={notesPage}
              pageSize={notesPageSize}
              onPageChange={setNotesPage}
              onPageSizeChange={setNotesPageSize}
              label="subjects"
            />
          </div>
        </div>
      )}

      {/* ──────────────────── TAB 3: PURCHASES ──────────────────── */}
      {activeView === "purchases" && (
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
              {filteredPurchases.length} purchase(s)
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
                  ) : pagedPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No purchase requests found.
                      </td>
                    </tr>
                  ) : (
                    pagedPurchases.map((p) => {
                      const coverage =
                        p.includesExams && p.includesShortNotes
                          ? "Exams + Short Notes"
                          : p.includesShortNotes
                          ? "Short Notes Only"
                          : "Exams Only";
                      const itemsLabel = p.allSubjects
                        ? `All Subjects (Grade ${p.gradeLevel || "-"})`
                        : p.scopeLevel === "YEAR" && p.year
                        ? `Year ${p.year} All Subjects (Grade ${p.gradeLevel || "-"})`
                        : p.subjectNames?.length
                        ? `${p.subjectNames.join(", ")}${
                            p.gradeLevel ? ` · Grade ${p.gradeLevel}` : ""
                          }`
                        : p.examTitles?.length
                        ? p.examTitles.join(", ")
                        : "—";

                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {p.student?.studentProfile?.name || "Student"}
                            </div>
                            <div className="text-[11px] text-slate-500">{p.student?.email}</div>
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-700">
                            {SCOPE_LABELS[p.scopeLevel] || p.scopeLevel}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{coverage}</td>
                          <td
                            className="px-4 py-2.5 text-slate-600 max-w-xs truncate"
                            title={itemsLabel}
                          >
                            {itemsLabel}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-col gap-1 items-start">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  p.paymentMethod === "SCREENSHOT"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-sky-100 text-sky-800"
                                }`}
                              >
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
            <TablePagination
              total={filteredPurchases.length}
              page={purchasesPage}
              pageSize={purchasesPageSize}
              onPageChange={setPurchasesPage}
              onPageSizeChange={setPurchasesPageSize}
              label="purchases"
            />
          </div>
        </div>
      )}

      {/* ──────────────────── PRICING MODAL (EXAMS OR SHORT NOTES ONLY) ──────────────────── */}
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
              {form.mode === "EXAMS" ? (
                <>
                  {form.scopeLevel !== "GRADE" ? (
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
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      These are <strong>default prices only</strong>. Saving this will <strong>not</strong> make any exam PAID — mark individual exams or subjects as PAID when ready.
                    </p>
                  )}

                  {(form.scopeLevel === "GRADE" || form.accessType !== "FREE") && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                          Single Exam (ETB)
                        </label>
                        <p className="text-[10px] text-slate-500 mb-1">
                          1 paper only (e.g. 2017 Math)
                        </p>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.perExamPrice}
                          onChange={(e) => setForm({ ...form, perExamPrice: e.target.value })}
                          placeholder={
                            form.scopeLevel !== "GRADE" &&
                            ruleLookup.byGrade.get(Number(form.gradeLevel))?.perExamPrice != null
                              ? `Default: ${ruleLookup.byGrade.get(Number(form.gradeLevel)).perExamPrice}`
                              : "e.g. 45"
                          }
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      {(form.scopeLevel === "SUBJECT" || form.scopeLevel === "GRADE") && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                            Subject Bundle (ETB)
                          </label>
                          <p className="text-[10px] text-slate-500 mb-1">
                            All years of 1 subject
                          </p>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.subjectExamsPrice}
                            onChange={(e) =>
                              setForm({ ...form, subjectExamsPrice: e.target.value })
                            }
                            placeholder={
                              form.scopeLevel !== "GRADE" &&
                              ruleLookup.byGrade.get(Number(form.gradeLevel))?.subjectExamsPrice != null
                                ? `Default: ${ruleLookup.byGrade.get(Number(form.gradeLevel)).subjectExamsPrice}`
                                : "e.g. 300"
                            }
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}
                      {form.scopeLevel === "GRADE" && (
                        <>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              One Year Bundle (ETB)
                            </label>
                            <p className="text-[10px] text-slate-500 mb-1">
                              All subjects for 1 year
                            </p>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.yearExamsPrice}
                              onChange={(e) =>
                                setForm({ ...form, yearExamsPrice: e.target.value })
                              }
                              placeholder="e.g. 500"
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              All Subjects Bundle (ETB)
                            </label>
                            <p className="text-[10px] text-slate-500 mb-1">
                              Every subject &amp; every year
                            </p>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.allSubjectsExamPrice}
                              onChange={(e) =>
                                setForm({ ...form, allSubjectsExamPrice: e.target.value })
                              }
                              placeholder="e.g. 600"
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>

                          <div className="col-span-2 pt-2 border-t border-slate-200">
                            <div className="text-[11px] font-bold text-indigo-700">
                              Default Prices for PREVIEW Exams (Optional)
                            </div>
                            <p className="text-[10px] text-slate-500">
                              First 5 questions are free. Leave blank to use the same price as PAID exams above.
                            </p>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              Preview Single Exam (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.previewPerExamPrice}
                              onChange={(e) =>
                                setForm({ ...form, previewPerExamPrice: e.target.value })
                              }
                              placeholder={
                                form.perExamPrice ? `Same as PAID (${form.perExamPrice})` : "Optional"
                              }
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              Preview Subject Bundle (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.previewSubjectExamsPrice}
                              onChange={(e) =>
                                setForm({ ...form, previewSubjectExamsPrice: e.target.value })
                              }
                              placeholder={
                                form.subjectExamsPrice
                                  ? `Same as PAID (${form.subjectExamsPrice})`
                                  : "Optional"
                              }
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              Preview One Year Bundle (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.previewYearExamsPrice}
                              onChange={(e) =>
                                setForm({ ...form, previewYearExamsPrice: e.target.value })
                              }
                              placeholder={
                                form.yearExamsPrice
                                  ? `Same as PAID (${form.yearExamsPrice})`
                                  : "Optional"
                              }
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                              Preview All Subjects (ETB)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.previewAllSubjectsExamPrice}
                              onChange={(e) =>
                                setForm({ ...form, previewAllSubjectsExamPrice: e.target.value })
                              }
                              placeholder={
                                form.allSubjectsExamPrice
                                  ? `Same as PAID (${form.allSubjectsExamPrice})`
                                  : "Optional"
                              }
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {form.scopeLevel !== "GRADE" ? (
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
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      These are <strong>default prices only</strong>. Saving this will <strong>not</strong> make any subject&apos;s short notes PAID — mark each subject below when ready.
                    </p>
                  )}

                  {(form.scopeLevel === "GRADE" || form.shortNotesAccess !== "FREE") && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                          Single Subject Short Notes (ETB)
                        </label>
                        <p className="text-[10px] text-slate-500 mb-1">
                          All chapters &amp; notes inside 1 subject (e.g. all Grade 6 Math notes)
                        </p>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={form.shortNotesPrice}
                          onChange={(e) => setForm({ ...form, shortNotesPrice: e.target.value })}
                          placeholder={
                            form.scopeLevel !== "GRADE" &&
                            ruleLookup.byGrade.get(Number(form.gradeLevel))?.shortNotesPrice != null
                              ? `Default: ${ruleLookup.byGrade.get(Number(form.gradeLevel)).shortNotesPrice}`
                              : "e.g. 50"
                          }
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      {form.scopeLevel === "GRADE" && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                            All Subjects Short Notes Bundle (ETB)
                          </label>
                          <p className="text-[10px] text-slate-500 mb-1">
                            Pay once to unlock every subject&apos;s short notes in this grade
                          </p>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.allShortNotesPrice}
                            onChange={(e) =>
                              setForm({ ...form, allShortNotesPrice: e.target.value })
                            }
                            placeholder="e.g. 120"
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div>
                  {form.existingRuleId && form.scopeLevel !== "GRADE" && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRemoveOverride}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md disabled:opacity-60 cursor-pointer"
                    >
                      Remove Override
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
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
                    className={`px-3 py-1.5 text-xs font-semibold text-white rounded-md disabled:opacity-60 cursor-pointer ${
                      form.mode === "NOTES"
                        ? "bg-[#f26522] hover:bg-[#d95314]"
                        : "bg-[#0F4C81] hover:bg-[#0B3A63]"
                    }`}
                  >
                    {saving ? "Saving..." : "Save Rule"}
                  </button>
                </div>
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
                  {previewPurchase.student?.studentProfile?.name || "Student"} ·{" "}
                  {previewPurchase.amount} ETB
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
                  <span className="font-semibold">Transaction Ref:</span>{" "}
                  {previewPurchase.paymentReference}
                </div>
              )}
              {previewPurchase.paymentNotes && (
                <div className="text-xs text-slate-700">
                  <span className="font-semibold">Student Note:</span>{" "}
                  {previewPurchase.paymentNotes}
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
                      onClick={() =>
                        handlePurchaseAction(previewPurchase.id, "cancel", rejectReason)
                      }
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
    </div>
  );
}
