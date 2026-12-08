(function () {
  "use strict";

  const TABLE = "chat_messages";
  const PAGE_SIZE = 1000; // Supabase returns at most this many rows per request by default
  const TIMEOUT_MS = 30000;

  const dialog = document.getElementById("downloadDialog");
  const status = document.getElementById("downloadStatus");
  const errorBox = document.getElementById("downloadError");
  const presets = dialog.querySelectorAll("[data-limit]");

  let total = 0;
  let request = null; // AbortController for the current Supabase call

  // ---------- Supabase ----------
  function supabaseFetch(query, options, signal) {
    return window.db.request(TABLE + "?" + query, Object.assign({ signal }, options));
  }

  async function countResponses(signal) {
    const res = await supabaseFetch(
      "select=question",
      { method: "HEAD", headers: { Prefer: "count=exact" } },
      signal
    );
    // Content-Range looks like "0-24/25", or "*/0" when the table is empty
    const count = Number.parseInt((res.headers.get("content-range") || "").split("/")[1], 10);
    if (Number.isNaN(count)) throw new Error("Supabase did not report how many responses are saved.");
    return count;
  }

  // Returns up to `wanted` rows, newest first
  async function fetchNewest(wanted, signal) {
    const rows = [];
    while (rows.length < wanted) {
      const query =
        "select=question,response,citation,reasoning&order=created_at.desc" +
        "&limit=" + Math.min(PAGE_SIZE, wanted - rows.length) +
        "&offset=" + rows.length;
      const res = await supabaseFetch(query, {}, signal);
      const page = await res.json();
      if (!Array.isArray(page)) throw new Error("Supabase returned an unexpected response.");
      if (!page.length) break;
      rows.push(...page);
    }
    return rows;
  }

  // ---------- Export ----------
  // The column may hold a JSON array, a JSON string, plain text or null
  function toCitationList(value) {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== "string" || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch (err) {
      // plain text: keep it as a single citation
    }
    return [value];
  }

  // Only these four fields are exported, so id and created_at never are
  function toExport(row) {
    return {
      question: row.question ?? "",
      response: row.response ?? "",
      citation: toCitationList(row.citation),
      reasoning: row.reasoning ?? "",
    };
  }

  function saveFile(data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "config.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---------- Dialog ----------
  function showError(text) {
    errorBox.textContent = text;
    errorBox.hidden = !text;
  }

  function enablePresets(enabled) {
    presets.forEach((btn) => {
      const limit = btn.dataset.limit;
      const tooLarge = limit !== "all" && Number(limit) > total;
      btn.disabled = !enabled || total === 0 || tooLarge;
    });
  }

  function plural(n) {
    return n + (n === 1 ? " saved response" : " saved responses");
  }

  // Runs one Supabase task, handling cancellation, timeout and errors
  async function run(message, task) {
    if (request) request.abort();
    const controller = new AbortController();
    request = controller;
    const timer = setTimeout(() => controller.abort("timeout"), TIMEOUT_MS);

    showError("");
    status.textContent = message;
    enablePresets(false);

    try {
      await task(controller.signal);
    } catch (err) {
      // A closed or replaced dialog needs no message
      if (request !== controller) return;
      let reason = err.message;
      if (controller.signal.reason === "timeout") reason = "Supabase took too long to reply. Please try again.";
      else if (err instanceof TypeError) reason = "Could not reach Supabase. Check your connection and project URL.";
      showError(reason + " No file was downloaded.");
      status.textContent = total ? plural(total) + "." : "";
    } finally {
      clearTimeout(timer);
      if (request === controller) {
        request = null;
        enablePresets(true);
      }
    }
  }

  function loadCount() {
    total = 0;
    return run("Checking saved responses…", async (signal) => {
      const count = await countResponses(signal);
      signal.throwIfAborted();
      total = count;
      status.textContent = count
        ? plural(count) + "."
        : "There are no saved responses to download yet.";
    });
  }

  function download(limit) {
    const wanted = limit === "all" ? Infinity : Number(limit);
    return run("Preparing your download…", async (signal) => {
      const rows = await fetchNewest(wanted, signal);
      signal.throwIfAborted();
      if (!rows.length) {
        total = 0;
        status.textContent = "There are no saved responses to download yet.";
        return;
      }
      // Fetched newest first; the file lists them in the order they were asked
      saveFile(rows.reverse().map(toExport));
      status.textContent = "Downloaded " + rows.length + (rows.length === 1 ? " response" : " responses") + " as config.json.";
    });
  }

  document.getElementById("downloadBtn").addEventListener("click", () => {
    dialog.showModal();
    loadCount();
  });
  document.getElementById("downloadClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (request) request.abort();
    request = null;
  });
  presets.forEach((btn) => btn.addEventListener("click", () => download(btn.dataset.limit)));
})();
