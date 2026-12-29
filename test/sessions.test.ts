import { expect, test } from "vitest";
import { labelOf, outdated, textMark, ticketOf } from "../server/sessions";
import { TEXT_LABEL, TICKET_LABEL } from "../shared/contracts";
import { ticket } from "./fixtures";

const url = "https://issues.example.com";

test("an agent's label leads to its ticket, on the same server only", () => {
  const labels = { [TICKET_LABEL]: labelOf(url, 12) };
  expect(ticketOf(labels, url)).toBe(12);
  expect(ticketOf(labels, "https://issues.example.co")).toBeNull();
  expect(ticketOf(labels, "https://other.example.com")).toBeNull();
  expect(ticketOf({}, url)).toBeNull();
  expect(ticketOf({ [TICKET_LABEL]: `${url}#x` }, url)).toBeNull();
});

test("a session is outdated once the client agreed to another text than it was started on", () => {
  const confirmation = { by: "Boss", at: "2026-12-29T00:00:00Z", version: 2, evidence: null };
  const labels = { [TEXT_LABEL]: textMark(ticket({})) };
  expect(outdated(labels, ticket({ confirmation }))).toBe(false); // agreed to as it was
  expect(outdated(labels, ticket({ confirmation, content: `${ticket({}).content}\r\n` }))).toBe(false);
  expect(outdated(labels, ticket({ confirmation, content: "by province" }))).toBe(true);
  expect(outdated(labels, ticket({ content: "by province" }))).toBe(false); // a team's own ticket may be reworded
  expect(outdated({}, ticket({ confirmation, content: "by province" }))).toBe(false); // from before sessions were marked
});
