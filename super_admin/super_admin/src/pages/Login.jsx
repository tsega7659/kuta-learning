import { useState } from "react";
import { ShieldCheck, AlertCircle, Mail, Lock, Eye, EyeOff } from "lucide-react";
import { api } from "../api/client";

export default function Login({ onLoginSuccess }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { data } = await api.post("/auth/login", { email, password });
      if (data.role !== "SUPER_ADMIN") {
        setError("Access denied. Super Admin privileges are required.");
        setLoading(false);
        return;
      }
      localStorage.setItem("kuta_super_admin_token", data.token);
      localStorage.setItem(
        "kuta_super_admin_user",
        JSON.stringify({ email: data.profile?.email || email, role: data.role })
      );
      onLoginSuccess({ email: data.profile?.email || email, role: data.role });
    } catch (err) {
      setError(err.response?.data?.message || "Invalid credentials or server unreachable");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-[linear-gradient(180deg,#edf4ff_0%,#f9f6ee_100%)] p-4">
      <section className="w-full max-w-[400px] rounded-[24px] border border-white/70 bg-white/85 p-6 shadow-[0_20px_60px_rgba(36,78,138,0.12)] backdrop-blur-sm">
        <div className="text-center mb-6">
          <div className="w-11 h-11 rounded-2xl bg-[#0F4C81] flex items-center justify-center text-white mx-auto mb-3 shadow-sm">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black text-[#0F4C81]">Super Admin Portal</h1>
          <p className="mt-1 text-xs font-medium text-gray-500">
            Sign in with your Super Admin account
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-100 p-3 text-xs font-semibold text-red-600">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="superadmin@kuta.com"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/70 pl-10 pr-3.5 py-2.5 text-xs font-medium text-gray-800 focus:outline-none focus:border-[#f26522]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/70 pl-10 pr-10 py-2.5 text-xs font-medium text-gray-800 focus:outline-none focus:border-[#f26522]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[#f26522] hover:bg-[#d95314] disabled:opacity-60 text-white text-xs font-extrabold py-3 shadow-[0_8px_18px_rgba(242,101,34,0.28)] transition-colors cursor-pointer"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
