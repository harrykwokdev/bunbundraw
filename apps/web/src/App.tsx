import { useEffect, useState } from "react";
import { Canvas } from "@/components/canvas/Canvas";
import { DemoBanner } from "@/components/DemoBanner";
import { useWorkflowStore } from "@/store/workflow-store";

const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "1";

export default function App() {
  const setWorkflowId = useWorkflowStore((s) => s.setWorkflowId);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      // Static demo build (GitHub Pages): there is no backend, so skip the
      // workflow API roundtrip and seed a local-only workflow id. The canvas
      // still renders; downstream API calls will fail with caught errors.
      if (DEMO_MODE) {
        setWorkflowId(`demo-${crypto.randomUUID().slice(0, 8)}`);
        setReady(true);
        return;
      }

      try {
        const listRes = await fetch("/api/workflows");
        if (!listRes.ok) throw new Error("Failed to fetch workflows");
        const workflows = await listRes.json();

        if (cancelled) return;

        if (Array.isArray(workflows) && workflows.length > 0) {
          setWorkflowId(workflows[0].id);
        } else {
          const createRes = await fetch("/api/workflows", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "My Workflow" }),
          });
          if (!createRes.ok) throw new Error("Failed to create workflow");
          const created = await createRes.json();
          setWorkflowId(created.id);
        }
      } catch (err) {
        console.error("Workflow init failed:", err);
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [setWorkflowId]);

  if (!ready) {
    return (
      <main className="h-screen w-screen overflow-hidden flex items-center justify-center bg-[#0a0a1a]">
        <div style={{ color: "#6a6a8a", fontFamily: "system-ui", fontSize: 14 }}>
          Loading...
        </div>
      </main>
    );
  }

  return (
    <main className="h-screen w-screen overflow-hidden">
      {DEMO_MODE && <DemoBanner />}
      <Canvas />
    </main>
  );
}
