import { PrimeReactProvider } from "primereact/api";
import { ZIndexUtils } from "primereact/utils";
import React from "react";
import ReactDOM from "react-dom/client";

import "primereact/resources/themes/lara-light-blue/theme.css";
import "primeicons/primeicons.css";
import "./index.css";
import "./theme.css";
import App from "./App";

const primeConfig = {
  ripple: false,
  zIndex: { modal: 1100, overlay: 1100, menu: 1100, tooltip: 1100, toast: 1100 },
};

// PrimeReact adds a full base offset whenever layer types alternate, which
// drifts past the tour and toast layers. Keep toasts out of the stack and
// raise every other layer one step above the previous one.
const setZIndex = ZIndexUtils.set;
ZIndexUtils.set = (key, element, autoZIndex) => {
  if (key === "toast") return;
  setZIndex("layer", element, autoZIndex, 1100);
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <PrimeReactProvider value={primeConfig}>
      <App />
    </PrimeReactProvider>
  </React.StrictMode>,
);