import "dotenv/config";
import { createFalClient } from "@fal-ai/client";
import {
  persistentSubmissionReceipts,
  SubmissionReceipts,
  type ReceiptStore,
} from "./submission-receipts.js";
import { PostgresReceipts, receiptPoolConfig } from "./postgres-receipts.js";
import { createApp } from "./app.js";
const env = process.env;
const client = createFalClient({
  credentials: () => process.env.FAL_KEY || "",
});
let receipts: ReceiptStore;
try {
  receipts = env.FRAME_RECEIPTS_DATABASE_URL !== undefined
    ? await PostgresReceipts.open(receiptPoolConfig(env.FRAME_RECEIPTS_DATABASE_URL.trim()))
    : persistentSubmissionReceipts(env);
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
