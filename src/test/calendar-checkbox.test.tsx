import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CalendarBox, dayKey, newCalendarBox } from "@/components/ledger-box";
import type { LedgerBoxState } from "@/lib/board-state";

let box: LedgerBoxState;
function Harness() {
  const [state, setState] = useState(newCalendarBox);
  box = state;
  return <CalendarBox box={state} n={1} gesture={{}} onChange={change => setState(b => ({ ...b, ...change }))} />;
}

it("adds and ticks checkboxes in a calendar day", () => {
  render(<Harness />);
  const day = screen.getAllByRole("textbox")[0] as HTMLTextAreaElement;
  fireEvent.click(day); fireEvent.click(day); fireEvent.click(day);
  expect(day).toHaveValue("☐ ");
  fireEvent.change(day, { target: { value: "☐ $300.00" } });
  day.setSelectionRange(0, 0);
  fireEvent.click(day);
  expect(day).toHaveValue("■ $300.00");
  expect(box.rows.map(r => [r.key, r.value])).toEqual([[dayKey(new Date()), "■ $300.00"]]);
});
