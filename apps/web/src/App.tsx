import { lazy, Suspense, useEffect, useState } from "react";
import { DemoBanner } from "@/components/DemoBanner";
import { DEMO_MODE } from "@/lib/demo";
import { createWorkflow, listWorkflows, loadWorkflow } from "@/lib/workflows";
import { useWorkflowStore } from "@/store/workflow-store";

// Pages serves a standalone, in-memory React canvas. Only the full app loads
// the tldraw editor and its production licensing configuration.
const canvasModule = import.meta.env.VITE_DEMO_MODE === "1"
  ? import("@/components/canvas/DemoCanvas")
  : import("@/components/canvas/Canvas");
const Canvas = lazy(() =>
  canvasModule.then((module) => ({ default: module.Canvas })),
);

function LoadingScreen() {
  return (
    <main className="h-screen w-screen overflow-hidden flex items-center justify-center bg-[#0a0a1a]">
      <div style={{ color: "#6a6a8a", fontFamily: "system-ui", fontSize: 14 }}>
        正在加载 ResearchFlow…
      </div>
    </main>
  );
}

export default function App() {
  const activateWorkflow = useWorkflowStore((s) => s.activateWorkflow);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      // The static demo keeps a temporary workflow in the current tab.
      if (DEMO_MODE) {
        activateWorkflow({
          id: `demo-${crypto.randomUUID().slice(0, 8)}`,
          name: "演示工作流",
          snapshot: null,
          connections: [],
        });
        setReady(true);
        return;
      }

      try {
        const workflows = await listWorkflows();

        if (cancelled) return;

        const requested = new URL(location.href).searchParams.get("workflow");
        if (requested && !workflows.some((w) => w.id === requested)) {
          throw new Error("该工作流不存在或已删除。请从首页选择其他工作流。");
        }
        const bundle = workflows.length > 0
          ? await loadWorkflow(requested || workflows[0].id)
          : await createWorkflow("我的工作流");

        if (!cancelled) activateWorkflow(bundle);
      } catch (err) {
        console.error("Workflow init failed:", err);
        if (!cancelled) {
          setStartupError(err instanceof Error ? err.message : "应用初始化失败");
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [activateWorkflow]);

  useEffect(() => {
    if (!workflowId || DEMO_MODE) return;
    const url = new URL(location.href);
    if (url.searchParams.get("workflow") !== workflowId) url.searchParams.delete("node");
    url.searchParams.set("workflow", workflowId);
    history.replaceState(history.state, "", url);
  }, [workflowId]);

  if (!ready) {
    return <LoadingScreen />;
  }

  if (startupError) {
    return (
      <main className="h-screen w-screen flex items-center justify-center bg-[#f8fafc] px-6">
        <div style={{ maxWidth: 460, textAlign: "center", fontFamily: "system-ui" }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
            无法打开 ResearchFlow
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.6, color: "#64748b", marginBottom: 18 }}>
            {startupError}
          </div>
          <a href={location.pathname} style={{ marginRight: 16 }}>返回首页</a>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "9px 18px",
              borderRadius: 8,
              border: "none",
              background: "#2563eb",
              color: "white",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            重新加载
          </button>
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={<LoadingScreen />}>
      <main className={DEMO_MODE ? "rf-demo" : "h-screen w-screen overflow-hidden"}>
        <Canvas />
        {DEMO_MODE && <DemoBanner />}
      </main>
    </Suspense>
  );
}
