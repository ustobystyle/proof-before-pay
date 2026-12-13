import { ChatFollow } from "./chat-follow.js";
const status = document.querySelector("#assistant-status");
try {
  const { boot } = await import("./runtime/index.js");
  const siteBase = new URL("./", import.meta.url).href;
  const booted = await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
  ChatFollow.start(document.querySelector("#agent-app"));
  const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
  status.textContent = needsKey ? "Assistant needs your AI provider key (BYOK). Add it in AI model settings below. Judges use their own key; this site never pays for model usage." : "Assistant connected to this page.";
} catch (e) { status.textContent = "The assistant could not load. You can still run the demo directly."; console.error(e); }
