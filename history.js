(function () {
  "use strict";

  const MESSAGE_LIMIT = 200; // latest messages loaded per contract
  const CONTRACT_LIMIT = 200;
  const TIMEOUT_MS = 30000;

  const dialog = document.getElementById("historyDialog");
  const title = document.getElementById("historyTitle");
  const subtitle = document.getElementById("historySubtitle");
  const backBtn = document.getElementById("historyBack");
  const body = document.getElementById("historyBody");

  let view = 0; // bumps on every view change so late replies are ignored

  // ---------- Data ----------
  async function query(path) {
    await window.db.saved();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await window.db.request(path, { signal: controller.signal });
      const rows = await res.json();
      if (!Array.isArray(rows)) throw new Error("Supabase returned an unexpected response.");
      return rows;
    } finally {
      clearTimeout(timer);
    }
  }

  function loadContracts() {
    return query(
      "chat_contracts?select=contract_name,question_count,last_message_at" +
        "&order=last_message_at.desc&limit=" + CONTRACT_LIMIT
    );
  }

  // The latest messages for one contract, returned oldest first
  async function load(contractName) {
    const rows = await query(
      "chat_messages?select=question,response,citation,reasoning" +
        "&contract_name=eq." + encodeURIComponent(contractName) +
        "&order=created_at.desc&limit=" + MESSAGE_LIMIT
    );
    return rows.reverse();
  }

  // Each saved row becomes a question bubble and an answer bubble
  function render(rows) {
    return rows.flatMap((row) => [
      window.chatUI.buildMessage("user", row.question),
      window.chatUI.buildAnswer({
        response: row.response,
        citation: row.citation || [],
        reasoning: row.reasoning || "",
      }),
    ]);
  }

  window.chatHistory = { load, render };

  // ---------- View ----------
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function showLoading() {
    const box = element("div", "skeletons");
    box.setAttribute("role", "status");
    box.setAttribute("aria-label", "Loading chat history");
    for (let i = 0; i < 3; i++) box.appendChild(element("div", "skeleton"));
    body.replaceChildren(box);
  }

  function showEmpty() {
    body.replaceChildren(element("p", "history-note", "No chat history yet"));
  }

  function showFailure(retry) {
    const box = element("div", "history-note");
    box.setAttribute("role", "alert");
    const button = element("button", "btn btn-secondary", "Retry");
    button.type = "button";
    button.addEventListener("click", retry);
    box.append(element("p", "", "We couldn't load your chat history. Check your connection and try again."), button);
    body.replaceChildren(box);
  }

  // Shows loading, then the result, the empty state or an error with retry
  async function show(fetchRows, draw) {
    const current = ++view;
    showLoading();
    try {
      const rows = await fetchRows();
      if (current !== view) return;
      if (rows.length) draw(rows);
      else showEmpty();
    } catch (err) {
      if (current !== view) return;
      console.warn("Chat history was not loaded:", err.message);
      showFailure(() => show(fetchRows, draw));
    }
  }

  function showList() {
    title.textContent = "Chat history";
    subtitle.textContent = "Saved conversations by contract";
    backBtn.hidden = true;
    show(loadContracts, (contracts) => {
      const list = element("ul", "history-list");
      contracts.forEach((contract) => {
        const count = Number(contract.question_count);
        const button = element("button", "history-item");
        button.type = "button";
        button.append(
          element("span", "history-name", contract.contract_name),
          element(
            "span",
            "history-meta",
            count + (count === 1 ? " question" : " questions") + " · " +
              new Date(contract.last_message_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })
          )
        );
        button.addEventListener("click", () => showConversation(contract.contract_name, count));
        const item = document.createElement("li");
        item.appendChild(button);
        list.appendChild(item);
      });
      body.replaceChildren(list);
      body.scrollTop = 0;
    });
  }

  function showConversation(name, count) {
    title.textContent = name;
    subtitle.textContent = count > MESSAGE_LIMIT
      ? "Latest " + MESSAGE_LIMIT + " of " + count + " questions"
      : "Saved conversation";
    backBtn.hidden = false;
    backBtn.focus();
    show(() => load(name), (rows) => {
      const conversation = element("div", "messages");
      conversation.append(...render(rows));
      body.replaceChildren(conversation);
      body.scrollTop = 0;
    });
  }

  document.getElementById("historyBtn").addEventListener("click", () => {
    dialog.showModal();
    showList();
  });
  backBtn.addEventListener("click", showList);
  document.getElementById("historyClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => view++);
})();
