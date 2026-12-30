(function () {
  "use strict";

  // These are the active "/webhook/" URLs, which need the workflows switched on in n8n.
  // A "/webhook-test/" URL only answers while the workflow is listening for a test event.
  // The contract is sent once to INGEST_URL; each chat turn sends only the message.
  const INGEST_URL = "https://iptest.app.n8n.cloud/webhook/44aaebcb-9891-4569-b83c-041bb6a4cdfe";
  const CHAT_URL = "https://iptest.app.n8n.cloud/webhook/d644f043-5b8f-44eb-8df0-195975abe7a4";
  const TIMEOUT_MS = 120000;

  // ---------- Contract upload ----------
  const uploadBtn = document.getElementById("uploadBtn");
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const uploadError = document.getElementById("uploadError");
  const pdfViewer = document.getElementById("pdfViewer");
  const fileName = document.getElementById("fileName");
  const fileMeta = document.getElementById("fileMeta");
  const removeFile = document.getElementById("removeFile");

  let currentUrl = null;
  let currentFile = null;
  let pendingRequest = null; // AbortController while waiting for the chat webhook
  let ingestRequest = null; // AbortController while the contract is being indexed
  let indexed = false; // true once the current contract has been indexed
  let chatContract = null; // contract whose conversation the chat is showing

  // File name without its extension, used to group saved chats
  function contractName(file) {
    return ((file && file.name) || "").replace(/\.[^./\\]*$/, "").trim() || "Untitled contract";
  }

  function isPdf(file) {
    return file && (file.type === "application/pdf" || /\.pdf$/i.test(file.name));
  }

  function formatSize(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function showError(text) {
    uploadError.textContent = text;
    uploadError.hidden = !text;
  }

  function loadFile(file) {
    if (!isPdf(file)) {
      showError("Please choose a PDF file.");
      return;
    }
    showError("");
    cancelPendingRequest();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(file);
    currentFile = file;

    pdfViewer.src = currentUrl;
    pdfViewer.hidden = false;
    dropzone.hidden = true;
    removeFile.hidden = false;
    uploadBtn.textContent = "Replace PDF";
    fileName.textContent = file.name;
    fileName.title = file.name;
    fileMeta.textContent = "PDF · " + formatSize(file.size);

    // A different contract gets its own conversation, with its saved messages
    const name = contractName(file);
    const isNewConversation = name !== chatContract;
    if (isNewConversation) {
      chatContract = name;
      messages.replaceChildren();
    }

    ingestContract(file);
    if (isNewConversation) restoreHistory(name);
  }

  // Sends the PDF once, right after upload. Chat stays locked until this succeeds.
  async function ingestContract(file) {
    const controller = new AbortController();
    ingestRequest = controller;
    indexed = false;
    setBusy(pendingRequest !== null);
    const status = addMessage("assistant", "Indexing contract…", "typing");
    const timer = setTimeout(() => controller.abort("timeout"), TIMEOUT_MS);

    try {
      const form = new FormData();
      form.append("data", file, file.name);
      const res = await fetch(INGEST_URL, { method: "POST", body: form, signal: controller.signal });
      if (!res.ok) {
        throw new Error("The contract could not be indexed (HTTP " + res.status + "). Please upload it again.");
      }
      controller.signal.throwIfAborted();
      indexed = true;
      status.replaceWith(buildMessage("assistant", file.name + " is ready. What would you like to check?"));
    } catch (err) {
      status.remove();
      // A newer upload or a removed file already took over
      if (controller.signal.reason === "contract-changed") return;
      let reason = err.message;
      if (controller.signal.reason === "timeout") {
        reason = "Indexing the contract took too long. Please upload it again.";
      } else if (err instanceof TypeError) {
        reason = "Could not reach the review service to index the contract. Please upload it again.";
      }
      addMessage("assistant", reason, "error");
    } finally {
      clearTimeout(timer);
      if (ingestRequest === controller) {
        ingestRequest = null;
        setBusy(pendingRequest !== null);
      }
    }
  }

  // Puts earlier questions above whatever is already in the chat
  async function restoreHistory(name) {
    const first = messages.firstChild;
    const loading = buildMessage("assistant", "Loading earlier messages…", "typing");
    messages.insertBefore(loading, first);
    try {
      const rows = await window.chatHistory.load(name);
      if (chatContract !== name || !loading.isConnected) return;
      loading.replaceWith(...window.chatHistory.render(rows));
      messages.scrollTop = messages.scrollHeight;
    } catch (err) {
      console.warn("Earlier messages were not loaded:", err.message);
      loading.remove();
      if (chatContract === name) chatContract = null; // try again on the next upload
    }
  }

  function clearFile() {
    cancelPendingRequest();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    currentFile = null;
    indexed = false;
    setBusy(pendingRequest !== null);
    showError("");
    pdfViewer.removeAttribute("src");
    pdfViewer.hidden = true;
    dropzone.hidden = false;
    removeFile.hidden = true;
    uploadBtn.textContent = "Upload PDF";
    fileName.textContent = "Contract";
    fileName.removeAttribute("title");
    fileMeta.textContent = "No file uploaded";
  }

  uploadBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) loadFile(fileInput.files[0]);
    // Reset so choosing the same file again still triggers "change"
    fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    })
  );
  ["dragleave", "drop"].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
    })
  );
  dropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer.files[0];
    if (file) loadFile(file);
  });

  // Stop the browser from opening a PDF dropped outside the drop zone
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());

  removeFile.addEventListener("click", clearFile);

  // ---------- Chat ----------
  const messages = document.getElementById("messages");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");
  const sendBtn = document.getElementById("sendBtn");
  const chips = document.querySelectorAll(".chip");

  function buildMessage(role, text, extraClass) {
    const row = document.createElement("div");
    row.className = "message " + role + (extraClass ? " " + extraClass : "");
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    row.appendChild(bubble);
    return row;
  }

  function addMessage(role, text, extraClass) {
    const row = buildMessage(role, text, extraClass);
    messages.appendChild(row);
    messages.scrollTop = messages.scrollHeight;
    return row;
  }

  // A contract is loaded but not indexed yet (or indexing failed)
  function chatLocked() {
    return currentFile !== null && !indexed;
  }

  function setBusy(busy) {
    const off = busy || chatLocked();
    sendBtn.disabled = off || chatInput.value.trim() === "";
    chips.forEach((chip) => (chip.disabled = off));
    chatInput.disabled = chatLocked();
  }

  function cancelPendingRequest() {
    if (pendingRequest) pendingRequest.abort("contract-changed");
    if (ingestRequest) ingestRequest.abort("contract-changed");
  }

  function isValidAnswer(data) {
    return (
      data !== null &&
      typeof data === "object" &&
      typeof data.response === "string" &&
      Array.isArray(data.citation) &&
      data.citation.every((item) => typeof item === "string") &&
      typeof data.reasoning === "string"
    );
  }

  function addSection(parent, className, title, content) {
    const section = document.createElement("div");
    section.className = className;
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.append(heading, content);
    parent.appendChild(section);
  }

  // All webhook and saved text goes in through textContent, never as HTML
  function buildAnswer(data) {
    const row = buildMessage("assistant", "");
    const bubble = row.firstChild;

    const answer = document.createElement("p");
    answer.className = "answer";
    answer.textContent = data.response;
    bubble.appendChild(answer);

    if (data.citation.length) {
      const list = document.createElement("ul");
      data.citation.forEach((text) => {
        const item = document.createElement("li");
        item.textContent = text;
        list.appendChild(item);
      });
      addSection(bubble, "citations", "Citations", list);
    }

    if (data.reasoning) {
      const reasoning = document.createElement("p");
      reasoning.textContent = data.reasoning;
      addSection(bubble, "reasoning", "Reasoning", reasoning);
    }
    return row;
  }

  // The history view renders with the same components as the live chat
  window.chatUI = { buildMessage, buildAnswer };

  function addAnswer(data) {
    const row = buildAnswer(data);
    messages.appendChild(row);

    // Show the start of a long answer rather than its end
    messages.scrollTop += row.getBoundingClientRect().top - messages.getBoundingClientRect().top - 20;
  }

  async function askWebhook(message, signal) {
    const form = new FormData();
    form.append("message", message);

    // No Content-Type header: the browser adds the multipart boundary itself
    const res = await fetch(CHAT_URL, { method: "POST", body: form, signal });
    if (!res.ok) {
      throw new Error("The review service returned an error (HTTP " + res.status + ").");
    }

    const data = await res.json().catch((err) => {
      if (signal.aborted) throw err;
      throw new Error("The review service did not return valid JSON.");
    });
    if (!isValidAnswer(data)) {
      throw new Error("The review service returned an unexpected response format.");
    }
    return data;
  }

  async function sendQuestion(text) {
    addMessage("user", text);

    const controller = new AbortController();
    pendingRequest = controller;
    setBusy(true);
    const typing = addMessage("assistant", "Reviewing the contract…", "typing");
    const timer = setTimeout(() => controller.abort("timeout"), TIMEOUT_MS);

    const askedAbout = contractName(currentFile);

    try {
      const data = await askWebhook(text, controller.signal);
      // The contract may have changed while the reply was arriving
      controller.signal.throwIfAborted();
      typing.remove();
      addAnswer(data);
      window.db.saveChat(askedAbout, text, data); // not awaited
    } catch (err) {
      typing.remove();
      let reason = err.message;
      if (controller.signal.reason === "contract-changed") {
        reason = "Request cancelled because the contract changed.";
      } else if (controller.signal.reason === "timeout") {
        reason = "The review service took too long to reply. Please try again.";
      } else if (err instanceof TypeError) {
        reason = "Could not reach the review service. Check your connection and try again.";
      }
      // Don't post into a different contract's conversation
      if (contractName(currentFile || { name: askedAbout }) === askedAbout) {
        addMessage("assistant", reason, "error");
      }
    } finally {
      clearTimeout(timer);
      pendingRequest = null;
      setBusy(false);
    }
  }

  // Returns true if the question was sent
  function submitQuestion(text) {
    if (!text || pendingRequest) return false;
    if (!currentFile) {
      showError("Upload a PDF contract before sending a question.");
      return false;
    }
    if (chatLocked()) return false; // still indexing, or indexing failed
    sendQuestion(text);
    return true;
  }

  function autoResize() {
    chatInput.style.height = "auto";
    // +2 accounts for the 1px top/bottom border (box-sizing: border-box)
    chatInput.style.height = chatInput.value ? chatInput.scrollHeight + 2 + "px" : "";
  }

  chatInput.addEventListener("input", () => {
    setBusy(pendingRequest !== null);
    autoResize();
  });

  // Enter sends, Shift+Enter adds a new line
  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    // Keep the typed text if it could not be sent
    if (!submitQuestion(chatInput.value.trim())) return;

    chatInput.value = "";
    setBusy(true);
    autoResize();
  });

  chips.forEach((chip) =>
    chip.addEventListener("click", () => submitQuestion(chip.textContent))
  );
})();
