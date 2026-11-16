/**
 * loren — the `/space` of Loren Space (docs/PROJECT.md "Yapılacak 4"): gives this omp session a diagram space
 * (`~/spaces/<project>/<session id>.space`, made on first use), starts or finds `loren serve`, binds the
 * session as the space's agent, and opens the canvas in the browser (and on the DevDeck+ phone when installed).
 * The session gets a note naming the file, so "the space" means that diagram to the agent.
 */
import { basename } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import { Bridge } from "./bridge";
import { browserUrl, openBrowser, openOnPhone } from "./open";
import { Relay } from "./relay";
import { ensureServer } from "./server";
import { ensureSessionSpace, tildePath } from "./session-space";

const NOTE_TYPE = "loren-space";

export default function lorenExtension(pi: ExtensionAPI): void {
  const relay = new Relay();
  let active: Bridge | undefined;

  const bindBridge = (next: Bridge | undefined): void => {
    if (active === next) return;
    active?.bye();
    active = next;
    relay.bind(next);
  };

  pi.setLabel("Loren Space");

  pi.registerCommand("space", {
    description: "Open this session's diagram space in the browser (started on first use)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      try {
        if (ctx.agent.kind !== "main") {
          ctx.ui.notify("/space binds the session you are in, not a subagent", "warning");
          return;
        }
        const sessionId = ctx.sessionManager.getSessionId();
        if (!sessionId) {
          ctx.ui.notify("/space needs a session that has an id", "warning");
          return;
        }
        const cwd = ctx.cwd || process.cwd();
        const { file, created } = await ensureSessionSpace(cwd, sessionId);
        const info = await ensureServer();
        bindBridge(
          new Bridge(
            info,
            file,
            { sessionId, cwd, title: pi.getSessionName()?.trim() || basename(cwd) || "omp" },
            pi,
            (message) => ctx.ui.notify(`Loren space: ${message}`, "warning"),
          ),
        );
        active?.start();
        const url = browserUrl(info, file);
        const browser = openBrowser(url);
        const phone = await openOnPhone(file);
        const parts = [
          `${created ? "New space" : "Space"} ${tildePath(file)}`,
          browser ? "browser opened" : `browser did not open (open ${url} yourself)`,
        ];
        if (phone.sent) parts.push(phone.phones ? "phone notified" : "phone: none connected");
        ctx.ui.notify(parts.join(" · "), browser ? "info" : "warning");
        pi.sendMessage(
          {
            customType: NOTE_TYPE,
            content: `[Space ${tildePath(file)}] This session's diagram space; "the space" or "the diagram" means this file. Use the loren-space skill: \`loren show\` to read it, \`loren apply\` in small steps to change it (the canvas shows it live).`,
            display: true,
          },
          { deliverAs: "nextTurn" },
        );
      } catch (err) {
        ctx.ui.notify(`/space: ${err instanceof Error ? err.message : String(err)}`, "error");
      }
    },
  });

  pi.on("message_start", (event) => relay.messageStart(event));
  pi.on("message_update", (event) => relay.messageUpdate(event));
  pi.on("message_end", (event) => relay.messageEnd(event));
  pi.on("tool_call", (event) => relay.toolCall(event));
  pi.on("tool_execution_start", (event) => relay.toolStart(event));
  pi.on("tool_execution_end", (event) => relay.toolEnd(event));
  pi.on("tool_approval_requested", (event) => relay.approvalRequested(event));
  pi.on("tool_approval_resolved", (event) => relay.approvalResolved(event));
  pi.on("agent_start", () => relay.state("working"));
  pi.on("agent_end", () => relay.state(""));
  pi.on("session_switch", () => bindBridge(undefined));
  pi.on("session_shutdown", () => bindBridge(undefined));
}
