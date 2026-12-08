// Small shared client for the Supabase REST API (no library, no build step)
(function () {
  "use strict";

  function isSecretKey(key) {
    if (key.startsWith("sb_secret_")) return true;
    try {
      const payload = key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(payload)).role === "service_role";
    } catch (err) {
      return false; // not a JWT, e.g. a publishable key
    }
  }

  // path is "table?query". options: method, headers, body, keepalive, signal
  async function request(path, options = {}) {
    const config = window.SUPABASE_CONFIG || {};
    const url = (config.url || "").trim().replace(/\/+$/, "");
    const key = (config.anonKey || "").trim();

    if (!url || !key) {
      throw new Error("Supabase is not set up. Add your project URL and publishable key to supabase-config.js.");
    }
    if (isSecretKey(key)) {
      throw new Error("supabase-config.js contains a secret key. Replace it with the publishable or anon key.");
    }

    const headers = Object.assign({ apikey: key }, options.headers);
    // Legacy anon keys are JWTs and are also sent as a bearer token
    if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;

    const res = await fetch(url + "/rest/v1/" + path, {
      method: options.method || "GET",
      headers,
      body: options.body,
      keepalive: options.keepalive,
      signal: options.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error("Supabase returned an error (HTTP " + res.status + ").");
    }
    return res;
  }

  // Insert one row without reading it back (feedback has no public SELECT)
  function insert(table, row, signal) {
    const body = JSON.stringify(row);
    return request(table, {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body,
      // Lets a save finish if the page is closed; browsers cap this at 64 KB
      keepalive: new Blob([body]).size < 60000,
      signal,
    });
  }

  // ---------- Chat messages ----------
  let pendingSaves = Promise.resolve();

  // Fire and forget: a failed save is only logged and never reaches the chat
  function saveChat(contractName, question, answer) {
    const save = insert("chat_messages", {
      contract_name: contractName,
      question,
      response: answer.response,
      citation: answer.citation.length ? answer.citation : null,
      reasoning: answer.reasoning || null,
    }).catch((err) => console.warn("Chat message was not saved:", err.message));
    pendingSaves = Promise.all([pendingSaves, save]);
  }

  window.db = {
    request,
    insert,
    saveChat,
    // Resolves once earlier saves have finished, so history reads include them
    saved: () => pendingSaves,
  };
})();
