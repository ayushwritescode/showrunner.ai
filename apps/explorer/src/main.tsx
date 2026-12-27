import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { land } from "./landing.ts";
import { supabaseSource } from "./source.ts";
import "@xyflow/react/dist/style.css";
import "./style.css";

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_KEY: key, VITE_SIGN_IN: provider } = import.meta.env;
land();
createRoot(document.getElementById("root")!).render(<App source={url && key ? supabaseSource(url, key, provider || "azure") : null} />);
