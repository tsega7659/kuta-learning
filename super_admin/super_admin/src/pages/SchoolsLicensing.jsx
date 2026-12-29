import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  KeyRound,
  Download,
  Mail,
  Eye,
  Ban,
  X,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Search,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api } from "../api/client";
import StatusBadge from "../components/StatusBadge";
import ConfirmModal from "../components/ConfirmModal";
import TablePagination from "../components/TablePagination";

export default function SchoolsLicensing() {
  const [subTab, setSubTab] = useState("schools");
  const [schools, setSchools] = useState([]);
  const [batches, setBatches] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  // Register School Modal
  const [schoolModalOpen, setSchoolModalOpen] = useState(false);
  const [schoolForm, setSchoolForm] = useState({
    name: "",
    institutionType: "SCHOOL",
    contactPerson: "",
    email: "",
    phone: "",
    cityRegion: "",
  });
  const [savingSchool, setSavingSchool] = useState(false);

  // Edit School Modal
  const [editSchool, setEditSchool] = useState(null); // null | school object
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Generate Keys Modal
  const [genModalOpen, setGenModalOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    schoolId: "",
    gradeLevel: "12",
    subjectId: "",
    allSubjects: false,
    includeShortNotes: false,
    startYear: "2010",
    endYear: "2024",
    quantity: "40",
    negotiatedPrice: "",
    notes: "",
  });
  const [generating, setGenerating] = useState(false);

  // Inspect Batch Keys Modal
  const [inspectBatch, setInspectBatch] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [keyStatusFilter, setKeyStatusFilter] = useState("ALL");

  // Manage Codes Sub-tab
  const [managedKeys, setManagedKeys] = useState([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [codeSearch, setCodeSearch] = useState("");
  const [codeStatusFilter, setCodeStatusFilter] = useState("ALL");
  const [codeSchoolFilter, setCodeSchoolFilter] = useState("ALL");
  const [replacedKeyBanner, setReplacedKeyBanner] = useState(null);
  const [copiedCode, setCopiedCode] = useState("");
  // Pagination
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [schoolsPage, setSchoolsPage] = useState(1);
  const [schoolsPageSize, setSchoolsPageSize] = useState(10);
  const [batchesPage, setBatchesPage] = useState(1);
  const [batchesPageSize, setBatchesPageSize] = useState(10);

  // Confirm modals
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirmActionLoading, setConfirmActionLoading] = useState(false);
  // { type: 'deactivate' | 'replace' | 'revokeInspect', keyId, keyCode }

  const loadAll = async () => {
    setLoading(true);
    try {
      const [schoolsRes, batchesRes, pricingRes] = await Promise.all([
        api.get("/super-admin/schools"),
        api.get("/super-admin/licenses"),
        api.get("/super-admin/pricing"),
      ]);
      setSchools(schoolsRes.data.schools || []);
      setBatches(batchesRes.data.batches || []);
      setSubjects(pricingRes.data.subjects || []);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to load licensing data",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const loadManagedKeys = async (
    searchVal = codeSearch,
    statusVal = codeStatusFilter,
    schoolVal = codeSchoolFilter,
    page = pagination.page
  ) => {
    setKeysLoading(true);
    try {
      const { data } = await api.get("/super-admin/licenses/keys", {
        params: {
          search: searchVal || undefined,
          status: statusVal,
          schoolId: schoolVal !== "ALL" ? schoolVal : undefined,
          page,
          limit: pagination.limit,
        },
      });
      setManagedKeys(data.keys || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to load activation codes",
      });
    } finally {
      setKeysLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === "codes") {
      setPagination((p) => ({ ...p, page: 1 }));
      loadManagedKeys(codeSearch, codeStatusFilter, codeSchoolFilter, 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, codeStatusFilter, codeSchoolFilter]);

  // ── Confirm-guarded actions ────────────────────────────────────────────────

  const handleReplaceKey = async (keyId) => {
    setFeedback(null);
    setReplacedKeyBanner(null);
    try {
      const { data } = await api.post(`/super-admin/licenses/keys/${keyId}/replace`);
      setReplacedKeyBanner({
        oldCode: data.revokedKey.code,
        newCode: data.replacementKey.code,
        schoolName: data.replacementKey.batch?.school?.name,
      });
      setFeedback({ type: "success", text: data.message });
      await Promise.all([loadManagedKeys(), loadAll()]);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to replace activation key",
      });
    }
  };

  const handleRevokeKey = async (keyId, keyCode) => {
    try {
      const { data } = await api.patch(`/super-admin/licenses/keys/${keyId}/revoke`);
      if (inspectBatch) {
        await handleInspectBatch(inspectBatch.id);
      }
      if (subTab === "codes") {
        await loadManagedKeys();
      }
      await loadAll();
      setFeedback({
        type: "success",
        text: data.message || `Activation code "${keyCode}" deactivated`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to revoke key",
      });
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction || confirmActionLoading) return;
    const { type, keyId, keyCode } = confirmAction;
    setConfirmActionLoading(true);
    try {
      if (type === "deactivate" || type === "revokeInspect") {
        await handleRevokeKey(keyId, keyCode);
      } else if (type === "replace") {
        await handleReplaceKey(keyId);
      }
    } finally {
      setConfirmAction(null);
      setConfirmActionLoading(false);
    }
  };

  const handleCopyCode = (code) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(""), 1500);
  };

  const gradeSubjects = useMemo(() => {
    const g = Number(genForm.gradeLevel);
    const filtered = subjects.filter((s) => !s.gradeLevels?.length || s.gradeLevels.includes(g));
    return filtered.length ? filtered : subjects;
  }, [subjects, genForm.gradeLevel]);

  const openGenerateModal = (schoolId = "") => {
    const defaultSchoolId = schoolId || schools[0]?.id || "";
    const defaultSubjectId = gradeSubjects[0]?.id || "";
    setGenForm({
      schoolId: defaultSchoolId,
      gradeLevel: "12",
      subjectId: defaultSubjectId,
      allSubjects: false,
      includeShortNotes: false,
      startYear: "2010",
      endYear: "2024",
      quantity: "40",
      negotiatedPrice: "",
      notes: "",
    });
    setGenModalOpen(true);
  };

  const openEditSchool = (school) => {
    setEditSchool(school);
    setEditForm({
      name: school.name,
      institutionType: school.institutionType || "SCHOOL",
      contactPerson: school.contactPerson || "",
      email: school.email || "",
      phone: school.phone || "",
      cityRegion: school.cityRegion || "",
      status: school.status || "ACTIVE",
    });
  };

  const handleRegisterSchool = async (e) => {
    e.preventDefault();
    setSavingSchool(true);
    setFeedback(null);
    try {
      await api.post("/super-admin/schools", schoolForm);
      setSchoolModalOpen(false);
      setSchoolForm({ name: "", institutionType: "SCHOOL", contactPerson: "", email: "", phone: "", cityRegion: "" });
      setFeedback({ type: "success", text: "Partner school registered successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to register school" });
    } finally {
      setSavingSchool(false);
    }
  };

  const handleEditSchool = async (e) => {
    e.preventDefault();
    if (!editSchool) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      await api.patch(`/super-admin/schools/${editSchool.id}`, editForm);
      setEditSchool(null);
      setFeedback({ type: "success", text: `${editForm.name} updated successfully.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to update school" });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleGenerateKeys = async (e) => {
    e.preventDefault();
    setGenerating(true);
    setFeedback(null);
    try {
      const { data } = await api.post("/super-admin/licenses/generate", {
        ...genForm,
        gradeLevel: Number(genForm.gradeLevel),
        startYear: Number(genForm.startYear),
        endYear: Number(genForm.endYear),
        quantity: Number(genForm.quantity),
      });
      setGenModalOpen(false);
      setSubTab("batches");
      setFeedback({ type: "success", text: data.message });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to generate activation keys" });
    } finally {
      setGenerating(false);
    }
  };

  const handleInspectBatch = async (batchId) => {
    setInspectLoading(true);
    setKeyStatusFilter("ALL");
    try {
      const { data } = await api.get(`/super-admin/licenses/${batchId}`);
      setInspectBatch(data.batch);
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to load batch keys" });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleDownloadCsv = async (batch) => {
    try {
      const response = await api.get(`/super-admin/licenses/${batch.id}/export-csv`, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `kuta-keys-${batch.school.name.replace(/\s+/g, "_")}-G${batch.gradeLevel}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to download CSV" });
    }
  };

  const handleEmailCsv = async (batch) => {
    setFeedback(null);
    try {
      const { data } = await api.post(`/super-admin/licenses/${batch.id}/email-csv`);
      setFeedback({ type: "success", text: data.message });
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to email CSV to school" });
    }
  };

  const inspectedKeys = useMemo(() => {
    if (!inspectBatch?.keys) return [];
    if (keyStatusFilter === "ALL") return inspectBatch.keys;
    return inspectBatch.keys.filter((k) => k.status === keyStatusFilter);
  }, [inspectBatch, keyStatusFilter]);

  const goToPage = (page) => {
    if (page < 1 || page > pagination.totalPages) return;
    setPagination((p) => ({ ...p, page }));
    loadManagedKeys(codeSearch, codeStatusFilter, codeSchoolFilter, page);
  };

  // ── Confirm modal content ──────────────────────────────────────────────────
  const confirmConfig = useMemo(() => {
    if (!confirmAction) return {};
    if (confirmAction.type === "deactivate" || confirmAction.type === "revokeInspect") {
      return {
        title: "Deactivate Activation Code",
        message: `This will immediately deactivate code "${confirmAction.keyCode}". If the student already redeemed it, their exam access will also be removed.`,
        confirmLabel: "Yes, Deactivate",
        variant: "danger",
      };
    }
    if (confirmAction.type === "replace") {
      return {
        title: "Deactivate & Replace Code",
        message: `This will deactivate "${confirmAction.keyCode}" and generate a brand-new replacement key for the same school batch. Share the new code with the student.`,
        confirmLabel: "Deactivate & Generate New",
        variant: "warning",
      };
    }
    return {};
  }, [confirmAction]);

  return (
    <div className="space-y-5">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">School Partnerships & Activation Keys</h2>
          <p className="text-xs text-slate-500">
            Manage B2B partner schools, generate scoped activation key batches, and export or email CSVs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSchoolModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Register School
          </button>
          <button
            onClick={() => openGenerateModal()}
            disabled={schools.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#f26522] hover:bg-[#d95314] disabled:opacity-50 text-white rounded-md cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Generate Keys
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs ${
            feedback.type === "success"
              ? "bg-[#edf4fa] border-[#0F4C81]/25 text-[#0B3A63]"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="border-b border-slate-200 flex gap-6">
        {[
          { id: "schools", label: `Partner Schools (${schools.length})` },
          { id: "batches", label: `Key Batches (${batches.length})` },
          { id: "codes", label: "Manage Codes" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`pb-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              subTab === t.id
                ? "border-[#0F4C81] text-[#0F4C81]"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Partner Schools Table ── */}
      {subTab === "schools" && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                  <th className="px-4 py-2.5">Institution</th>
                  <th className="px-4 py-2.5">Contact</th>
                  <th className="px-4 py-2.5">City / Region</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Seats</th>
                  <th className="px-4 py-2.5 text-right">Redeemed</th>
                  <th className="px-4 py-2.5 text-right">Rate</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading partner schools...</td>
                  </tr>
                ) : schools.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No partner schools registered yet. Click &ldquo;Register School&rdquo; to add one.
                    </td>
                  </tr>
                ) : (
                  schools
                    .slice((schoolsPage - 1) * schoolsPageSize, schoolsPage * schoolsPageSize)
                    .map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900">{s.name}</div>
                        <div className="text-[11px] text-slate-400">{s.institutionType}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-slate-800">{s.contactPerson}</div>
                        <div className="text-[11px] text-slate-500">{s.email}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{s.cityRegion || "—"}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={s.status} /></td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{s.totalSeatsPurchased}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#0F4C81] font-semibold">{s.redeemedKeys}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{s.redemptionRate}%</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEditSchool(s)}
                            title="Edit school"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            onClick={() => openGenerateModal(s.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-[#edf4fa] rounded border border-[#0F4C81]/25 cursor-pointer"
                          >
                            Generate Keys
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            total={schools.length}
            page={schoolsPage}
            pageSize={schoolsPageSize}
            onPageChange={setSchoolsPage}
            onPageSizeChange={setSchoolsPageSize}
            label="schools"
          />
        </div>
      )}

      {/* ── Key Batches Table ── */}
      {subTab === "batches" && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                  <th className="px-4 py-2.5">School</th>
                  <th className="px-4 py-2.5">Grade &amp; Subject</th>
                  <th className="px-4 py-2.5">Years</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Redeemed</th>
                  <th className="px-4 py-2.5 text-right">Unused</th>
                  <th className="px-4 py-2.5 text-right">Revoked</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">No activation key batches generated yet.</td>
                  </tr>
                ) : (
                  batches
                    .slice((batchesPage - 1) * batchesPageSize, batchesPage * batchesPageSize)
                    .map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{b.school.name}</td>
                      <td className="px-4 py-2.5 text-slate-700">
                        <div>Grade {b.gradeLevel} · {b.subject?.name || "All subjects"}</div>
                        <div className="mt-1 flex gap-1">
                          {b.includeShortNotes && (
                            <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[9px] font-semibold text-violet-700">
                              Short notes included
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
                            One year from redemption
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-slate-600">{b.startYear}–{b.endYear}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{b.quantity}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#0F4C81] font-semibold">{b.stats.redeemed}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#d95314] font-semibold">{b.stats.unused}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">{b.stats.revoked}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button onClick={() => handleInspectBatch(b.id)} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer">
                            <Eye className="w-3 h-3" /> Inspect
                          </button>
                          <button onClick={() => handleDownloadCsv(b)} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer">
                            <Download className="w-3 h-3" /> CSV
                          </button>
                          <button onClick={() => handleEmailCsv(b)} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0F4C81] bg-[#edf4fa] border border-[#0F4C81]/25 rounded hover:bg-[#dceaf7] cursor-pointer">
                            <Mail className="w-3 h-3" /> Email
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            total={batches.length}
            page={batchesPage}
            pageSize={batchesPageSize}
            onPageChange={setBatchesPage}
            onPageSizeChange={setBatchesPageSize}
            label="batches"
          />
        </div>
      )}

      {/* ── Manage Codes Sub-tab ── */}
      {subTab === "codes" && (
        <div className="space-y-4">
          {/* Replaced Key Banner */}
          {replacedKeyBanner && (
            <div className="bg-[#edf4fa] border border-[#0F4C81]/25 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#0B3A63]">Key replaced:</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-rose-700 bg-rose-50 px-2 py-1 rounded border border-rose-200">
                  <span className="font-sans font-semibold">Deactivated:</span>
                  <span className="line-through">{replacedKeyBanner.oldCode}</span>
                </span>
                <span className="text-gray-400" aria-hidden="true">→</span>
                <span className="inline-flex items-center gap-1.5 font-mono font-extrabold text-emerald-800 bg-emerald-50 px-2 py-1 rounded border border-emerald-200">
                  <span className="font-sans font-semibold">Replacement:</span>
                  {replacedKeyBanner.newCode}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyCode(replacedKeyBanner.newCode)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C81] text-white rounded hover:bg-[#0B3A63] cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  {copiedCode === replacedKeyBanner.newCode ? "Copied!" : "Copy New Code"}
                </button>
                <button onClick={() => setReplacedKeyBanner(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="bg-white border border-gray-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
            <form
              onSubmit={(e) => { e.preventDefault(); setPagination((p) => ({ ...p, page: 1 })); loadManagedKeys(codeSearch, codeStatusFilter, codeSchoolFilter, 1); }}
              className="flex items-center gap-1.5 flex-1 min-w-[220px]"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={codeSearch}
                  onChange={(e) => setCodeSearch(e.target.value)}
                  placeholder="Search code (e.g. KUTA-G12-...) or student name/email"
                  className="w-full rounded border border-gray-300 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-[#0F4C81]"
                />
              </div>
              <button type="submit" className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C81] text-white rounded hover:bg-[#0B3A63] cursor-pointer">
                Search
              </button>
            </form>

            <select
              value={codeSchoolFilter}
              onChange={(e) => setCodeSchoolFilter(e.target.value)}
              className="text-xs border border-gray-200 rounded px-2.5 py-1.5 bg-white"
            >
              <option value="ALL">All Schools</option>
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>

            <select
              value={codeStatusFilter}
              onChange={(e) => setCodeStatusFilter(e.target.value)}
              className="text-xs border border-gray-200 rounded px-2.5 py-1.5 bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="UNUSED">UNUSED</option>
              <option value="REDEEMED">REDEEMED</option>
              <option value="REVOKED">REVOKED</option>
            </select>
          </div>

          {/* Keys Table */}
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-gray-600 uppercase">
                    <th className="px-4 py-2.5">Activation Code</th>
                    <th className="px-4 py-2.5">School</th>
                    <th className="px-4 py-2.5">Scope</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Redeemed By</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {keysLoading ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">Loading activation codes...</td></tr>
                  ) : managedKeys.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No activation codes match your search.</td></tr>
                  ) : (
                    managedKeys.map((k) => (
                      <tr
                        key={k.id}
                        className={`hover:bg-gray-50 ${
                          replacedKeyBanner?.oldCode === k.code
                            ? "bg-rose-50"
                            : k.isRegenerated
                              ? "bg-emerald-50"
                              : ""
                        }`}
                      >
                        <td className="px-4 py-2.5 font-mono text-[11px] font-semibold">
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className={
                                replacedKeyBanner?.oldCode === k.code
                                  ? "text-rose-700 line-through"
                                  : k.isRegenerated
                                    ? "text-emerald-800"
                                    : "text-gray-900"
                              }
                            >
                              {k.code}
                            </span>
                            {replacedKeyBanner?.oldCode === k.code && (
                              <span className="font-sans text-[9px] font-bold uppercase text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded">
                                Deactivated
                              </span>
                            )}
                            {k.isRegenerated && (
                              <span className="font-sans text-[9px] font-bold uppercase text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                                Regenerated
                              </span>
                            )}
                            <button type="button" onClick={() => handleCopyCode(k.code)} title="Copy code" className="text-gray-400 hover:text-[#0F4C81] cursor-pointer">
                              <Copy className="w-3 h-3" />
                            </button>
                            {copiedCode === k.code && <span className="text-[10px] text-[#0F4C81] font-sans font-semibold">Copied</span>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-gray-800">{k.batch?.school?.name}</td>
                        <td className="px-4 py-2.5 text-gray-600">
                          G{k.batch?.gradeLevel} · {k.batch?.subject?.name} ({k.batch?.startYear}–{k.batch?.endYear})
                        </td>
                        <td className="px-4 py-2.5"><StatusBadge status={k.status} /></td>
                        <td className="px-4 py-2.5 text-gray-700">
                          {k.redeemedByUser
                            ? `${k.redeemedByUser.studentProfile?.name || "Student"} (${k.redeemedByUser.email})`
                            : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {k.status !== "REVOKED" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: "deactivate", keyId: k.id, keyCode: k.code })}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 border border-rose-200 rounded cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Deactivate
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: "replace", keyId: k.id, keyCode: k.code })}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#f26522] hover:bg-[#d95314] rounded cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Deactivate &amp; Replace
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-gray-400">Deactivated</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-gray-200 flex items-center justify-between bg-gray-50">
                <span className="text-[11px] text-gray-500">
                  Showing {((pagination.page - 1) * pagination.limit) + 1}–{Math.min(pagination.page * pagination.limit, pagination.total)} of {pagination.total} codes
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => goToPage(pagination.page - 1)}
                    disabled={pagination.page <= 1}
                    className="p-1 rounded border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {Array.from({ length: Math.min(pagination.totalPages, 7) }, (_, i) => {
                    // show pages around current page
                    const p = pagination.totalPages <= 7
                      ? i + 1
                      : pagination.page <= 4
                        ? i + 1
                        : pagination.page >= pagination.totalPages - 3
                          ? pagination.totalPages - 6 + i
                          : pagination.page - 3 + i;
                    return (
                      <button
                        key={p}
                        onClick={() => goToPage(p)}
                        className={`w-7 h-7 text-[11px] font-medium rounded border cursor-pointer ${
                          p === pagination.page
                            ? "bg-[#0F4C81] text-white border-[#0F4C81]"
                            : "bg-white text-gray-600 border-gray-200 hover:bg-gray-100"
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => goToPage(pagination.page + 1)}
                    disabled={pagination.page >= pagination.totalPages}
                    className="p-1 rounded border border-gray-200 text-gray-500 hover:bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Register School Modal ── */}
      {schoolModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-md">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Register Partner School</h3>
              <button onClick={() => setSchoolModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRegisterSchool} className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Institution Name *</label>
                <input required value={schoolForm.name} onChange={(e) => setSchoolForm({ ...schoolForm, name: e.target.value })} placeholder="e.g. Menelik II Preparatory School" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Type</label>
                  <select value={schoolForm.institutionType} onChange={(e) => setSchoolForm({ ...schoolForm, institutionType: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                    <option value="SCHOOL">School</option>
                    <option value="TUTORIAL_CENTER">Tutorial Center</option>
                    <option value="NGO">NGO</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">City / Region</label>
                  <input value={schoolForm.cityRegion} onChange={(e) => setSchoolForm({ ...schoolForm, cityRegion: e.target.value })} placeholder="Addis Ababa" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Contact Person *</label>
                <input required value={schoolForm.contactPerson} onChange={(e) => setSchoolForm({ ...schoolForm, contactPerson: e.target.value })} placeholder="Principal / Coordinator Name" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Email *</label>
                  <input type="email" required value={schoolForm.email} onChange={(e) => setSchoolForm({ ...schoolForm, email: e.target.value })} placeholder="admin@school.edu.et" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Phone</label>
                  <input value={schoolForm.phone} onChange={(e) => setSchoolForm({ ...schoolForm, phone: e.target.value })} placeholder="+251 9..." className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setSchoolModalOpen(false)} className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingSchool} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded disabled:opacity-60 cursor-pointer">
                  {savingSchool ? "Registering..." : "Register School"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit School Modal ── */}
      {editSchool && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-md">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Edit Partner School</h3>
              <button onClick={() => setEditSchool(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleEditSchool} className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Institution Name *</label>
                <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Type</label>
                  <select value={editForm.institutionType} onChange={(e) => setEditForm({ ...editForm, institutionType: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                    <option value="SCHOOL">School</option>
                    <option value="TUTORIAL_CENTER">Tutorial Center</option>
                    <option value="NGO">NGO</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Status</label>
                  <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">City / Region</label>
                  <input value={editForm.cityRegion} onChange={(e) => setEditForm({ ...editForm, cityRegion: e.target.value })} placeholder="Addis Ababa" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Contact Person</label>
                  <input value={editForm.contactPerson} onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Email</label>
                  <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Phone</label>
                  <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setEditSchool(null)} className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingEdit} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded disabled:opacity-60 cursor-pointer">
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Generate Keys Modal ── */}
      {genModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-md">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Generate Activation Keys</h3>
              <button onClick={() => setGenModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleGenerateKeys} className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Partner School *</label>
                <select required value={genForm.schoolId} onChange={(e) => setGenForm({ ...genForm, schoolId: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                  {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Grade *</label>
                  <select value={genForm.gradeLevel} onChange={(e) => setGenForm({ ...genForm, gradeLevel: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                    <option value="6">Grade 6</option>
                    <option value="8">Grade 8</option>
                    <option value="12">Grade 12</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Subject *</label>
                  <select required={!genForm.allSubjects} disabled={genForm.allSubjects} value={genForm.subjectId} onChange={(e) => setGenForm({ ...genForm, subjectId: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400">
                    {gradeSubjects.map((sub) => <option key={sub.id} value={sub.id}>{sub.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
                <label className="flex items-start gap-2 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={genForm.allSubjects}
                    onChange={(e) => setGenForm({ ...genForm, allSubjects: e.target.checked })}
                    className="mt-0.5 accent-[#0F4C81]"
                  />
                  <span>Unlock all subjects for this grade (including both Grade 12 streams).</span>
                </label>
                <label className="flex items-start gap-2 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={genForm.includeShortNotes}
                    onChange={(e) => setGenForm({ ...genForm, includeShortNotes: e.target.checked })}
                    className="mt-0.5 accent-[#0F4C81]"
                  />
                  <span>Include short notes with this school license.</span>
                </label>
                <p className="pl-5 text-[10px] text-slate-500">
                  Access expires one year after the student redeems the code.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Start Year *</label>
                  <input type="number" required min="2000" max="2035" value={genForm.startYear} onChange={(e) => setGenForm({ ...genForm, startYear: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">End Year *</label>
                  <input type="number" required min="2000" max="2035" value={genForm.endYear} onChange={(e) => setGenForm({ ...genForm, endYear: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Seats *</label>
                  <input type="number" required min="1" max="5000" value={genForm.quantity} onChange={(e) => setGenForm({ ...genForm, quantity: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">Negotiated Price (ETB, one-time, optional)</label>
                <input type="number" min="0" value={genForm.negotiatedPrice} onChange={(e) => setGenForm({ ...genForm, negotiatedPrice: e.target.value })} placeholder="e.g. 2500" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setGenModalOpen(false)} className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer">Cancel</button>
                <button type="submit" disabled={generating} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#f26522] hover:bg-[#d95314] rounded disabled:opacity-60 cursor-pointer">
                  {generating ? "Generating..." : "Generate Batch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Inspect Keys Modal ── */}
      {inspectBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-3xl max-h-[85vh] flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {inspectBatch.school.name} — Grade {inspectBatch.gradeLevel} {inspectBatch.subject?.name || "All subjects"} ({inspectBatch.startYear}–{inspectBatch.endYear})
                </h3>
                <p className="text-[11px] text-slate-500">
                  {inspectBatch.keys.length} activation keys ·{" "}
                  {inspectBatch.includeShortNotes ? "Short notes included" : "Exams only"} ·
                  {" "}one year from redemption
                </p>
              </div>
              <button onClick={() => setInspectBatch(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1.5">
                {["ALL", "UNUSED", "REDEEMED", "REVOKED"].map((st) => (
                  <button key={st} onClick={() => setKeyStatusFilter(st)} className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${keyStatusFilter === st ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"}`}>{st}</button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => handleDownloadCsv(inspectBatch)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer">
                  <Download className="w-3 h-3" /> Download CSV
                </button>
                <button onClick={() => handleEmailCsv(inspectBatch)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C81] text-white rounded hover:bg-[#0B3A63] cursor-pointer">
                  <Mail className="w-3 h-3" /> Email to School
                </button>
              </div>
            </div>
            <div className="overflow-y-auto flex-1">
              {inspectLoading ? (
                <div className="p-6 text-center text-xs text-slate-400">Loading keys...</div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                    <tr className="text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="px-4 py-2">Activation Code</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Redeemed By</th>
                      <th className="px-4 py-2">Redeemed At</th>
                      <th className="px-4 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {inspectedKeys.map((k) => (
                      <tr key={k.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-[11px] font-medium text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            {k.code}
                            {k.isRegenerated && (
                              <span className="font-sans text-[9px] font-bold uppercase text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                                Regenerated
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-2"><StatusBadge status={k.status} /></td>
                        <td className="px-4 py-2 text-slate-700">
                          {k.redeemedByUser
                            ? `${k.redeemedByUser.studentProfile?.name || "Student"} (${k.redeemedByUser.email})`
                            : "—"}
                        </td>
                        <td className="px-4 py-2 text-slate-500 tabular-nums">
                          {k.redeemedAt ? new Date(k.redeemedAt).toLocaleString() : "—"}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {k.status === "UNUSED" ? (
                            <button
                              onClick={() => setConfirmAction({ type: "revokeInspect", keyId: k.id, keyCode: k.code })}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50 border border-rose-200 rounded cursor-pointer"
                            >
                              <Ban className="w-3 h-3" /> Revoke
                            </button>
                          ) : <span className="text-slate-300">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Confirm Modal ── */}
      {confirmAction && (
        <ConfirmModal
          title={confirmConfig.title}
          message={confirmConfig.message}
          confirmLabel={confirmConfig.confirmLabel}
          variant={confirmConfig.variant}
          loading={confirmActionLoading}
          onConfirm={handleConfirmAction}
          onCancel={() => {
            if (!confirmActionLoading) setConfirmAction(null);
          }}
        />
      )}
    </div>
  );
}
