import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ChecklistParagraph } from "@/components/checklist-paragraph";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const touch = (coarse: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarse && query === "(pointer: coarse)" }));
function Note() { const [text, setText] = useState("☐ first\nwords"); return <ChecklistParagraph value={text} onChange={setText} label="Plan paragraph" className="" />; }
const tap = (at: number) => { const field = screen.getByLabelText<HTMLTextAreaElement>("Plan paragraph"); field.setSelectionRange(at, at); fireEvent.click(field); return field; };

it("opens a tapped note full size on touch screens, with the caret where it was tapped", () => {
  touch(true); render(<Note />);
  const small = tap(10);
  const big = screen.getByLabelText<HTMLTextAreaElement>("Plan paragraph full size");
  expect(big).toHaveFocus();
  expect(big.selectionStart).toBe(10);
  fireEvent.change(big, { target: { value: "☐ first\nmore words" } });
  expect(small).toHaveValue("☐ first\nmore words");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("only ticks when the checkbox itself is tapped", () => {
  touch(true); render(<Note />);
  expect(tap(0)).toHaveValue("■ first\nwords");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("stays in place with a mouse", () => {
  touch(false); render(<Note />); tap(10);
  expect(screen.queryByRole("dialog")).toBeNull();
});
