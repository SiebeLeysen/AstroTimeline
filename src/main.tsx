import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ImageViewer } from "./components/ImageViewer";

// The full-resolution window loads this same bundle with ?viewer=<hex path>.
const viewerParam = new URLSearchParams(window.location.search).get("viewer");

function decodeHexPath(hex: string) {
  const bytes = hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];

  return new TextDecoder().decode(new Uint8Array(bytes));
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {viewerParam ? (
      <ImageViewer
        path={decodeHexPath(viewerParam)}
        title={decodeHexPath(new URLSearchParams(window.location.search).get("title") ?? "")}
      />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
