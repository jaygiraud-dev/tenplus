import { Component } from "react";
import { report } from "../lib/errorReporter";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { crashed: false };
  }

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error, info) {
    report(error.message, (error.stack || "") + "\n" + (info?.componentStack || ""));
  }

  render() {
    if (this.state.crashed) {
      return (
        <div style={{ minHeight: "100dvh", background: "#0B1F30", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 32 }}>
          <div style={{ fontFamily: "Georgia, serif", fontSize: 24, color: "#FFFFFF" }}>Something went wrong.</div>
          <div style={{ color: "#86909A", fontSize: 14, textAlign: "center", maxWidth: 360 }}>The error has been logged. Reload to continue.</div>
          <button onClick={() => window.location.reload()} style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
