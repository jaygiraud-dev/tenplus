

export function parseDeck(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const slides = Array.from(doc.querySelectorAll("#deck-scaler > section")).map((s) => ({
    id: s.getAttribute("data-slide-id"),
    label: s.getAttribute("data-label") || "",
  }));
  if (!slides.length) return { slides: [], err: "No <section> slides found in the deck template." };
  if (slides.some((s) => !s.id)) return { slides: [], err: "The deck template has sections without data-slide-id." };
  return { slides, err: null };
}

export function resolveOrder(ids, allIds) {
  const known = new Set(allIds);
  const seen = new Set();
  const out = [];
  for (const id of ids || []) if (known.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of allIds) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}


const OVERLAY_CSS = `
  #lt-overlay{position:fixed;inset:0;background:#0E0E14;overflow-y:auto;z-index:20;display:none;}
  #lt-overlay.on{display:block;}
  #lt-bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;flex-wrap:wrap;
    padding:13px 20px;background:rgba(14,14,20,0.94);border-bottom:1px solid rgba(245,240,235,0.1);
    backdrop-filter:blur(6px);font-size:12.5px;color:rgba(245,240,235,0.6);}
  #lt-bar .t{font-family:'JetBrains Mono',monospace;font-size:10.5px;letter-spacing:.1em;
    text-transform:uppercase;color:#E2F74B;}
  #lt-bar .grow{flex:1;}
  #lt-bar button{appearance:none;font-family:inherit;font-size:12px;font-weight:600;padding:6px 13px;
    border-radius:6px;cursor:pointer;border:1px solid rgba(245,240,235,0.22);background:transparent;color:#FFFFFF;}
  #lt-bar button.primary{border:none;background:#D7262B;color:#fff;}
  #lt-bar button:disabled{opacity:.35;cursor:default;}
  #lt-status{font-size:11.5px;}
  #lt-status.warn{color:#E2F74B;} #lt-status.ok{color:#4ECDC4;} #lt-status.bad{color:#D7262B;}
  #lt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(272px,1fr));gap:22px 18px;padding:20px;}
  .cell{cursor:grab;user-select:none;}
  .cell.dragging{opacity:.35;}
  .cell:focus-visible{outline:none;}
  .cell:focus-visible .frame,.cell.here .frame{outline:2px solid #E2F74B;outline-offset:2px;}
  .frame{position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:9px;
    border:1px solid rgba(245,240,235,0.16);background:#0B1F30;}
  /* The slide paints at its full 1920x1080 and is scaled down. Pointer events are
     off so a drag starting on slide content is still a drag on the cell. */
  .fit{position:absolute;top:0;left:0;transform-origin:top left;pointer-events:none;}
  .meta{display:flex;align-items:baseline;gap:8px;padding:7px 2px 0;font-size:11.5px;
    color:rgba(245,240,235,0.55);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
  .meta .pos{font-family:'JetBrains Mono',monospace;font-size:10.5px;letter-spacing:.08em;color:#E2F74B;}
  #lt-toggle{position:fixed;right:20px;bottom:12px;z-index:21;appearance:none;font-family:'Inter',system-ui,sans-serif;
    font-size:12px;font-weight:600;padding:7px 14px;border-radius:16px;cursor:pointer;
    border:1px solid rgba(245,240,235,0.22);background:rgba(17,17,24,0.8);color:#FFFFFF;}
`;

const OVERLAY_JS = `
(function () {
  var stage = document.getElementById("deck-scaler");
  var overlay = document.getElementById("lt-overlay");
  var grid = document.getElementById("lt-grid");
  var toggle = document.getElementById("lt-toggle");
  var statusEl = document.getElementById("lt-status");
  var saveBtn = document.getElementById("lt-save");
  var resetBtn = document.getElementById("lt-reset");
  var fileOrder = window.__LT_FILE_ORDER, savedOrder = window.__LT_SAVED_ORDER;

  function order() {
    return Array.prototype.map.call(grid.children, function (c) { return c.dataset.id; });
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  // A result or an error is STICKY: refreshButtons runs right after every save,
  // and if it were free to overwrite the status the reason a save failed would
  // be replaced by the generic "Unsaved" warning a millisecond later — which is
  // exactly what used to happen, making every failure look identical.
  var sticky = false;
  function say(text, kind) {
    statusEl.textContent = text || "";
    statusEl.className = kind || "";
    sticky = kind === "bad" || kind === "ok";
  }

  function refreshButtons() {
    var now = order();
    var dirty = !same(now, savedOrder || fileOrder);
    saveBtn.disabled = !dirty;
    saveBtn.textContent = dirty ? "Save order" : "Order saved";
    resetBtn.disabled = !savedOrder && same(now, fileOrder);
    if (sticky) return;
    if (dirty) say("Unsaved — investor links still open in the previous order.", "warn");
    else if (statusEl.className === "warn") say("");
  }

  // Moving a slide supersedes whatever the last save said.
  function afterMove() { sticky = false; renumber(); refreshButtons(); }

  // Scale each slide into its thumbnail, mirroring the deck's own autofit: a
  // slide taller than the 1600x900 stage (only the cover, today) shrinks to fit
  // rather than clipping.
  function layout() {
    Array.prototype.forEach.call(grid.children, function (cell) {
      var fit = cell.querySelector(".fit"), sec = fit.firstElementChild;
      if (!sec) return;
      sec.style.zoom = "1.2"; sec.style.width = "1600px"; sec.style.height = "900px";
      var over = sec.scrollHeight;
      if (over > 900) {
        var z = 900 / over;
        sec.style.zoom = 1.2 * z; sec.style.width = (1600 / z) + "px"; sec.style.height = (900 / z) + "px";
      }
      fit.style.transform = "scale(" + (cell.querySelector(".frame").clientWidth / 1920) + ")";
    });
  }

  function renumber() {
    Array.prototype.forEach.call(grid.children, function (c, i) {
      var pad = String(i + 1).padStart(2, "0");
      c.querySelector(".pos").textContent = pad;
      var sec = c.querySelector(".fit > section");
      if (!sec) return;
      // Keep the printed page number honest the moment you drop a slide, the
      // same way deck.js recomputes it when serving.
      sec.setAttribute("data-screen-label", pad);
      var no = sec.querySelector("[data-slide-no]");
      if (no) no.textContent = pad;
    });
  }

  // Sections are MOVED between the stage and the grid, never cloned — one copy
  // of each slide, already painted, with its images and fonts loaded. It also
  // means the deck's "#deck-scaler > section { display:none }" rule stops
  // applying the moment a slide is in a cell, which is what makes them visible.
  function enter() {
    Array.prototype.forEach.call(grid.children, function (cell) {
      var sec = stage.querySelector('[data-slide-id="' + cell.dataset.id + '"]');
      if (sec) cell.querySelector(".fit").appendChild(sec);
    });
    var at = window.__deckIndex ? window.__deckIndex() : 0;
    Array.prototype.forEach.call(grid.children, function (c, i) { c.classList.toggle("here", i === at); });
    overlay.classList.add("on");
    toggle.textContent = "▶  Slides";
    layout();
    refreshButtons();
  }

  function exit(index) {
    var at = typeof index === "number" ? index : Array.prototype.findIndex.call(grid.children, function (c) { return c.classList.contains("here"); });
    Array.prototype.forEach.call(grid.children, function (cell) {
      var sec = cell.querySelector(".fit > section");
      if (sec) stage.appendChild(sec);
    });
    overlay.classList.remove("on");
    toggle.textContent = "▦  Light table";
    if (window.__deckResync) window.__deckResync(Math.max(0, at));
  }

  var isOpen = function () { return overlay.classList.contains("on"); };
  toggle.addEventListener("click", function () { isOpen() ? exit() : enter(); });

  // ── Drag to reorder ──────────────────────────────────────────────────────
  var dragging = null, moved = false;
  grid.addEventListener("dragstart", function (e) {
    var c = e.target.closest(".cell");
    if (!c) return;
    dragging = c; moved = false;
    c.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", c.dataset.id);   // Firefox needs a payload
  });
  grid.addEventListener("dragover", function (e) {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    var over = e.target.closest(".cell");
    if (!over || over === dragging) return;
    var r = over.getBoundingClientRect();
    // Before or after depending on which half of the card you are over, so
    // dragging rightwards past a slide actually moves you past it.
    grid.insertBefore(dragging, e.clientX < r.left + r.width / 2 ? over : over.nextSibling);
    moved = true;
  });
  grid.addEventListener("drop", function (e) { e.preventDefault(); });
  grid.addEventListener("dragend", function () {
    if (!dragging) return;
    dragging.classList.remove("dragging");
    dragging = null;
    if (moved) afterMove();
  });

  // Click a slide to open it full size; arrows nudge it one place.
  grid.addEventListener("click", function (e) {
    var c = e.target.closest(".cell");
    if (!c) return;
    exit(Array.prototype.indexOf.call(grid.children, c));
  });
  grid.addEventListener("keydown", function (e) {
    var c = e.target.closest(".cell");
    if (!c) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); exit(Array.prototype.indexOf.call(grid.children, c)); return; }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();          // handled — don't let the deck page as well
    if (e.key === "ArrowLeft" && c.previousElementSibling) grid.insertBefore(c, c.previousElementSibling);
    else if (e.key === "ArrowRight" && c.nextElementSibling) grid.insertBefore(c.nextElementSibling, c);
    else return;
    c.focus();
    afterMove();
  });

  // The deck's own key handler sits on document and would page through slides
  // behind the overlay, so keys are swallowed here while the light table is open.
  //
  // Not blindly, though: this runs in the CAPTURE phase, so calling
  // stopPropagation on an arrow key destined for a focused cell stopped the event
  // ever reaching the grid — the arrow-key nudge did nothing at all. Anything
  // aimed at the grid is left alone; the grid's own handler stops it bubbling on
  // to the deck once it has acted.
  document.addEventListener("keydown", function (e) {
    if (e.key === "l" || e.key === "L") {
      if (e.target.tagName === "INPUT") return;
      e.preventDefault(); e.stopPropagation();
      isOpen() ? exit() : enter();
      return;
    }
    if (!isOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); exit(); return; }
    if (grid.contains(e.target)) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === " " || e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);

  window.addEventListener("resize", function () { if (isOpen()) layout(); });

  // ── Saving ───────────────────────────────────────────────────────────────
  // The window writes to Supabase itself, using the session the app handed it
  // when it opened the window.
  //
  // It used to ask the opener to do the writing. That quietly depended on the
  // Investor Deck SCREEN still being mounted in the OS tab — navigate to another
  // finance screen, or reload the OS, and the listener was gone, so the save
  // vanished into a timeout. Nothing about reordering slides should care which
  // screen the OS happens to be showing.
  var CFG = window.__LT_CFG || {};
  var api = CFG.url + "/rest/v1/deck_slide_order";
  function headers(extra) {
    var h = { apikey: CFG.anonKey, Authorization: "Bearer " + CFG.token, "Content-Type": "application/json" };
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }
  function busy(on) { saveBtn.disabled = resetBtn.disabled = on; }

  // Best-effort: keep the OS's "custom order live" chip honest when that screen
  // happens to be open. Never blocks the save.
  function notify(o) {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage({ source: "tenplus-deck-window", type: "changed", order: o }, window.location.origin);
      }
    } catch (err) { /* opener navigated away */ }
  }

  function settle(res, onOk) {
    if (res.ok) { onOk(); busy(false); refreshButtons(); return; }
    return res.text().then(function (body) {
      say(res.status === 401 || res.status === 403
        ? "This deck window's sign-in has expired. Reopen the deck from Finance → Investor Deck."
        : "Save failed — " + res.status + (body ? " " + body.slice(0, 160) : ""), "bad");
      busy(false); refreshButtons();
    });
  }
  function failed(err) {
    say("Save failed — " + ((err && err.message) || "network error"), "bad");
    busy(false); refreshButtons();
  }
  function noSession() {
    say("This deck window has no sign-in. Reopen the deck from Finance → Investor Deck.", "bad");
  }

  saveBtn.addEventListener("click", function () {
    if (!CFG.token) return noSession();
    var next = order();
    busy(true); say("Saving…");
    fetch(api, {
      method: "POST",
      headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({ id: "live", slide_ids: next, updated_by: CFG.user || null, updated_at: new Date().toISOString() }),
    }).then(function (res) {
      return settle(res, function () {
        savedOrder = next;
        say("Saved. Every investor link opens in this order now — page numbers included.", "ok");
        notify(next);
      });
    }).catch(failed);
  });

  resetBtn.addEventListener("click", function () {
    if (!CFG.token) return noSession();
    busy(true); say("Resetting…");
    fetch(api + "?id=eq.live", { method: "DELETE", headers: headers({ Prefer: "return=minimal" }) })
      .then(function (res) {
        return settle(res, function () {
          savedOrder = null;
          // Put the slides back in the file's order, so what is on screen is what
          // investors get rather than the last drag left over.
          fileOrder.forEach(function (id) {
            var c = grid.querySelector('.cell[data-id="' + id + '"]');
            if (c) grid.appendChild(c);
          });
          renumber();
          layout();
          say("Reset to the deck file's order.", "ok");
          notify(null);
        });
      }).catch(failed);
  });

  refreshButtons();
})();
`;

const escapeAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const escapeText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildDeckWindowDoc(deckHtml, slideIds, cfg) {
  const doc = new DOMParser().parseFromString(deckHtml, "text/html");
  const stage = doc.getElementById("deck-scaler");
  if (!stage) throw new Error("The deck template has no #deck-scaler.");

  const sections = Array.from(stage.querySelectorAll(":scope > section"));
  const fileOrder = sections.map((s) => s.getAttribute("data-slide-id"));
  if (fileOrder.some((id) => !id)) throw new Error("The deck template has sections without data-slide-id.");

  const order = resolveOrder(slideIds, fileOrder);
  const byId = new Map(sections.map((s) => [s.getAttribute("data-slide-id"), s]));
  order.forEach((id, i) => {
    const sec = byId.get(id);
    const pad = String(i + 1).padStart(2, "0");
    sec.setAttribute("data-screen-label", pad);
    const no = sec.querySelector("[data-slide-no]");
    if (no) no.textContent = pad;
    stage.appendChild(sec);
  });

  const cells = order
    .map((id, i) => {
      const label = byId.get(id).getAttribute("data-label") || "";
      return `<div class="cell" draggable="true" tabindex="0" data-id="${escapeAttr(id)}">
  <div class="frame"><div class="fit"></div></div>
  <div class="meta"><b class="pos">${String(i + 1).padStart(2, "0")}</b><span>${escapeText(label)}</span></div>
</div>`;
    })
    .join("\n");

  const style = doc.createElement("style");
  style.textContent = OVERLAY_CSS;
  doc.body.appendChild(style);

  const overlay = doc.createElement("div");
  overlay.innerHTML = `<div id="lt-overlay">
  <div id="lt-bar">
    <span class="t">Light table</span>
    <span>Drag to reorder · click a slide to open it · L toggles</span>
    <span class="grow"></span>
    <span id="lt-status"></span>
    <button id="lt-save" class="primary">Order saved</button>
    <button id="lt-reset">Reset to file order</button>
  </div>
  <div id="lt-grid">${cells}</div>
</div>
<button id="lt-toggle">▦&nbsp;&nbsp;Light table</button>`;
  while (overlay.firstChild) doc.body.appendChild(overlay.firstChild);

  const script = doc.createElement("script");
  script.textContent =
    `window.__LT_FILE_ORDER = ${JSON.stringify(fileOrder)};\n` +
    `window.__LT_SAVED_ORDER = ${JSON.stringify(slideIds && slideIds.length ? order : null)};\n` +
    `window.__LT_CFG = ${JSON.stringify(cfg || {})};\n` +
    OVERLAY_JS;
  doc.body.appendChild(script);

  doc.title = "TenPlus — deck";
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
