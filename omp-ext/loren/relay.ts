/**
 * Turns this session's omp events into the conversation the browser chat draws (src/protocol.ts `ChatEvent`):
 * user turns, streamed assistant text, finished messages, tool runs and working/idle. Typed in the terminal is
 * forwarded too, so the canvas shows the same conversation the space has. A tool approval cannot be answered through
 * omp's extension API (the events are observability only, omp://extensions.md "Tool lifecycle"), so a pending
 * approval becomes a card without buttons; the terminal's answer closes it (`tool_approval_resolved` → `ui_done`).
 */
import type {
  MessageEndEvent,
  MessageStartEvent,
  MessageUpdateEvent,
  ToolApprovalRequestedEvent,
  ToolApprovalResolvedEvent,
  ToolCallEvent,
  ToolExecutionEndEvent,
  ToolExecutionStartEvent,
} from "@oh-my-pi/pi-coding-agent";
import type { ChatEvent } from "../../src/protocol";
import type { Bridge } from "./bridge";

/** Arguments that say what a call touches, for the approval card's one line. */
const SUMMARY_KEYS = ["path", "file_path", "command", "pattern", "query", "url", "cmd"];

/** A one-line hint of what a call will do, from its arguments. */
function callSummary(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  // Model tool arguments are a plain JSON object; the event types only narrow the built-in tools.
  const args: Record<string, unknown> = input as Record<string, unknown>;
  for (const key of SUMMARY_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return `${key}: ${value.trim().slice(0, 100)}`;
  }
  return undefined;
}

/** The approval card's id for a tool call: the notice and its closing `ui_done` share it. */
function approvalId(toolCallId: string): string {
  return `approval:${toolCallId}`;
}

/** The text blocks of a user or assistant message, joined; non-text blocks (images, tool calls) are left out. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: unknown) => {
      const b = block as { type?: unknown; text?: unknown };
      return b?.type === "text" && typeof b.text === "string" ? b.text : "";
    })
    .join("");
}

/** A one-line hint of what a finished tool did, for the chat row. */
function toolSummary(result: unknown): string | undefined {
  const content = (result as { content?: unknown } | undefined)?.content;
  const one = textOf(content).replace(/\s+/g, " ").trim();
  return one ? one.slice(0, 140) : undefined;
}

export class Relay {
  #bridge: Bridge | undefined;
  /** The assistant message being streamed; deltas and its final text share this id. */
  #messageId: string | undefined;
  /** What each running tool call is doing, for the approval card that may open before its row runs. */
  #calls = new Map<string, { tool: string; summary?: string }>();
  #seq = 0;

  bind(bridge: Bridge | undefined): void {
    this.#bridge = bridge;
    this.#messageId = undefined;
    this.#calls.clear();
  }

  messageStart(event: MessageStartEvent): void {
    if (event.message.role !== "assistant") return;
    this.#messageId = `m${++this.#seq}`;
  }

  messageUpdate(event: MessageUpdateEvent): void {
    const delta = event.assistantMessageEvent;
    if (delta.type !== "text_delta" || !delta.delta) return;
    const id = (this.#messageId ??= `m${++this.#seq}`);
    this.#send({ kind: "delta", id, text: delta.delta });
  }

  messageEnd(event: MessageEndEvent): void {
    const message = event.message;
    if (message.role === "user") {
      if (message.synthetic) return;
      const text = textOf(message.content);
      if (text) this.#send({ kind: "user", text });
      return;
    }
    if (message.role !== "assistant") return;
    const id = this.#messageId ?? `m${++this.#seq}`;
    this.#messageId = undefined;
    const text = textOf(message.content);
    if (text.trim()) this.#send({ kind: "message", id, text });
  }

  toolStart(event: ToolExecutionStartEvent): void {
    this.#send({ kind: "tool", id: event.toolCallId, name: event.toolName, status: "start" });
  }

  toolEnd(event: ToolExecutionEndEvent): void {
    const summary = toolSummary(event.result);
    this.#send({
      kind: "tool",
      id: event.toolCallId,
      name: event.toolName,
      status: event.isError ? "error" : "end",
      ...(summary ? { summary } : {}),
    });
    this.#calls.delete(event.toolCallId);
  }

  /** A model call's arguments, before the approval gate: the card can name the file or command being asked for. */
  toolCall(event: ToolCallEvent): void {
    // A call another extension blocks never reaches `tool_approval_resolved` or `tool_execution_end`: keep the map small.
    if (this.#calls.size >= 32) {
      const oldest = this.#calls.keys().next();
      if (!oldest.done) this.#calls.delete(oldest.value);
    }
    this.#calls.set(event.toolCallId, { tool: event.toolName, summary: callSummary(event.input) });
  }

  /** omp wants the terminal's permission: a card without buttons, closed by the terminal's answer. */
  approvalRequested(event: ToolApprovalRequestedEvent): void {
    const call = this.#calls.get(event.toolCallId);
    this.#calls.delete(event.toolCallId);
    const tool = call?.tool ?? event.toolName;
    const line = `Waiting for approval in the terminal: ${tool}${call?.summary ? ` ${call.summary}` : ""}`;
    this.#send({
      kind: "ui_request",
      request: {
        id: approvalId(event.toolCallId),
        method: "confirm",
        title: "Approval needed",
        message: event.reason ? `${line}\n${event.reason}` : line,
        readonly: true,
      },
    });
  }

  /** The terminal approved or denied (or the call was aborted): the notice goes. */
  approvalResolved(event: ToolApprovalResolvedEvent): void {
    this.#calls.delete(event.toolCallId);
    this.#send({ kind: "ui_done", id: approvalId(event.toolCallId) });
  }

  state(state: "" | "working"): void {
    this.#send({ kind: "state", state });
  }

  #send(ev: ChatEvent): void {
    this.#bridge?.event(ev);
  }
}
