import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuthStore } from "./store";
import LoginPage from "./pages/LoginPage";
import MainPage from "./pages/MainPage";
import ProfilePage from "./pages/ProfilePage";

function Guard({ children }: { children: JSX.Element }) {
  const login = useAuthStore((state) => state.login);
  return login ? children : <Navigate to="/login" replace />;
}

export default function App() {
  const restore = useAuthStore((state) => state.restore);
  const login = useAuthStore((state) => state.login);
  useEffect(() => { void restore(); }, [restore]);
  return (
    <Routes>
      <Route path="/login" element={login ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/" element={<Guard><MainPage /></Guard>} />
      <Route path="/profile" element={<Guard><ProfilePage /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
