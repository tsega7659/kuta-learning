import { useState } from "react";
import { X, Eye, EyeOff, Lock, AlertCircle, CheckCircle2 } from "lucide-react";
import { api } from "../api/client";

export default function ChangePasswordModal({ onClose }) {
  const [form, setForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type, text }

  const passwordsMatch = form.newPassword === form.confirmPassword;
  const newPasswordLong = form.newPassword.length >= 8;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!passwordsMatch) {
      setFeedback({ type: "error", text: "New passwords do not match." });
      return;
    }
    if (!newPasswordLong) {
      setFeedback({ type: "error", text: "New password must be at least 8 characters." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const { data } = await api.post("/super-admin/change-password", {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setFeedback({ type: "success", text: data.message || "Password changed successfully." });
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setTimeout(() => onClose(), 1800);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Failed to change password.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-sm">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#0F4C81]" />
            <h3 className="text-sm font-semibold text-slate-900">Change Password</h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {/* Feedback */}
          {feedback && (
            <div
              className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs ${
                feedback.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Current Password */}
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Current Password *
            </label>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                required
                value={form.currentPassword}
                onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
                placeholder="Your current password"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs pr-8 focus:outline-none focus:border-[#0F4C81]"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              New Password *
            </label>
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                required
                value={form.newPassword}
                onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                placeholder="At least 8 characters"
                className={`w-full rounded border px-2.5 py-1.5 text-xs pr-8 focus:outline-none ${
                  form.newPassword && !newPasswordLong
                    ? "border-rose-400 focus:border-rose-500"
                    : "border-slate-300 focus:border-[#0F4C81]"
                }`}
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {form.newPassword && !newPasswordLong && (
              <p className="text-[10px] text-rose-600 mt-0.5">Must be at least 8 characters.</p>
            )}
          </div>

          {/* Confirm New Password */}
          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-1">
              Confirm New Password *
            </label>
            <input
              type="password"
              required
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              placeholder="Repeat new password"
              className={`w-full rounded border px-2.5 py-1.5 text-xs focus:outline-none ${
                form.confirmPassword && !passwordsMatch
                  ? "border-rose-400 focus:border-rose-500"
                  : "border-slate-300 focus:border-[#0F4C81]"
              }`}
            />
            {form.confirmPassword && !passwordsMatch && (
              <p className="text-[10px] text-rose-600 mt-0.5">Passwords do not match.</p>
            )}
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded disabled:opacity-60 cursor-pointer"
            >
              {saving ? "Saving..." : "Change Password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
