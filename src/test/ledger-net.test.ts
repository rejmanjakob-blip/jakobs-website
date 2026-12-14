import { describe, expect, it } from "vitest";
import { netOf, plainMoney } from "@/components/ledger-box";

const lines = [
  { key: "A1", value: "Car earner ? · ?/h" }, { key: "A1.1", value: "$150.00/m" }, { key: "A1.2", value: "$0.00/m" }, { key: "A1.3", value: "???" },
  { key: "A2.1", value: "$2,,000.00/m" }, { key: "A3.1", value: "-$2,000" }, { key: "A3.2", value: "$500" }, { key: "A4.1", value: "" },
];

describe("summary lines", () => {
  it("adds up every sub-line of a code, skipping unknowns", () => {
    expect(netOf("A1", lines)).toEqual({ sum: 150, monthly: true });
    expect(netOf("A2", lines)).toEqual({ sum: 2000, monthly: true });
    expect(netOf("A3", lines)).toEqual({ sum: -1500, monthly: false });
    expect(netOf("A4", lines)).toEqual({ sum: 0, monthly: false });
  });
  it("is not a summary when the code has no sub-lines or is itself a sub-line", () => {
    expect(netOf("A9", lines)).toBeNull();
    expect(netOf("A1.1", lines)).toBeNull();
    expect(netOf("", lines)).toBeNull();
    expect(netOf("A1 Car earner", lines)).toEqual({ sum: 150, monthly: true });
  });
  it("shows plain whole dollars", () => {
    expect(plainMoney(150, true)).toBe("$150/m");
    expect(plainMoney(-1500.4)).toBe("-$1,500");
    expect(plainMoney(0)).toBe("$0");
  });
});
