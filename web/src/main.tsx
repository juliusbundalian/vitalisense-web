import { createRoot } from "react-dom/client";
import { configuredClient } from "./platform/firebase";

export const firebase = configuredClient();
createRoot(document.getElementById("root")!).render(null);
