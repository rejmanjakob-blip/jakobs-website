import { expect, it } from "vitest";
import { clockText } from "@/components/border-clock";
import { offsetFrom, timeRequest } from "@/lib/navy-time";

const nonce = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
/** A server whose clock reads `at` (Unix ms) when it gets and answers the request. */
function answer(at: number, stratum = 1) {
  const packet = new Uint8Array(48), view = new DataView(packet.buffer);
  packet[0] = 0x24; packet[1] = stratum; packet.set(timeRequest(nonce).subarray(40), 24);
  for (const place of [32, 40]) { view.setUint32(place, Math.floor(at / 1000) + 2_208_988_800); view.setUint32(place + 4, (at % 1000) / 1000 * 2 ** 32); }
  return packet;
}

it("works out how far the local clock is off, leaving out the travel time", () => {
  const now = 1_797_742_195_250;
  expect(offsetFrom(answer(now + 90), nonce, now - 40, now + 40)).toBeCloseTo(90, 1);
});
it("refuses answers that are unset, cut short or meant for someone else", () => {
  expect(offsetFrom(answer(0, 0), nonce, 0, 0)).toBeNull();
  expect(offsetFrom(answer(0).subarray(0, 20), nonce, 0, 0)).toBeNull();
  expect(offsetFrom(answer(0), new Uint8Array(8), 0, 0)).toBeNull();
});
it("shows the day and the time with seconds", () => {
  expect(clockText(new Date(2026, 11, 19, 22, 50, 9))).toMatch(/^Sat Dec 19 2026 · 10:50:09\sPM /);
});
