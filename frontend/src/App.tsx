import { Navigate, Route, Routes } from "react-router-dom";
import { AccountRoutes } from "./features/AccountRoutes";
import { CatchListPage } from "./pages/CatchListPage";

export default function App() {
  return (
    <Routes>
      <Route path="/app/*" element={<AccountRoutes />} />
      <Route path="/s/:site" element={<CatchListPage />} />
      <Route path="*" element={<Navigate to="/s/kvaestad" replace />} />
    </Routes>
  );
}
