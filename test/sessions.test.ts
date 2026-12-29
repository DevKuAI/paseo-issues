import { expect, test } from "vitest";
import { labelOf, ticketOf } from "../server/sessions";
import { TICKET_LABEL } from "../shared/contracts";

const url = "https://issues.example.com";

test("an agent's label leads to its ticket, on the same server only", () => {
  const labels = { [TICKET_LABEL]: labelOf(url, 12) };
  expect(ticketOf(labels, url)).toBe(12);
  expect(ticketOf(labels, "https://issues.example.co")).toBeNull();
  expect(ticketOf(labels, "https://other.example.com")).toBeNull();
  expect(ticketOf({}, url)).toBeNull();
  expect(ticketOf({ [TICKET_LABEL]: `${url}#x` }, url)).toBeNull();
});
