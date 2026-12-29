import { useEffect, useState } from "react";
import {
  UserPlus,
  KeyRound,
  Trash2,
  X,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Copy,
  RefreshCw,
} from "lucide-react";
import { api } from "../api/client";
import ConfirmModal from "../components/ConfirmModal";
import TablePagination from "../components/TablePagination";

const generateTempPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "Kuta-";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
};

export default function Encoders() {
  const [encoders, setEncoders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Register Encoder Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ email: "", password: "" });
  const [showCreatePw, setShowCreatePw] = useState(true);
  const [savingCreate, setSavingCreate] = useState(false);
  const [createdBanner, setCreatedBanner] = useState(null); // { email, password }
  const [copiedText, setCopiedText] = useState("");

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPw, setShowResetPw] = useState(true);
  const [savingReset, setSavingReset] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadEncoders = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/super-admin/encoders");
      setEncoders(data.encoders || []);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to load data encoders",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEncoders();
  }, []);

  const openCreateModal = () => {
    setCreateForm({ email: "", password: generateTempPassword() });
    setShowCreatePw(true);
    setCreateOpen(true);
  };

  const handleCopy = (text, key) => {
    navigator.clipboard?.writeText(text);
    setCopiedText(key);
    setTimeout(() => setCopiedText(""), 1500);
  };

  const handleCreateEncoder = async (e) => {
    e.preventDefault();
    setSavingCreate(true);
    setFeedback(null);
    setCreatedBanner(null);
    try {
      const email = createForm.email.trim().toLowerCase();
      const password = createForm.password;
      const { data } = await api.post("/super-admin/encoders", { email, password });
      setCreateOpen(false);
      setCreatedBanner({ email, password });
      setFeedback({ type: "success", text: data.message });
      await loadEncoders();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to register data encoder",
      });
    } finally {
      setSavingCreate(false);
    }
  };

  const openResetModal = (encoder) => {
    setResetTarget(encoder);
    setResetPassword(generateTempPassword());
    setShowResetPw(true);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSavingReset(true);
    setFeedback(null);
    setCreatedBanner(null);
    try {
      const { data } = await api.patch(`/super-admin/encoders/${resetTarget.id}/reset-password`, {
        newPassword: resetPassword,
      });
      setCreatedBanner({ email: resetTarget.email, password: resetPassword });
      setFeedback({ type: "success", text: data.message });
      setResetTarget(null);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to reset password",
      });
    } finally {
      setSavingReset(false);
    }
  };

  const handleDeleteEncoder = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setFeedback(null);
    try {
      const { data } = await api.delete(`/super-admin/encoders/${target.id}`);
      setFeedback({ type: "success", text: data.message });
      await loadEncoders();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to delete encoder account",
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-[#0B3A63]">
            Data Encoders (Content Manager Accounts)
          </h2>
          <p className="text-xs text-slate-500">
            Register individual accounts for data encoders who log into the Teacher / Content Manager Portal to upload CSV exams and notes.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#f26522] hover:bg-[#d95314] text-white rounded-md cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Register Data Encoder
        </button>
      </div>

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

      {createdBanner && (
        <div className="bg-[#edf4fa] border border-[#0F4C81]/25 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-[#0B3A63]">Encoder Login Credentials Ready (Share Securely):</div>
            <div className="font-mono text-[11px] text-slate-700">
              Email: <span className="font-bold text-[#0F4C81]">{createdBanner.email}</span> · Password:{" "}
              <span className="font-bold text-[#0F4C81] bg-white px-1.5 py-0.5 rounded border border-[#0F4C81]/20">
                {createdBanner.password}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleCopy(
                  `Email: ${createdBanner.email}\nPassword: ${createdBanner.password}`,
                  "creds"
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#0F4C81] text-white rounded hover:bg-[#0B3A63] cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              {copiedText === "creds" ? "Copied!" : "Copy Credentials"}
            </button>
            <button
              onClick={() => setCreatedBanner(null)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Encoders Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                <th className="px-4 py-2.5">Encoder Email</th>
                <th className="px-4 py-2.5">Portal Role</th>
                <th className="px-4 py-2.5">Created</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Loading data encoders...
                  </td>
                </tr>
              ) : encoders.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    No data encoder accounts registered yet. Click &ldquo;Register Data Encoder&rdquo; to create one.
                  </td>
                </tr>
              ) : (
                encoders
                  .slice((page - 1) * pageSize, page * pageSize)
                  .map((enc) => (
                  <tr key={enc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{enc.email}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold tracking-wide uppercase border bg-[#edf4fa] text-[#0F4C81] border-[#0F4C81]/25">
                        {enc.role}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums">
                      {new Date(enc.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openResetModal(enc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] bg-[#edf4fa] border border-[#0F4C81]/25 rounded hover:bg-[#dceaf7] cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          Reset Password
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(enc)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 border border-rose-200 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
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
          total={encoders.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          label="encoders"
        />
      </div>

      {/* Register Data Encoder Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-md">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Register Data Encoder</h3>
              <button
                onClick={() => setCreateOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateEncoder} className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Encoder Email *
                </label>
                <input
                  type="email"
                  required
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  placeholder="encoder1@kuta.com"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-700">
                    Initial Password (min 8 characters) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setCreateForm({ ...createForm, password: generateTempPassword() })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showCreatePw ? "text" : "password"}
                    required
                    minLength={8}
                    value={createForm.password}
                    onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 pr-8 text-xs font-mono focus:outline-none focus:border-[#0F4C81]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePw((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showCreatePw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                This creates a <span className="font-semibold text-[#0B3A63]">CONTENT_MANAGER</span> account for the Content Manager Portal (`admin_ui`), not the Super Admin Portal.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#f26522] hover:bg-[#d95314] rounded disabled:opacity-60 cursor-pointer"
                >
                  {savingCreate ? "Creating..." : "Create Encoder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-sm">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Reset Encoder Password</h3>
              <button
                onClick={() => setResetTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-4 space-y-3">
              <p className="text-xs text-slate-600">
                Account: <span className="font-semibold text-[#0B3A63]">{resetTarget.email}</span>
              </p>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-700">
                    New Password (min 8 chars) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setResetPassword(generateTempPassword())}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPw ? "text" : "password"}
                    required
                    minLength={8}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 pr-8 text-xs font-mono focus:outline-none focus:border-[#0F4C81]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showResetPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReset}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded disabled:opacity-60 cursor-pointer"
                >
                  {savingReset ? "Saving..." : "Reset Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Encoder Confirm Modal */}
      {deleteTarget && (
        <ConfirmModal
          title="Delete Data Encoder"
          message={`Remove data encoder account "${deleteTarget.email}"? They will no longer be able to log into the Content Manager Portal.`}
          confirmLabel="Yes, Delete"
          variant="danger"
          onConfirm={handleDeleteEncoder}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
