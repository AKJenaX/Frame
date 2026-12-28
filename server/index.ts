import "dotenv/config";
import { createFalClient } from "@fal-ai/client";
import {
  persistentSubmissionReceipts,
  SubmissionReceipts,
} from "./submission-receipts.js";
import { createApp } from "./app.js";
const env = process.env;
const client = createFalClient({
  credentials: () => process.env.FAL_KEY || "",
});
let receipts: SubmissionReceipts;
try {
  receipts = persistentSubmissionReceipts(env);
} catch {
  console.error(
    "Frame submission receipt storage could not open. New submissions are disabled.",
  );
  receipts = new SubmissionReceipts(null);
}
const app = createApp(client, env, undefined, receipts);
const port = Number(env.PORT || 3001);
app.listen(port, env.HOST || "127.0.0.1", () =>
  console.log(`Frame API: http://127.0.0.1:${port}`),
);
