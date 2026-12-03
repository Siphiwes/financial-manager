/* PocketLedger — the money coach pop-up: a launcher on every screen, a panel
 * that holds the conversation, and the thread fragment htmx swaps in. */

import { html } from "../../lib/html";
import { icon } from "./layout";
import { PROMPTS, type ChatMessage } from "../models/advisor";

/** **bold** inside a line, kept escaped. */
const inline = (line: string) =>
  line.split("**").map((part, i) => (i % 2 ? html`<strong>${part}</strong>` : html`${part}`));

/** A reply as paragraphs and bullets — nothing else is trusted. */
const body = (text: string) => {
  const blocks: { kind: "p" | "li"; text: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^[-*•]\s+(.*)$/);
    blocks.push(m ? { kind: "li", text: m[1] } : { kind: "p", text: line });
  }
  const out: ReturnType<typeof html>[] = [];
  let i = 0;
  while (i < blocks.length) {
    if (blocks[i].kind === "li") {
      const items: ReturnType<typeof html>[] = [];
      while (i < blocks.length && blocks[i].kind === "li") {
        items.push(html`<li>${inline(blocks[i].text)}</li>`);
        i++;
      }
      out.push(html`<ul class="ai-list">${items}</ul>`);
    } else {
      out.push(html`<p>${inline(blocks[i].text)}</p>`);
      i++;
    }
  }
  return out;
};

const bubble = (m: ChatMessage) =>
  m.role === "user"
    ? html`<div class="flex justify-end"><div class="ai-bubble ai-bubble-me">${m.body}</div></div>`
    : html`<div class="flex gap-2">
        <span class="ai-avatar" aria-hidden="true">${icon("sparkles", "icon h-3.5 w-3.5")}</span>
        <div class="ai-bubble ai-bubble-ai">${body(m.body)}</div>
      </div>`;

const chips = (items: string[]) => html`
  <div class="flex flex-col gap-2 pt-1">
    ${items.map((p) => html`
      <button type="button" class="ai-chip" data-ai-ask="${p}">
        ${icon("corner-down-right", "icon h-3.5 w-3.5 shrink-0 text-accent-text")}<span>${p}</span>
      </button>`)}
  </div>`;

const greeting = html`
  <div class="flex gap-2">
    <span class="ai-avatar" aria-hidden="true">${icon("sparkles", "icon h-3.5 w-3.5")}</span>
    <div class="ai-bubble ai-bubble-ai">
      <p>I read your ledger before every answer — this month's income and expenses, your budgets, cards, loans, goals and statement imports.</p>
      <p>Ask me where the money went, what to cut, or how to get ahead.</p>
    </div>
  </div>`;

/** The thread: greeting on a cold start, then every turn, then a nudge. */
export const aiThread = (messages: ChatMessage[], live: boolean) => html`
  ${messages.length ? "" : greeting}
  ${messages.map(bubble)}
  ${chips(messages.length ? PROMPTS.slice(3, 6) : PROMPTS.slice(0, 3))}
  <p class="pt-1 text-center text-[0.68rem] text-muted">
    ${live ? "Answers use your live figures. Guidance, not regulated financial advice." : "Built-in coach: answers come from your own figures. Add OPENAI_API_KEY for open-ended replies."}
  </p>
  <div data-ai-end></div>`;

export const aiDock = () => html`
  <div class="ai-dock">
    <button type="button" class="ai-fab" data-ai-toggle aria-controls="ai-panel" aria-expanded="false">
      ${icon("sparkles", "icon h-5 w-5 shrink-0")}<span class="ai-fab-label">Ask the coach</span>
    </button>

    <section id="ai-panel" class="ai-panel" hidden aria-label="Money coach">
      <header class="flex items-center gap-3 border-b border-border px-4 py-3">
        <span class="pop-grad grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--x-on-accent)]">
          ${icon("sparkles", "icon h-4 w-4")}
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate font-display text-base leading-tight">Money coach</p>
          <p class="truncate text-[0.7rem] text-muted">Statements · savings · debt · budgets</p>
        </div>
        <button class="btn btn-ghost btn-sm btn-icon" aria-label="Clear this conversation"
          hx-delete="/ai/chat" hx-target="#ai-thread" hx-swap="innerHTML" hx-confirm="Clear this conversation?">
          ${icon("eraser", "icon h-4 w-4")}
        </button>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" data-ai-close aria-label="Close the money coach">
          ${icon("x", "icon h-4 w-4")}
        </button>
      </header>

      <div id="ai-thread" class="ai-thread" hx-get="/ai/thread" hx-trigger="load" hx-swap="innerHTML" aria-live="polite">
        <div class="skel h-16 w-full"></div>
      </div>

      <form id="ai-form" class="border-t border-border p-3" hx-post="/ai/chat" hx-target="#ai-thread" hx-swap="innerHTML" data-reset-on-success>
        <label class="sr-only" for="ai-q">Ask the money coach</label>
        <div class="flex items-end gap-2">
          <textarea id="ai-q" name="q" rows="1" required class="input ai-input" data-ai-input
            placeholder="Ask about your statements, savings or debt…"></textarea>
          <button class="btn btn-icon shrink-0" aria-label="Send the question">${icon("arrow-up", "icon h-4 w-4")}</button>
        </div>
        <p class="ai-busy mt-2 items-center gap-2 text-xs text-muted" data-ai-busy>
          ${icon("loader", "icon h-3.5 w-3.5 animate-spin")}<span>Reading your ledger…</span>
        </p>
      </form>
    </section>
  </div>`;
