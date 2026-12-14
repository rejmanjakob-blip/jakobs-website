import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomePhotoScene } from "@/components/home-photo-scene";
import { useBackgroundPhotos } from "@/components/background-photos";

function Scene({ selected = false }: { selected?: boolean }) {
  const editor = useBackgroundPhotos();
  return <HomePhotoScene editor={{ ...editor, selected: selected ? "photo" : null }} />;
}

describe("Home zoom", () => {
const nextFrame = () => act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));

  it("drags the whole home frame by the background movement even when zoomed", async () => {
    render(<Scene />);
    const scene = screen.getByLabelText("Home scene");
    scene.setPointerCapture = () => {};
    const pointer = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperties(event, { button: { value: 0 }, pointerId: { value: 1 }, clientX: { value: x }, clientY: { value: y } });
      fireEvent(scene, event);
    };
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 170, 140);
    await nextFrame();
    expect(screen.getByLabelText("Home frame")).toHaveStyle({ transform: "translate(70px, 40px) scale(1.1)" });
    pointer("pointerup", 170, 140);
    pointer("pointermove", 200, 200);
    await nextFrame();
    expect(screen.getByLabelText("Home frame")).toHaveStyle({ transform: "translate(70px, 40px) scale(1.1)" });
    pointer("pointerdown", 200, 200);
    pointer("pointermove", 180, 190);
    await nextFrame();
    expect(screen.getByLabelText("Home frame")).toHaveStyle({ transform: "translate(50px, 30px) scale(1.1)" });
    pointer("pointercancel", 180, 190);
  });
  it("zooms the home scene gently and resets its scale", async () => {
    render(<Scene />);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("110%");
    // One mouse-wheel notch is a gentle ~8% step, not a 10-point jump.
    fireEvent.wheel(screen.getByLabelText("Home scene"), { deltaY: -100 });
    await nextFrame();
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("119%");
    // A tiny trackpad scroll barely moves it.
    fireEvent.wheel(screen.getByLabelText("Home scene"), { deltaY: 4 });
    await nextFrame();
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("119%");
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("100%");
  });
  it("does not zoom while a photo is selected", () => {
    const view = render(<Scene selected />);
    expect(screen.queryByRole("group", { name: "Home zoom" })).toBeNull();
    fireEvent.wheel(screen.getByLabelText("Home scene"), { deltaY: -100 });
    view.rerender(<Scene />);
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("100%");
  });
  it("pinches with two fingers around the point between them", async () => {
    render(<Scene />);
    const scene = screen.getByLabelText("Home scene");
    scene.setPointerCapture = () => {};
    scene.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400, x: 0, y: 0, toJSON() {} });
    const touch = (type: string, id: number, x: number, y: number) => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperties(event, { button: { value: 0 }, pointerId: { value: id }, pointerType: { value: "touch" }, clientX: { value: x }, clientY: { value: y } });
      fireEvent(scene, event);
    };
    touch("pointerdown", 1, 150, 200);
    touch("pointerdown", 2, 250, 200);
    touch("pointermove", 1, 100, 200);
    touch("pointermove", 2, 300, 200);
    await nextFrame();
    // Fingers twice as far apart: 200%, centred on the scene middle so no drift.
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("200%");
    expect(screen.getByLabelText("Home frame")).toHaveStyle({ transform: "translate(0px, 0px) scale(2)" });
    touch("pointerup", 2, 300, 200);
    touch("pointerup", 1, 100, 200);
  });
});
