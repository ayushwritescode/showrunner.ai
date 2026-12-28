import { memo, useEffect, useMemo } from "react";
import {
  Background, BaseEdge, Controls, EdgeLabelRenderer, getBezierPath, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import { STATUS, W, type Box, type Line } from "./view.ts";

type StepNode = Node<{ box: Box; picked: boolean }, "step">;
type StepEdge = Edge<{ line: Line; picked: boolean; pick: () => void }, "step">;
export const COLOR: Record<Box["status"], string> = { unknown: "var(--warn)", running: "var(--busy)", stopped: "var(--warn)", done: "var(--good)", returned: "var(--bad)", failed: "var(--bad)" };
export const ICON: Record<Box["status"], string> = { unknown: "?", running: "▶", stopped: "■", done: "✓", returned: "↩", failed: "✕" };
export const lineColor = (kind: Line["kind"]) => (kind === "rejection" ? COLOR.returned : kind === "message" ? COLOR.done : "var(--faint)");
/** The way of an arrow, and where its label stands. */
export function route(l: Line, sourceX: number, sourceY: number, targetX: number, targetY: number): [path: string, x: number, y: number] {
  if (l.top === undefined && targetX < sourceX) { // to the same column or back: round the right-hand side
    const end = targetX + W, out = Math.max(sourceX, end) + 42; return [`M${sourceX} ${sourceY}C${out} ${sourceY} ${out} ${targetY} ${end} ${targetY}`, Math.max(sourceX, end) + 31, (sourceY + targetY) / 2];
  }
  if (l.top === undefined && l.way) {
    let path = `M${sourceX} ${sourceY}`, x = sourceX, y = sourceY; const bend = (u: number, v: number) => { const m = (x + u) / 2; path += `C${m} ${y} ${m} ${v} ${u} ${v}`; x = u; y = v; };
    for (const [u, v] of l.way) { bend(u - W / 2, v); path += `H${x = u + W / 2}`; }
    bend(targetX, targetY); const [u, v] = l.way[0]!; return [path, (sourceX + u - W / 2) / 2, (sourceY + v) / 2];
  }
  if (l.top === undefined) { const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition: Position.Right, targetPosition: Position.Left }); return [path, x, y]; }
  // Out of the sender, up beside its column, over the main path and down on the receiver.
  const out = sourceX + 12 + 7 * (l.lane ?? 0), tx = targetX + 60 + 14 * (l.lane ?? 0);
  return [`M${sourceX} ${sourceY}H${out}V${l.top}H${tx}V${targetY - (l.half ?? 38) - 2}`, (out + tx) / 2, l.top];
}

const Step = memo(({ data: { box, picked } }: NodeProps<StepNode>) =>
  <div className={`step ${box.status}${box.node.assumed ? " assumed" : ""}${picked ? " picked" : ""}`} style={{ width: box.w, height: box.h }}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <b>{box.title}</b><span><i aria-hidden>{ICON[box.status]}</i> {box.sub}</span>{box.note && <small>{box.note}</small>}{box.gist && <em title={box.gist}>{box.gist}</em>}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>);

const Arrow = memo((p: EdgeProps<StepEdge>) => {
  const { line, picked, pick } = p.data!;
  const [path, x, y] = route(line, p.sourceX, p.sourceY, p.targetX, p.targetY);
  const dashed = line.kind === "dependency" || line.kind === "contains";
  return <>
    <BaseEdge id={p.id} path={path} markerEnd={p.markerEnd} interactionWidth={22} style={{ stroke: lineColor(line.kind), strokeWidth: picked ? 3 : 1.7, strokeDasharray: dashed ? "5 5" : undefined }} />
    {line.label && <EdgeLabelRenderer>
      <button type="button" tabIndex={-1} aria-hidden data-edge={line.id} className={`badge ${line.kind}${picked ? " picked" : ""} nodrag nopan`} onClick={pick}
        style={{ transform: `translate(-50%,-50%) translate(${x}px,${y}px)` }}>{line.label}</button>
    </EdgeLabelRenderer>}
  </>;
});
const FIT = { padding: "9%", maxZoom: 1.2 } as const;
const nodeTypes = { step: Step }, edgeTypes = { step: Arrow };

interface Props { boxes: Box[]; lines: Line[]; picked?: string; pickBox: (b: Box) => void; pickLine: (l: Line) => void; clear: () => void; follow: boolean; scene: string; /** The boxes to show where the whole would be too small to read. */ near: (b: Box) => boolean }

function Inner({ boxes, lines, picked, pickBox, pickLine, clear, follow, scene, near }: Props) {
  const flow = useReactFlow();
  const nodes = useMemo<StepNode[]>(() => boxes.map(b => ({
    id: b.id, type: "step", position: { x: b.x, y: b.y }, width: b.w, height: b.h, data: { box: b, picked: picked === b.id }, ariaLabel: [b.title, b.sub || STATUS[b.status], b.gist].filter(Boolean).join(", "),
  })), [boxes, picked]);
  const edges = useMemo<StepEdge[]>(() => {
    const name = new Map(boxes.map(b => [b.id, b.title]));
    return lines.map(l => ({
      id: l.id, type: "step", source: l.from, target: l.to, focusable: !!l.edge, markerEnd: { type: MarkerType.ArrowClosed, color: lineColor(l.kind) },
      data: { line: l, picked: picked === l.id, pick: () => pickLine(l) }, ariaLabel: `${name.get(l.from)} to ${name.get(l.to)}, ${l.kind === "rejection" ? "returned" : l.kind}`,
    }));
  }, [boxes, lines, picked, pickLine]);
  // The view moves only when another run or level is opened, never because an event arrived.
  const ready = boxes.length > 0;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(async () => {
      await flow.fitView(FIT); if (flow.getZoom() >= 0.45) return;
      const nodes = boxes.filter(near).map(({ id }) => ({ id })); if (nodes.length) await flow.fitView({ ...FIT, nodes });
    }, 40);
    return () => clearTimeout(t);
  }, [scene, ready, flow]);
  const active = follow ? boxes.findLast(b => b.status === "running") : undefined;
  useEffect(() => {
    if (active) void flow.setCenter(active.x + active.w / 2, active.y + active.h / 2, { zoom: Math.max(flow.getZoom(), 0.8), duration: 300 });
  }, [active?.id, active?.x, active?.y, flow]);

  return <div className="flow" onKeyDownCapture={e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const id = (e.target as Element).closest("[data-id]")?.getAttribute("data-id");
    const b = boxes.find(b => b.id === id), l = lines.find(l => l.id === id);
    if (!b && !l) return;
    e.preventDefault(); e.stopPropagation();
    if (b) pickBox(b); else pickLine(l!);
  }}>
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodesDraggable={false} zoomOnScroll={false} preventScrolling={false} nodesConnectable={false} minZoom={0.15} maxZoom={2.5}
      onNodeClick={(_, n) => pickBox(n.data.box)} onEdgeClick={(_, e) => pickLine(e.data!.line)} onPaneClick={clear} deleteKeyCode={null}
      onlyRenderVisibleElements={boxes.length > 150}>
      <Background gap={18} size={1.2} color="var(--line)" />
      <Controls showInteractive={false} fitViewOptions={FIT} />
      {boxes.length > 12 && <MiniMap pannable zoomable nodeColor={n => COLOR[(n as StepNode).data.box.status]} maskColor="color-mix(in srgb, var(--bg) 70%, transparent)" />}
    </ReactFlow>
  </div>;
}
export const Canvas = (p: Props) => <ReactFlowProvider><Inner {...p} /></ReactFlowProvider>;
