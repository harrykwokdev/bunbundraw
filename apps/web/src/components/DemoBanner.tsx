/**
 * Sticky banner shown only in the GitHub Pages static demo build.
 *
 * The build sets `import.meta.env.VITE_DEMO_MODE === "1"` via the Pages
 * workflow — local dev / docker / prod-server all leave it unset and
 * therefore render nothing.
 */
export function DemoBanner() {
  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 10000,
        padding: "8px 16px",
        fontFamily: "var(--rf-font-sans)",
        fontSize: 12,
        lineHeight: 1.45,
        color: "#1e293b",
        backgroundColor: "#fef3c7",
        borderBottom: "1px solid #f59e0b",
        display: "flex",
        gap: 12,
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        flexWrap: "wrap",
      }}
    >
      <span style={{ fontSize: 14 }}>👋</span>
      <strong>This is a static UI preview.</strong>
      <span>
        Running nodes, file upload, and the cross-workflow library require the
        local backend.
      </span>
      <a
        href="https://github.com/harrykwokdev/bunbundraw#quick-start"
        target="_blank"
        rel="noopener noreferrer"
        style={{
          padding: "3px 10px",
          borderRadius: 6,
          backgroundColor: "#f59e0b",
          color: "#fff",
          textDecoration: "none",
          fontWeight: 600,
        }}
      >
        Run locally in 60 s ↗
      </a>
    </div>
  );
}
