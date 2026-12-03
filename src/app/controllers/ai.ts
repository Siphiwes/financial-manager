/* PocketLedger — the money coach endpoints. The panel lives in the shell on
 * every page; these three handlers load the thread, answer a question and
 * clear the conversation. Only fragments are returned. */

import { addMessage, answer, clearMessages, hasApiKey, listMessages } from "../models/advisor";
import { aiThread } from "../views/ai";

const send = (body: string) =>
  new Response(String(body), { headers: { "Content-Type": "text/html; charset=utf-8" } });

export const aiThreadFragment = () => send(aiThread(listMessages(), hasApiKey()));

export async function aiAsk(req: Request) {
  const question = String((await req.formData()).get("q") ?? "").trim().slice(0, 1200);
  if (!question) return aiThreadFragment();
  const history = listMessages();
  addMessage("user", question);
  const reply = await answer(question, history);
  addMessage("assistant", reply);
  return aiThreadFragment();
}

export function aiClear() {
  clearMessages();
  return aiThreadFragment();
}
