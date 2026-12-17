import "dotenv/config";
import { createFalClient } from "@fal-ai/client";
import { createApp } from "./app.js";
const env = process.env;
const client = createFalClient({
  credentials: () => process.env.FAL_KEY || "",
});
const app = createApp(client, env);
const port = Number(env.PORT || 3001);
app.listen(port, env.HOST || "127.0.0.1", () =>
  console.log(`Frame API: http://127.0.0.1:${port}`),
);
