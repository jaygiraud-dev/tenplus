const CHANNEL = "tenplus_model_sync";

let sendCh = null;
export function pingModelSync() {
  try {
    if (!sendCh) sendCh = new BroadcastChannel(CHANNEL);
    sendCh.postMessage({ t: Date.now() });
  } catch {  }
}

export function onModelSync(fn) {
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = () => fn();
    return () => ch.close();
  } catch { return () => {}; }
}

export function openGeChartWindow() {
  window.open(window.location.origin + window.location.pathname + "?popout=ge-chart", "tenplus_ge_chart", "width=1280,height=820");
}
