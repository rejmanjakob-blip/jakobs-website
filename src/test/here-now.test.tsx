import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HereNow } from "@/components/here-now";
import { cloudHere, cloudLeave } from "@/lib/cloud-saves.functions";

vi.mock("@/lib/cloud-saves.functions", () => ({ cloudHere: vi.fn(), cloudLeave: vi.fn(async () => {}) }));
const ping = vi.mocked(cloudHere);
let hidden = false;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const setHidden = (value: boolean) => { hidden = value; document.dispatchEvent(new Event("visibilitychange")); };

beforeEach(() => { vi.useFakeTimers(); ping.mockReset(); hidden = false; vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("shows the count and refreshes it with the same id", async () => {
  ping.mockResolvedValueOnce(1).mockResolvedValue(2);
  const { container } = render(<HereNow />);
  await wait(0);
  expect(container).toHaveTextContent("1here now");
  await wait(30_000);
  expect(container).toHaveTextContent("2here now");
  expect(ping.mock.calls[0]).toEqual(ping.mock.calls[1]);
});

it("still counts a hidden tab, checking in less often", async () => {
  ping.mockResolvedValue(1);
  render(<HereNow />);
  await wait(0);
  setHidden(true);
  await wait(120_000);
  expect(ping).toHaveBeenCalledTimes(4);
});

it("stays hidden and stops asking without the cloud", async () => {
  ping.mockResolvedValue(null);
  const { container } = render(<HereNow />);
  await wait(120_000);
  expect(container).toBeEmptyDOMElement();
  expect(ping).toHaveBeenCalledTimes(1);
});

it("recovers after a failed check-in", async () => {
  ping.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(3);
  const { container } = render(<HereNow />);
  await wait(0);
  expect(container).toBeEmptyDOMElement();
  await wait(30_000);
  expect(container).toHaveTextContent("3here now");
});

it("sends its goodbye the moment the page closes", async () => {
  ping.mockResolvedValue(1);
  vi.mocked(cloudLeave).mockImplementation((async (options: { fetch: typeof fetch }) => { await options.fetch("/leave", { method: "POST" }); }) as never);
  const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  render(<HereNow />);
  await wait(0);
  expect(send).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pagehide"));
  expect(send).toHaveBeenCalledWith("/leave", { method: "POST", keepalive: true });
  send.mockRestore();
});
