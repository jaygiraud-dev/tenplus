import { Component } from "react";
import { report } from "../lib/errorReporter";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false, msg: "" };
  }

  static getDerivedStateFromError(error) {
    return { crashed: true, msg: String(error?.message || error || "") };
  }

  componentDidCatch(error, info) {
    // A new version was deployed while this tab was open: its old files are gone, so the
    // next screen can't load. Reload once to pick up the new version instead of showing this.
    if (isStaleBuild(error)) {
      try {
        const last = Number(sessionStorage.getItem("tenplus_stale_reload") || 0);
        if (Date.now() - last > 30000) { sessionStorage.setItem("tenplus_stale_reload", String(Date.now())); window.location.reload(); return; }
      } catch { /* storage blocked: show the screen */ }
    }
    report(error.message, (error.stack || "") + "\n" + (info?.componentStack || ""));
  }

  render() {
    if (this.state.crashed) {
      return (
        <div style={{ minHeight: "100dvh", background: "#0B1F30", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 32 }}>
          <div style={{ fontFamily: "Georgia, serif", fontSize: 24, color: "#FFFFFF" }}>Something went wrong.</div>
          <div style={{ color: "#86909A", fontSize: 14, textAlign: "center", maxWidth: 360 }}>Reload to continue.</div>
          {this.state.msg && <div style={{ color: "#5E6873", fontSize: 12.5, textAlign: "center", maxWidth: 480, fontFamily: "monospace" }}>{this.state.msg.slice(0, 200)}</div>}
          <button onClick={() => window.location.reload()} style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const isStaleBuild = (error) => /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk \S+ failed/i.test(String(error?.message || error || ""));
