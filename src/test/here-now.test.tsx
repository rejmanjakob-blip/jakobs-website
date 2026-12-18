import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HereNow } from "@/components/here-now";
import { cloudHere } from "@/lib/cloud-saves.functions";

vi.mock("@/lib/cloud-saves.functions", () => ({ cloudHere: vi.fn() }));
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

it("pauses while hidden and checks in on return", async () => {
  ping.mockResolvedValue(1);
  render(<HereNow />);
  await wait(0);
  setHidden(true);
  await wait(120_000);
  expect(ping).toHaveBeenCalledTimes(1);
  setHidden(false);
  await wait(0);
  expect(ping).toHaveBeenCalledTimes(2);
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

it("keeps its id across a reload", async () => {
  ping.mockResolvedValue(1);
  render(<HereNow />);
  await wait(0);
  cleanup();
  render(<HereNow />);
  await wait(0);
  expect(ping).toHaveBeenCalledTimes(2);
  expect(ping.mock.calls[0]).toEqual(ping.mock.calls[1]);
});
