import { runtimeConfig } from "./config/runtime.js";
import { createApp } from "./app.js";

const app = createApp();
app.listen(runtimeConfig.PORT, "0.0.0.0", () => {
  console.info(
    JSON.stringify({ event: "server_started", port: runtimeConfig.PORT }),
  );
});
