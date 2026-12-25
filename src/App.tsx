import { useEffect, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import FileRouter from "./components/FileRouter";
import Footer from "./components/Footer";
import Header from "./components/Header";
import NotFound from "./components/NotFound";
import UpdateToast from "./components/UpdateToast";
import { applyDocumentMeta, resolveDocumentMeta } from "./lib/meta";
import { registerPwa } from "./lib/pwa";
import { INFO_PAGES } from "./lib/site";
import Home from "./routes/Home";
import InfoPage from "./routes/InfoPage";
import ToolRoute from "./routes/ToolRoute";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Keep the tab title, description, canonical URL and robots policy in sync with client-side navigation. */
function DocumentMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    applyDocumentMeta(resolveDocumentMeta(pathname));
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
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <ScrollToTop />
      <DocumentMeta />
      <Header />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tools/:slug" element={<ToolRoute />} />
          {INFO_PAGES.map((page) => (
            <Route key={page.slug} path={`/${page.slug}`} element={<InfoPage slug={page.slug} />} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      <FileRouter />
      {updateReady && (
        <UpdateToast
          onReload={() => window.location.reload()}
          onDismiss={() => setUpdateReady(false)}
        />
      )}
    </div>
  );
}
