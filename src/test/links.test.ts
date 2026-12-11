import { describe, expect, it } from "vitest";
import { findLinks } from "@/lib/links";

describe("Links in notes", () => {
  it("finds http, https and www addresses and trims trailing punctuation", () => {
    const links = findLinks("see https://example.com/a?b=1, and www.gta.com. Also http://x.org/path)");
    expect(links.map(l => l.href)).toEqual(["https://example.com/a?b=1", "https://www.gta.com/", "http://x.org/path"]);
    expect(links[1]!.label).toBe("gta.com");
  });
  it("ignores other text and duplicates", () => {
    expect(findLinks("no links here, just a.b and mail@me.com")).toEqual([]);
    expect(findLinks("https://a.com https://a.com")).toHaveLength(1);
  });
});
