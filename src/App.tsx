import { useEffect, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import Footer from "./components/Footer";
import Header from "./components/Header";
import NotFound from "./components/NotFound";
import UpdateToast from "./components/UpdateToast";
import { registerPwa } from "./lib/pwa";
import Home from "./routes/Home";
import ToolRoute from "./routes/ToolRoute";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  const [updateReady, setUpdateReady] = useState(false);

  // Register the precache service worker in production; offer a reload when a
  // newer worker takes over.
  useEffect(() => registerPwa(() => setUpdateReady(true)), []);

  return (
    <div className="flex min-h-dvh flex-col">
      <ScrollToTop />
      <Header />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tools/:slug" element={<ToolRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      {updateReady && (
        <UpdateToast
          onReload={() => window.location.reload()}
          onDismiss={() => setUpdateReady(false)}
        />
      )}
    </div>
  );
}
