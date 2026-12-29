import { createRoot } from "react-dom/client";
import { App } from "../explorer/src/App.tsx";
import { onThisComputer } from "../explorer/src/standing.ts";
import { source } from "./source.ts";
import { Panel, SetUp, NewTicket } from "./Local.tsx";
import "@xyflow/react/dist/style.css";
import "../explorer/src/style.css";
import "./local.css";

onThisComputer();
createRoot(document.getElementById("root")!).render(<App source={source} local={{ SetUp, NewTicket, Panel }} />);
