#!/usr/bin/env bun
// A module so top-level await is legal; run as a script by the tests.
import { appendFileSync } from "node:fs";

export {};
// A stand-in for `omp --mode rpc-ui` in tests (docs/PROJECT.md "Test ve doğrulama"; *ajan kararı*: `LOREN_OMP`).
// It speaks the JSONL protocol the server bridges: a ready frame, get_state, prompt → an echoed streamed answer,
// and, for a prompt containing "approve", one `extension_ui_request` confirm that waits for its response.
// Usage: LOREN_OMP=/path/to/e2e/fake-omp.ts bun test e2e
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const cwd = flag("--cwd") ?? process.cwd();
const resume = flag("--resume");
const sessionId = resume ?? process.env.FAKE_OMP_SESSION ?? `fake-${process.pid}`;
const sessionFile = `${cwd}/.fake-omp-session.jsonl`;

function write(frame: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(frame) + "\n");
}

const answers = new Map<string, () => void>();
let messages = 0;
let turns = Promise.resolve();

function echoTurn(message: string, id: string | undefined): void {
  turns = turns
    .then(async () => {
      const msgId = `m${++messages}`;
      const text = `echo: ${message}`;
      write({ type: "agent_start" });
      const words = text.split(" ");
      for (let i = 0; i < words.length; i += 3) {
        const delta = words.slice(i, i + 3).join(" ") + (i + 3 < words.length ? " " : "");
        write({
          type: "message_update",
          messageId: msgId,
          message: { role: "assistant", content: [] },
          assistantMessageEvent: { type: "text_delta", delta },
        });
      }
      write({ type: "message_end", messageId: msgId, message: { role: "assistant", content: [{ type: "text", text }] } });
      write({ type: "agent_end", messages: [], isTerminal: true, yielded: true });
      write({ type: "prompt_result", id, agentInvoked: true, status: "completed", sessionSettled: true });
      write({ type: "session_settled" });
    })
    .catch(() => {
      /* one bad turn must not stop the stand-in */
    });
}

function approval(message: string, id: string | undefined): void {
  turns = turns
    .then(async () => {
      const uiId = `ui_fake_${process.pid}`;
      const { promise: answered, resolve: onAnswer } = Promise.withResolvers<void>();
      answers.set(uiId, onAnswer);
      write({
        type: "extension_ui_request",
        id: uiId,
        method: "confirm",
        title: "Approve?",
        message: `Run this? ${message}`,
      });
      await answered;
      const msgId = `m${++messages}`;
      const text = `approved: ${message}`;
      write({ type: "agent_start" });
      write({
        type: "message_update",
        messageId: msgId,
        message: { role: "assistant", content: [] },
        assistantMessageEvent: { type: "text_delta", delta: text },
      });
      write({ type: "message_end", messageId: msgId, message: { role: "assistant", content: [{ type: "text", text }] } });
      write({ type: "agent_end", messages: [], isTerminal: true, yielded: true });
      write({ type: "prompt_result", id, agentInvoked: true, status: "completed", sessionSettled: true });
      write({ type: "session_settled" });
    })
    .catch(() => {
      /* as above */
    });
}

function handle(frame: Record<string, unknown>): void {
  const type = typeof frame.type === "string" ? frame.type : "";
  const id = typeof frame.id === "string" ? frame.id : undefined;
  switch (type) {
    case "get_state":
      write({
        type: "response",
        id,
        command: "get_state",
        success: true,
        data: { sessionId, sessionFile, isStreaming: false, messageCount: messages },
      });
      return;
    case "prompt": {
      const message = typeof frame.message === "string" ? frame.message : "";
      // what the canvas sent, for scenarios that check the `Desk:` messages (next to the session file)
      appendFileSync(`${cwd}/.fake-omp-messages.jsonl`, JSON.stringify({ message }) + "\n");
      write({ type: "response", id, command: "prompt", success: true, data: { agentInvoked: true } });
      if (message.toLowerCase().includes("approve")) approval(message, id);
      else echoTurn(message, id);
      return;
    }
    case "new_session":
      write({ type: "response", id, command: "new_session", success: true });
      write({ type: "notice", level: "info", message: "new conversation" });
      return;
    case "extension_ui_response": {
      if (!id) return;
      answers.get(id)?.();
      answers.delete(id);
      return;
    }
    case "set_ask_dialog":
      write({ type: "response", id, command: "set_ask_dialog", success: true });
      return;
    default:
      if (id) write({ type: "response", id, command: type || "unknown", success: true });
  }
}

write({
  type: "ready",
  protocolVersion: 1,
  supportedProtocolVersions: [1],
  maxFrameBytes: 1_048_576,
  maxReassembledFrameBytes: 67_108_864,
  supportsBashExcludeFromContext: false,
});

const decoder = new TextDecoder();
let buffer = "";
const reader = Bun.stdin.stream().getReader();
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  let nl: number;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let frame: unknown;
    try {
      frame = JSON.parse(line);
    } catch {
      write({ type: "error", error: "not JSON" });
      continue;
    }
    if (typeof frame !== "object" || frame === null) continue;
    // Parsed JSON boundary: the fake reads only `type`, `id` and string fields, guarded in handle().
    const obj = frame as Record<string, unknown>;
    handle(obj);
  }
}
await turns;
process.exit(0);
