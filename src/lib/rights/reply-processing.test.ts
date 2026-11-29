import { describe, expect, it } from "vitest";
import { processRepliesSequentially } from "./reply-processing";

describe("reply event processing", () => {
  it("persists the first reply before retaining later replies as local supplements", async () => {
    let status = "sent";
    const order: string[] = [];
    const result = await processRepliesSequentially(
      ["first", "second"],
      () => status === "sent" || status === "no_reply",
      async (reply) => ({ reply }),
      async (reply) => {
        order.push(`post:${reply}`);
        status = "replied";
      },
      async (reply) => { order.push(`local:${reply}`); },
      async () => { order.push(`persist:${status}`); },
    );
    expect(result).toEqual({ posted: 1, supplementary: 1 });
    expect(order).toEqual(["post:first", "persist:replied", "local:second", "persist:replied"]);
  });
});
