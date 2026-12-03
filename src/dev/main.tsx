import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { BaseExample } from "./BaseExample";
import "../index.css";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <BaseExample />
  </BrowserRouter>,
);
