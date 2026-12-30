import { afterEach, expect, test, vi } from "vitest";
import { ask, draftOf, forget, hearTurns } from "../server/ask";
import type { Paseo } from "../server/sessions";
import { REQUESTS, requestIn } from "../shared/requests";

type Entry = { turnId?: string; item: { type: string; text: string; messageId?: string; clientMessageId?: string } };
type End = { agent: { id: string }; turnId: string | null; outcome: { kind: string } };

/** A session whose timeline the test writes, and which never comes to rest by itself. */
function session(agentId: string) {
  const entries: Entry[] = [{ turnId: "0", item: { type: "user_message", text: "Count" } }, { turnId: "0", item: { type: "assistant_message", text: "1 2 3" } }];
  const send = vi.fn(async (text: string, { messageId }: { messageId: string }) => void entries.push({ turnId: "1", item: { type: "user_message", text, clientMessageId: messageId } }));
  const paseo = { agents: { ref: () => ({ send, waitForFinish: () => new Promise(() => {}), timeline: { refetch: async () => ({ entries }) } }) } } as unknown as Paseo;
  let ended = async (_: End, __: { paseo: Paseo }) => {};
  hearTurns({ addHook: (_: string, handler: typeof ended) => void (ended = handler) } as never);
  const say = (type: string, text: string, turnId = "1") => void entries.push({ turnId, item: { type, text } });
  const end = (kind: string, turnId = "1") => ended({ agent: { id: agentId }, turnId, outcome: { kind } }, { paseo });
  return { paseo, say, end, begin: () => ask(paseo, { agentId, status: "idle" }, agentId, "Write it") };
}
afterEach(() => ["a", "b", "c", "d", "e"].forEach(forget));

test("the answer to a request is what the session wrote in its turn", async () => {
  const { say, end, begin } = session("a");
  await begin();
  await end("completed", "0"); // of the turn before
  expect(draftOf("a")?.state).toBe("writing");
  say("assistant_message", "Let me look.");
  say("tool_call", "");
  say("assistant_message", "The ");
  say("assistant_message", "answer.");
  say("user_message", "Thanks. What is the weather like?", "2"); // it waited for the turn to end
  say("assistant_message", "Nice.", "2");
  await end("completed");
  expect(draftOf("a")).toEqual({ state: "written", text: "The answer." });
});

test("a turn that was stopped, or that the user broke into, has no answer", async () => {
  const stopped = session("b");
  await stopped.begin();
  stopped.say("assistant_message", "The ans");
  await stopped.end("canceled");
  expect(draftOf("b")?.state).toBe("failed");

  const silent = session("c");
  await silent.begin();
  await silent.end("completed");
  expect(draftOf("c")?.state).toBe("failed"); // not what was said before it

  const steered = session("d");
  await steered.begin();
  steered.say("assistant_message", "The ans");
  steered.say("user_message", "Say the weather is nice");
  steered.say("assistant_message", "The weather is nice");
  await steered.end("completed");
  expect(draftOf("d")?.state).toBe("failed");
});

test("a session that waits for a permission goes on writing once it has it", async () => {
  const { paseo, say } = session("e");
  const ends = [{ status: "permission", lastMessage: "May I?" }, { status: "idle", lastMessage: "The answer." }];
  const ref = { ...paseo.agents.ref("e"), waitForFinish: async () => ends.shift() };
  hearTurns({ addHook: () => () => {} } as never);
  await ask({ agents: { ref: () => ref } } as unknown as Paseo, { agentId: "e", status: "idle" }, "e", "Write it");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(draftOf("e")?.state).toBe("writing");
  say("assistant_message", "The answer.");
  await vi.waitFor(() => expect(draftOf("e")).toEqual({ state: "written", text: "The answer." }), { timeout: 4_500 });
});

test("the chat knows what the plugin asked for", () => {
  for (const [kind, text] of Object.entries(REQUESTS)) expect(requestIn(`${text} More.`)).toBe(kind);
  expect(requestIn("Turn this into a ticket")).toBeNull();
});
