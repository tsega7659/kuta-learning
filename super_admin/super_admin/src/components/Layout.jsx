import { useState } from "react";
import {
  LayoutDashboard,
  BadgeDollarSign,
  Building2,
  Tags,
  LogOut,
  ShieldCheck,
  KeyRound,
  Users,
} from "lucide-react";
import ChangePasswordModal from "../pages/ChangePassword";

const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "pricing", label: "Exam Business Logic", icon: BadgeDollarSign },
  { id: "schools", label: "Schools & Licensing", icon: Building2 },
  { id: "alignment", label: "Exam-to-Topic Alignment", icon: Tags },
  { id: "encoders", label: "Data Encoders", icon: Users },
];

export default function Layout({ activeTab, onTabChange, user, onLogout, children }) {
  const displayName = user?.email?.split("@")[0] || "Super Admin";
  const [changePwOpen, setChangePwOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#1a2736] flex">
      {/* White Sidebar */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col shrink-0">
        {/* Logo */}
        <div className="px-6 py-5 flex items-center gap-3 border-b border-gray-100">
          <div className="w-9 h-9 rounded-xl bg-[#0F4C81] flex items-center justify-center text-white shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <div className="text-base font-extrabold text-[#0B3A63] tracking-tight">
              Kuta Learning
            </div>
            <div className="text-[11px] text-[#f26522] font-bold">Super Admin Portal</div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center gap-3 px-6 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? "bg-[#0F4C81] text-white rounded-r-full mr-4 shadow-md"
                    : "text-gray-500 hover:bg-gray-50 hover:text-[#0B3A63]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer Actions */}
        <div className="border-t border-gray-100 py-3 space-y-0.5">
          <button
            onClick={() => setChangePwOpen(true)}
            className="w-full flex items-center gap-3 px-6 py-2.5 text-xs font-bold text-gray-500 hover:bg-[#edf4fa] hover:text-[#0F4C81] transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>Change Password</span>
          </button>
          <button
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-6 py-2.5 text-xs font-bold text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8F9FB]">
        <header className="h-16 bg-white border-b border-gray-200 px-6 flex items-center justify-between shrink-0">
          <div>
            <h1 className="text-sm font-extrabold text-[#0B3A63]">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h1>
            <p className="text-[11px] text-gray-400 font-medium">
              Analytics, Exam Monetization &amp; B2B Licensing
            </p>
          </div>

          <div className="flex items-center gap-3 border-l border-gray-200 pl-6">
            <div className="text-right">
              <p className="font-bold text-[#0B3A63] text-xs">{displayName}</p>
              <p className="text-[10px] font-bold text-[#f26522] uppercase tracking-wider">
                {user?.role}
              </p>
            </div>
            <div className="w-9 h-9 rounded-full bg-[#0F4C81] flex items-center justify-center font-bold text-white text-xs shadow-sm">
              {displayName?.[0]?.toUpperCase() || "S"}
            </div>
          </div>
        </header>
        <main className="flex-1 p-6 overflow-auto">{children}</main>
      </div>

      {/* Change Password Modal */}
      {changePwOpen && <ChangePasswordModal onClose={() => setChangePwOpen(false)} />}
    </div>
  );
}
