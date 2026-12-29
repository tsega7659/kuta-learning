import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  Tags,
  Trash2,
  AlertCircle,
  X,
} from "lucide-react";
import { api, API_BASE_URL } from "../api/client";
import StatusBadge from "../components/StatusBadge";
import ConfirmModal from "../components/ConfirmModal";
import TablePagination from "../components/TablePagination";

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];
const API_ORIGIN = /^https?:\/\//i.test(API_BASE_URL)
  ? API_BASE_URL.replace(/\/api\/?$/, "")
  : "";

const resolveAssetUrl = (url) => {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  return /^\/uploads\/[^\s]+$/.test(trimmed) ? `${API_ORIGIN}${trimmed}` : trimmed;
};

export default function TopicAlignment() {
  // Queue state
  const [exams, setExams] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [queueTopics, setQueueTopics] = useState([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [gradeFilter, setGradeFilter] = useState("ALL");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [topicFilter, setTopicFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [error, setError] = useState("");
  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(10);

  // Workspace state
  const [activeExam, setActiveExam] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [topics, setTopics] = useState([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [onlyUntagged, setOnlyUntagged] = useState(false);
  const [workspaceTopicFilter, setWorkspaceTopicFilter] = useState("ALL");

  // Inline new topic & dropdown
  const [newTopicName, setNewTopicName] = useState("");
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [topicsDropdownOpen, setTopicsDropdownOpen] = useState(false);

  // Topic rename inline state
  const [renamingTopicId, setRenamingTopicId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  // Delete topic confirm
  const [deleteConfirm, setDeleteConfirm] = useState(null); // null | { topicId, topicName }

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkTopicId, setBulkTopicId] = useState("");
  const [bulkSaving, setBulkSaving] = useState(false);

  // Per-question save indicator
  const [savedQuestionId, setSavedQuestionId] = useState(null);

  const loadQueue = async () => {
    setLoadingQueue(true);
    setError("");
    try {
      const [examsRes, pricingRes, topicsRes] = await Promise.all([
        api.get("/super-admin/alignment/exams"),
        api.get("/super-admin/pricing"),
        api.get("/super-admin/topics"),
      ]);
      setExams(examsRes.data.exams || []);
      setSubjects(pricingRes.data.subjects || []);
      setQueueTopics(topicsRes.data.topics || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load exam alignment queue");
    } finally {
      setLoadingQueue(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, []);

  const availableYears = useMemo(
    () => Array.from(new Set(exams.map((e) => e.year))).sort((a, b) => b - a),
    [exams]
  );

  const availableQueueTopics = useMemo(() => {
    return queueTopics.filter((t) => {
      if (gradeFilter !== "ALL" && t.gradeLevel !== Number(gradeFilter)) return false;
      if (subjectFilter !== "ALL" && t.subjectId !== subjectFilter) return false;
      return true;
    });
  }, [queueTopics, gradeFilter, subjectFilter]);

  const filteredExams = useMemo(() => {
    return exams.filter((e) => {
      if (gradeFilter !== "ALL" && e.gradeLevel !== Number(gradeFilter)) return false;
      if (subjectFilter !== "ALL" && e.subject?.id !== subjectFilter) return false;
      if (yearFilter !== "ALL" && e.year !== Number(yearFilter)) return false;
      if (topicFilter !== "ALL" && !(e.topicIds || []).includes(topicFilter)) return false;
      if (statusFilter !== "ALL" && e.alignmentStatus !== statusFilter) return false;
      return true;
    });
  }, [exams, gradeFilter, subjectFilter, yearFilter, topicFilter, statusFilter]);

  const openWorkspace = async (exam) => {
    setLoadingWorkspace(true);
    setError("");
    setSelectedIds(new Set());
    setBulkTopicId("");
    setOnlyUntagged(false);
    setWorkspaceTopicFilter("ALL");
    setRenamingTopicId(null);
    try {
      const [qRes, tRes] = await Promise.all([
        api.get(`/super-admin/exams/${exam.id}/questions`),
        api.get("/super-admin/topics", {
          params: { gradeLevel: exam.gradeLevel, subjectId: exam.subject.id },
        }),
      ]);
      setActiveExam(qRes.data.exam);
      setQuestions(qRes.data.questions || []);
      setTopics(tRes.data.topics || []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to open alignment workspace");
    } finally {
      setLoadingWorkspace(false);
    }
  };

  const refreshTopics = async (gradeLevel, subjectId) => {
    const { data } = await api.get("/super-admin/topics", { params: { gradeLevel, subjectId } });
    setTopics(data.topics || []);
  };

  const handleCreateTopic = async (e) => {
    e.preventDefault();
    if (!newTopicName.trim() || !activeExam) return;
    setCreatingTopic(true);
    setError("");
    try {
      const { data } = await api.post("/super-admin/topics", {
        name: newTopicName.trim(),
        gradeLevel: activeExam.gradeLevel,
        subjectId: activeExam.subject.id,
      });
      setNewTopicName("");
      await refreshTopics(activeExam.gradeLevel, activeExam.subject.id);
      if (!bulkTopicId && data.topic?.id) {
        setBulkTopicId(data.topic.id);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to create topic");
    } finally {
      setCreatingTopic(false);
    }
  };

  const handleDeleteTopic = async (topicId) => {
    if (!activeExam) return;
    setDeleteConfirm(null);
    try {
      await api.delete(`/super-admin/topics/${topicId}`);
      setQuestions((prev) =>
        prev.map((q) => (q.topicId === topicId ? { ...q, topicId: null, topic: null } : q))
      );
      await refreshTopics(activeExam.gradeLevel, activeExam.subject.id);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to delete topic");
    }
  };

  const startRename = (topic) => {
    setRenamingTopicId(topic.id);
    setRenameValue(topic.name);
  };

  const handleRenameTopic = async (topicId) => {
    if (!renameValue.trim() || !activeExam) return;
    setSavingRename(true);
    try {
      await api.patch(`/super-admin/topics/${topicId}`, { name: renameValue.trim() });
      setRenamingTopicId(null);
      await refreshTopics(activeExam.gradeLevel, activeExam.subject.id);
      // Also update question labels inline
      setQuestions((prev) =>
        prev.map((q) =>
          q.topicId === topicId ? { ...q, topic: { ...q.topic, name: renameValue.trim() } } : q
        )
      );
    } catch (err) {
      setError(err.response?.data?.message || "Failed to rename topic");
    } finally {
      setSavingRename(false);
    }
  };

  const handleAssignSingle = async (questionId, topicId) => {
    const normalizedTopicId = topicId || null;
    try {
      const { data } = await api.patch(`/super-admin/questions/${questionId}/topic`, {
        topicId: normalizedTopicId,
      });
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === questionId
            ? { ...q, topicId: data.question.topicId, topic: data.question.topic }
            : q
        )
      );
      setSavedQuestionId(questionId);
      setTimeout(() => {
        setSavedQuestionId((cur) => (cur === questionId ? null : cur));
      }, 1500);
      if (activeExam) {
        refreshTopics(activeExam.gradeLevel, activeExam.subject.id);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update question topic");
    }
  };

  const handleBulkAssign = async () => {
    if (selectedIds.size === 0 || !bulkTopicId) return;
    setBulkSaving(true);
    setError("");
    try {
      const ids = Array.from(selectedIds);
      const targetTopicId = bulkTopicId === "__CLEAR__" ? null : bulkTopicId;
      await api.patch("/super-admin/questions/bulk-topic", {
        questionIds: ids,
        topicId: targetTopicId,
      });
      const matchedTopic = topics.find((t) => t.id === targetTopicId) || null;
      setQuestions((prev) =>
        prev.map((q) =>
          selectedIds.has(q.id)
            ? {
                ...q,
                topicId: targetTopicId,
                topic: matchedTopic ? { id: matchedTopic.id, name: matchedTopic.name } : null,
              }
            : q
        )
      );
      setSelectedIds(new Set());
      if (activeExam) {
        refreshTopics(activeExam.gradeLevel, activeExam.subject.id);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to bulk tag questions");
    } finally {
      setBulkSaving(false);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (onlyUntagged) return !q.topicId;
      if (workspaceTopicFilter === "UNTAGGED") return !q.topicId;
      if (workspaceTopicFilter !== "ALL") return q.topicId === workspaceTopicFilter;
      return true;
    });
  }, [questions, onlyUntagged, workspaceTopicFilter]);

  const taggedCount = useMemo(
    () => questions.filter((q) => q.topicId !== null).length,
    [questions]
  );

  // ── WORKSPACE VIEW ──────────────────────────────────────────────────────────
  if (activeExam) {
    const pct = questions.length ? Math.round((taggedCount / questions.length) * 100) : 0;

    return (
      <div className="space-y-4">
        {/* Sticky Header Bar */}
        <div className="bg-white border border-gray-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => { setActiveExam(null); loadQueue(); }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-md cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Queue
            </button>
            <div>
              <h2 className="text-sm font-extrabold text-[#0B3A63]">
                Grade {activeExam.gradeLevel} · {activeExam.subject.name} ({activeExam.year})
              </h2>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[11px] font-semibold text-gray-500">
                  Tagged: {taggedCount} / {questions.length} ({pct}%)
                </span>
                <div className="w-28 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                  <div className="h-full bg-[#0F4C81] transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={onlyUntagged ? "UNTAGGED" : workspaceTopicFilter}
              onChange={(e) => {
                const val = e.target.value;
                setOnlyUntagged(val === "UNTAGGED");
                setWorkspaceTopicFilter(val === "UNTAGGED" ? "ALL" : val);
              }}
              className="text-xs border border-gray-200 rounded-md px-2.5 py-1.5 bg-white font-semibold text-gray-700"
            >
              <option value="ALL">Filter: All Topics ({questions.length})</option>
              <option value="UNTAGGED">Untagged Only ({questions.length - taggedCount})</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  Topic: {t.name} ({t.questionCount})
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                setOnlyUntagged(false);
                setWorkspaceTopicFilter("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                !onlyUntagged && workspaceTopicFilter === "ALL"
                  ? "bg-[#0F4C81] text-white border-[#0F4C81]"
                  : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
              }`}
            >
              All Questions ({questions.length})
            </button>
            <button
              onClick={() => {
                setOnlyUntagged(true);
                setWorkspaceTopicFilter("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                onlyUntagged
                  ? "bg-[#f26522] text-white border-[#f26522]"
                  : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
              }`}
            >
              Untagged Only ({questions.length - taggedCount})
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-md">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Compact Sticky Topic & Bulk-Tag Toolbar */}
        <div className="bg-white border border-gray-200 rounded-lg px-4 py-3 sticky top-3 z-20 shadow-sm flex flex-wrap items-center gap-3">
          {/* Topics Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setTopicsDropdownOpen((o) => !o)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-[#0B3A63] bg-[#edf4fa] border border-[#0F4C81]/25 rounded-md hover:bg-[#dceaf7] cursor-pointer"
            >
              <Tags className="w-3.5 h-3.5 text-[#f26522]" />
              <span>Topics ({topics.length})</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${topicsDropdownOpen ? "rotate-180" : ""}`} />
            </button>

            {topicsDropdownOpen && (
              <div className="absolute left-0 mt-1.5 w-80 bg-white border border-gray-200 rounded-lg shadow-lg z-30 overflow-hidden">
                <div className="px-3 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#0B3A63] uppercase">
                    Grade {activeExam.gradeLevel} Topics
                  </span>
                  <button
                    type="button"
                    onClick={() => setTopicsDropdownOpen(false)}
                    className="text-[11px] text-gray-500 hover:text-gray-800 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                  {topics.length === 0 ? (
                    <div className="p-3 text-center text-xs text-gray-400">
                      No topics yet. Add one using the input bar.
                    </div>
                  ) : (
                    topics.map((t) => (
                      <div key={t.id} className="px-3 py-2 flex items-center gap-2 text-xs hover:bg-gray-50">
                        {renamingTopicId === t.id ? (
                          /* Inline rename input */
                          <form
                            onSubmit={(e) => { e.preventDefault(); handleRenameTopic(t.id); }}
                            className="flex flex-1 items-center gap-1.5"
                          >
                            <input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              className="flex-1 rounded border border-[#0F4C81] px-2 py-0.5 text-xs focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={savingRename || !renameValue.trim()}
                              className="p-1 rounded bg-[#0F4C81] text-white hover:bg-[#0B3A63] disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingTopicId(null)}
                              className="p-1 rounded text-gray-400 hover:text-gray-700 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="font-medium text-gray-800 truncate flex-1">{t.name}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-gray-400 tabular-nums">{t.questionCount} q</span>
                              <button
                                type="button"
                                onClick={() => startRename(t)}
                                title="Rename topic"
                                className="text-gray-300 hover:text-[#0F4C81] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirm({ topicId: t.id, topicName: t.name })}
                                title="Delete topic"
                                className="text-gray-300 hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Inline New Topic */}
          <form onSubmit={handleCreateTopic} className="flex gap-1.5 flex-1 min-w-[220px] max-w-sm">
            <input
              value={newTopicName}
              onChange={(e) => setNewTopicName(e.target.value)}
              placeholder="+ New Topic (e.g. Trigonometry)"
              className="flex-1 rounded border border-gray-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#0F4C81]"
            />
            <button
              type="submit"
              disabled={creatingTopic || !newTopicName.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-50 text-white rounded cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>

          {/* Bulk Tagging Control */}
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <span className="text-xs font-bold text-[#0B3A63]">Bulk ({selectedIds.size})</span>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[11px] text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                Clear
              </button>
            )}
            <select
              value={bulkTopicId}
              onChange={(e) => setBulkTopicId(e.target.value)}
              className="rounded border border-gray-300 px-2.5 py-1.5 text-xs bg-white min-w-[160px]"
            >
              <option value="">Select topic...</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
              <option value="__CLEAR__">— Clear Topic —</option>
            </select>
            <button
              type="button"
              onClick={handleBulkAssign}
              disabled={selectedIds.size === 0 || !bulkTopicId || bulkSaving}
              className="px-3 py-1.5 text-xs font-semibold bg-[#f26522] hover:bg-[#d95314] disabled:opacity-50 text-white rounded cursor-pointer"
            >
              {bulkSaving ? "Saving..." : "Apply"}
            </button>
          </div>
        </div>

        {/* Question Preview & Tagging List */}
        <div className="space-y-3">
          {loadingWorkspace ? (
            <div className="bg-white border border-gray-200 rounded-lg p-8 text-center text-xs text-gray-400">
              Loading questions...
            </div>
          ) : visibleQuestions.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-lg p-8 text-center text-xs text-gray-500">
              {onlyUntagged
                ? "All questions in this exam have been tagged!"
                : "No questions found in this exam."}
            </div>
          ) : (
            visibleQuestions.map((q) => {
              const isSelected = selectedIds.has(q.id);
              const isSaved = savedQuestionId === q.id;
              return (
                <div
                  key={q.id}
                  className={`bg-white border rounded-lg p-4 transition-colors ${
                    isSelected ? "border-[#0F4C81] ring-1 ring-[#0F4C81]/20" : "border-gray-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-gray-100">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(q.id)}
                        className="rounded border-gray-300 text-[#0F4C81] focus:ring-[#0F4C81]"
                      />
                      <span className="text-xs font-extrabold text-[#0B3A63]">Question #{q.order}</span>
                      {q.topic ? (
                        <span className="px-2 py-0.5 rounded bg-[#edf4fa] text-[#0F4C81] text-[11px] font-semibold">
                          {q.topic.name}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-500 text-[11px] font-medium">
                          Untagged
                        </span>
                      )}
                    </label>

                    <div className="flex items-center gap-2">
                      {isSaved && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81]">
                          <Check className="w-3 h-3" />
                          Saved
                        </span>
                      )}
                      <select
                        value={q.topicId || ""}
                        onChange={(e) => handleAssignSingle(q.id, e.target.value)}
                        className="rounded border border-gray-300 px-2.5 py-1 text-xs bg-white focus:outline-none focus:border-[#0F4C81]"
                      >
                        <option value="">— Select Topic —</option>
                        {topics.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap mb-3">{q.text}</p>

                  {q.resourceUrl && (
                    <img src={resolveAssetUrl(q.resourceUrl)} alt="Question visual" className="max-h-44 rounded border border-gray-200 mb-3" />
                  )}

                  {q.options?.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {q.options.map((opt, idx) => (
                        <div
                          key={opt.id}
                          className={`px-2.5 py-1.5 rounded border text-xs flex items-start gap-2 ${
                            opt.isCorrect
                              ? "bg-[#edf4fa] border-[#0F4C81] text-[#0B3A63] font-semibold"
                              : "bg-gray-50/70 border-gray-200 text-gray-700"
                          }`}
                        >
                          <span className="font-bold shrink-0">{OPTION_LETTERS[idx] || idx + 1}.</span>
                          {opt.imageUrl && (
                            <img
                              src={resolveAssetUrl(opt.imageUrl)}
                              alt={`Option ${OPTION_LETTERS[idx] || idx + 1}`}
                              className="h-16 w-16 shrink-0 rounded border border-gray-200 bg-white object-contain"
                            />
                          )}
                          <span className="flex-1">{opt.text}</span>
                          {opt.isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-[#0F4C81] shrink-0 mt-0.5" />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Delete Topic Confirm Modal */}
        {deleteConfirm && (
          <ConfirmModal
            title="Delete Topic"
            message={`Delete topic "${deleteConfirm.topicName}"? All questions tagged with this topic will become untagged.`}
            confirmLabel="Yes, Delete"
            variant="danger"
            onConfirm={() => handleDeleteTopic(deleteConfirm.topicId)}
            onCancel={() => setDeleteConfirm(null)}
          />
        )}
      </div>
    );
  }

  // ── QUEUE LIST VIEW ─────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-extrabold text-[#0B3A63]">Exam-to-Topic Alignment Queue</h2>
        <p className="text-xs text-gray-500">
          Review published exams question-by-question and assign curriculum topics so students can practice by Topic or Year + Topic.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-md">{error}</div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-gray-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-gray-500">Grade:</span>
          <select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)} className="text-xs border border-gray-200 rounded px-2 py-1 bg-white">
            <option value="ALL">All Grades</option>
            <option value="6">Grade 6</option>
            <option value="8">Grade 8</option>
            <option value="12">Grade 12</option>
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-gray-500">Subject:</span>
          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setTopicFilter("ALL");
            }}
            className="text-xs border border-gray-200 rounded px-2 py-1 bg-white"
          >
            <option value="ALL">All Subjects</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-gray-500">Year:</span>
          <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} className="text-xs border border-gray-200 rounded px-2 py-1 bg-white">
            <option value="ALL">All Years</option>
            {availableYears.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-gray-500">Topic:</span>
          <select value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)} className="text-xs border border-gray-200 rounded px-2 py-1 bg-white max-w-[200px]">
            <option value="ALL">All Topics</option>
            {availableQueueTopics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.questionCount} q / {t.shortNotesCount ?? 0} notes)
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-gray-500">Status:</span>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-xs border border-gray-200 rounded px-2 py-1 bg-white">
            <option value="ALL">All Statuses</option>
            <option value="UNTAGGED">Untagged</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="FULLY_TAGGED">Fully Tagged</option>
          </select>
        </div>
      </div>

      {/* Queue Table */}
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-gray-600 uppercase">
                <th className="px-4 py-2.5">Grade</th>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Exam Year</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Tagging Progress</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs">
              {loadingQueue ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">Loading exams...</td></tr>
              ) : filteredExams.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No exams match the selected filters.</td></tr>
              ) : (
                filteredExams
                  .slice((queuePage - 1) * queuePageSize, queuePage * queuePageSize)
                  .map((exam) => {
                  const pct = exam.totalQuestions
                    ? Math.round((exam.taggedCount / exam.totalQuestions) * 100)
                    : 0;
                  return (
                    <tr key={exam.id} className="hover:bg-gray-50">
                      <td className="px-4 py-2.5 font-semibold text-[#0B3A63]">Grade {exam.gradeLevel}</td>
                      <td className="px-4 py-2.5 text-gray-800">{exam.subject?.name}</td>
                      <td className="px-4 py-2.5 tabular-nums text-gray-700">{exam.year}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={exam.alignmentStatus} label={exam.alignmentStatus.replace("_", " ")} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-28 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                            <div className="h-full bg-[#0F4C81]" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[11px] tabular-nums text-gray-600">
                            {exam.taggedCount} / {exam.totalQuestions} Tagged
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => openWorkspace(exam)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C81] hover:bg-[#0B3A63] text-white rounded cursor-pointer"
                        >
                          Align Topics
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
          page={queuePage}
          pageSize={queuePageSize}
          onPageChange={setQueuePage}
          onPageSizeChange={setQueuePageSize}
          label="exams"
        />
      </div>
    </div>
  );
}
