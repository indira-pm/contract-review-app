# Contract Review

A web app for reading a PDF contract and asking questions about it. It uses plain HTML, CSS and JavaScript, with no frameworks or build step.

## Key features

- **PDF preview** beside the chat, so you can read the contract while asking questions.
- **Contract Q&A** through an n8n workflow. Each answer shows its citations and reasoning when available.
- **Chat history** saved in Supabase and grouped by contract file name.
- **Download Responses** exports recent saved answers as `config.json`.
- **Feedback form** with a 1–5 rating and a comment, saved in Supabase.

## Run it locally

1. Download or clone the project:

   ```
   git clone https://github.com/indira-pm/contract-review-app.git
   ```

2. Open `index.html` in a modern browser (double-click it). There is nothing to install.
3. Click **Upload PDF**, then type a question and press **Send**.

You need an internet connection for answers, history and feedback.

## Connect your own services

- **n8n:** the app uses two webhooks. Set `INGEST_URL` and `CHAT_URL` at the top of `app.js`. The ingestion webhook receives the PDF once after upload (form field `data`); the chat webhook receives only the question (form field `message`) on each turn. A `/webhook-test/` address only works while n8n is listening for a test event; use the `/webhook/` address once the workflows are active.
- **Supabase:** set your project URL and **publishable (anon)** key in `supabase-config.js`. Never put a secret or service-role key there. The app expects:
  - a `feedback` table (`rating`, `feedback`, `name`, `email`, `created_at`) that the public key can only insert into;
  - a `chat_messages` table (`contract_name`, `question`, `response`, `citation` as `text[]`, `reasoning`, `created_at`) that the public key can insert into and read;
  - a `chat_contracts` view over `chat_messages` with `contract_name`, `question_count` and `last_message_at`.

## Privacy note

There is no login. Anyone who has the app's public key can read all saved chats, and the contract is sent to the n8n workflow with every question. Use sample contracts only.
