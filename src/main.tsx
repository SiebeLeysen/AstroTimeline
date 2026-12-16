import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applySavedTheme, followSharedTheme } from "./services/sharedTheme";

const ImageViewer = lazy(() => import("./components/ImageViewer").then((m) => ({ default: m.ImageViewer })));

// The full-resolution window loads this same bundle with ?viewer=<hex path>.
const viewerParam = new URLSearchParams(window.location.search).get("viewer");

function decodeHexPath(hex: string) {
  const bytes = hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];

  return new TextDecoder().decode(new Uint8Array(bytes));
}

if (viewerParam) followSharedTheme();
else applySavedTheme();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {viewerParam ? (
      <Suspense fallback={null}><ImageViewer
        path={decodeHexPath(viewerParam)}
        title={decodeHexPath(new URLSearchParams(window.location.search).get("title") ?? "")}
      /></Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
