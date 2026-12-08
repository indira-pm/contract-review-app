(function () {
  "use strict";

  const TIMEOUT_MS = 30000;
  const SUBMIT_LABEL = "Submit feedback";

  // Resolves once Supabase has stored the row, throws on any failure
  async function submitFeedback(feedback) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      await window.db.insert("feedback", feedback, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  const dialog = document.getElementById("feedbackDialog");
  const form = document.getElementById("feedbackForm");
  const fields = document.getElementById("feedbackFields");
  const formError = document.getElementById("feedbackError");
  const success = document.getElementById("feedbackSuccess");
  const submitBtn = document.getElementById("feedbackSubmit");
  const cancelBtn = document.getElementById("feedbackCancel");
  const rating = form.querySelector(".rating");
  const comment = document.getElementById("feedbackComment");
  const email = document.getElementById("feedbackEmail");

  let submitting = false;

  // Each rule returns an error message, or "" when the field is valid
  const rules = [
    {
      control: form.querySelector('input[name="rating"]'),
      error: document.getElementById("ratingError"),
      check: () => (form.elements.rating.value ? "" : "Choose a rating from 1 to 5."),
      mark: (invalid) => rating.classList.toggle("invalid", invalid),
    },
    {
      control: comment,
      error: document.getElementById("commentError"),
      check: () => (comment.value.trim() ? "" : "Enter your feedback."),
    },
    {
      control: email,
      error: document.getElementById("emailError"),
      check: () =>
        !email.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())
          ? ""
          : "Enter a valid email address, or leave it empty.",
    },
  ];

  function showFieldError(rule, message) {
    rule.error.textContent = message;
    rule.error.hidden = !message;
    if (rule.mark) rule.mark(Boolean(message));
    else rule.control.setAttribute("aria-invalid", String(Boolean(message)));
  }

  function validate() {
    let firstInvalid = null;
    rules.forEach((rule) => {
      const message = rule.check();
      showFieldError(rule, message);
      if (message && !firstInvalid) firstInvalid = rule.control;
    });
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  }

  function setSubmitting(busy) {
    submitting = busy;
    fields.disabled = busy;
    submitBtn.disabled = busy;
    submitBtn.classList.toggle("loading", busy);
    submitBtn.textContent = busy ? "Submitting…" : SUBMIT_LABEL;
    form.setAttribute("aria-busy", String(busy));
  }

  function resetForm() {
    form.reset();
    rules.forEach((rule) => showFieldError(rule, ""));
    formError.hidden = true;
    success.hidden = true;
    form.hidden = false;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    // Ignore repeats while sending, and after this entry was already accepted
    if (submitting || !success.hidden) return;
    formError.hidden = true;
    if (!validate()) return;

    // Read the values before the fields are disabled
    const feedback = {
      rating: Number(form.elements.rating.value),
      feedback: comment.value.trim(),
      name: form.elements.name.value.trim() || null,
      email: email.value.trim() || null,
    };

    setSubmitting(true);
    try {
      await submitFeedback(feedback);
      form.hidden = true;
      success.hidden = false;
      if (dialog.open) document.getElementById("feedbackDone").focus();
    } catch (err) {
      formError.textContent = "Your feedback could not be submitted. Please try again.";
      formError.hidden = false;
      dialog.scrollTop = 0;
    } finally {
      setSubmitting(false);
    }
  });

  // Clear a field's error as soon as it is corrected
  ["input", "change"].forEach((type) =>
    form.addEventListener(type, () =>
      rules.forEach((rule) => {
        if (!rule.error.hidden && !rule.check()) showFieldError(rule, "");
      })
    )
  );

  document.getElementById("feedbackBtn").addEventListener("click", () => dialog.showModal());

  // Closing keeps an unsent draft; after a success the form starts fresh
  dialog.addEventListener("close", () => {
    if (!success.hidden) resetForm();
  });

  [document.getElementById("feedbackClose"), cancelBtn, document.getElementById("feedbackDone")]
    .forEach((btn) => btn.addEventListener("click", () => dialog.close()));
})();
