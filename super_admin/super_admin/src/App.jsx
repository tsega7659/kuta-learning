import { useEffect, useState } from "react";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import ExamPricing from "./pages/ExamPricing";
import SchoolsLicensing from "./pages/SchoolsLicensing";
import TopicAlignment from "./pages/TopicAlignment";
import Encoders from "./pages/Encoders";

export default function App() {
  const [user, setUser] = useState(() => {
    const token = localStorage.getItem("kuta_super_admin_token");
    const saved = localStorage.getItem("kuta_super_admin_user");
    if (token && saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return null;
      }
    }
    return null;
  });

  const [activeTab, setActiveTab] = useState("overview");

  useEffect(() => {
    const handleForceLogout = () => setUser(null);
    window.addEventListener("kuta-auth-logout", handleForceLogout);
    return () => window.removeEventListener("kuta-auth-logout", handleForceLogout);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("kuta_super_admin_token");
    localStorage.removeItem("kuta_super_admin_user");
    setUser(null);
  };

  if (!user) {
    return <Login onLoginSuccess={(u) => setUser(u)} />;
  }

  return (
    <Layout activeTab={activeTab} onTabChange={setActiveTab} user={user} onLogout={handleLogout}>
      {activeTab === "overview" && <Overview />}
      {activeTab === "pricing" && <ExamPricing />}
      {activeTab === "schools" && <SchoolsLicensing />}
      {activeTab === "alignment" && <TopicAlignment />}
      {activeTab === "encoders" && <Encoders />}
    </Layout>
  );
}
