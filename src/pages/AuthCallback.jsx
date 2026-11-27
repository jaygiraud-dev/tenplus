import { useEffect, useState } from "react";

export default function AuthCallback() {
  const [status, setStatus] = useState("exchanging");
  const [detail, setDetail] = useState("");
  const [email, setEmail]   = useState("");
  const [account, setAccount] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code  = params.get("code");
    const state = params.get("state");
    const err   = params.get("error");
    setAccount(state || "");

    if (err) {
      setStatus("error");
      setDetail(err === "access_denied" ? "Access was denied — Gmail not connected." : err);
      return;
    }
    if (!code || !state) {
      setStatus("error");
      setDetail("Missing authorization code or state — try connecting again.");
      return;
    }

    fetch("/.netlify/functions/auth-callback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, state }),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
        setStatus("ok");
        setEmail(data.email || "");
      })
      .catch((e) => {
        setStatus("error");
        setDetail(e.message || "Unknown error");
      });
  }, []);

  const tryClose = () => {
    if (window.opener) window.close();
    else window.location.href = "/";
  };

  return (
    <div style={S.page}>
      <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet" />
      <div style={S.card}>
        <div style={S.wordmark}>ACME</div>
        <div style={S.title}>
          {status === "exchanging" && "Connecting Gmail…"}
          {status === "ok" && "Gmail connected"}
          {status === "error" && "Couldn't connect Gmail"}
        </div>
        {account && (
          <div style={S.subtitle}>
            {account === "joe" ? "Joe's inbox" : account === "ann" ? "Ann's inbox" : `Account: ${account}`}
          </div>
        )}
        {status === "exchanging" && <div style={S.spinner} />}
        {status === "ok" && (
          <>
            <div style={{ ...S.detail, color: "#0A8B8F" }}>
              {email || "Connection saved."}
            </div>
            <button style={S.btn} onClick={tryClose}>Done</button>
          </>
        )}
        {status === "error" && (
          <>
            <div style={{ ...S.detail, color: "#E8175D" }}>{detail}</div>
            <button style={S.btn} onClick={tryClose}>Close</button>
          </>
        )}
      </div>
      <style>{`@keyframes acmespin { to { transform: rotate(360deg) } }`}</style>
    </div>
  );
}

const S = {
  page: { minHeight: "100vh", background: "#0B0B10", color: "#F5F0EB", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Manrope', system-ui, sans-serif", padding: 24 },
  card: { width: "min(420px, 100%)", background: "#1A1A24", border: "1px solid #2A2A36", borderRadius: 16, boxShadow: "0 10px 28px rgba(0,0,0,0.35)", padding: 32, textAlign: "center" },
  wordmark: { fontFamily: "'Fraunces', Georgia, serif", fontSize: 26, fontWeight: 700, letterSpacing: "-0.04em", color: "#E8175D", marginBottom: 18 },
  title: { fontSize: 18, fontWeight: 600, letterSpacing: "0.01em", marginBottom: 6 },
  subtitle: { fontSize: 13.5, color: "#8a857f", marginBottom: 20 },
  detail: { fontSize: 14.5, marginBottom: 18 },
  spinner: { width: 28, height: 28, borderRadius: "50%", border: "2px solid rgba(245,240,235,0.18)", borderTopColor: "#E8175D", margin: "20px auto", animation: "acmespin 0.8s linear infinite" },
  btn: { padding: "9px 22px", background: "#E8175D", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 13.5, fontWeight: 700 },
};
