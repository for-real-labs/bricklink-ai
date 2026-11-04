import { describe, expect, it } from "vitest";
import { crossedDragThreshold, mouseAction } from "../src/scene/mouseControls";

const press = (button: number, modifiers = {}) => ({
  button,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("Studio mouse gestures", () => {
  it("reserves right click for context or cancel and right drag for orbit", () => {
    expect(mouseAction(press(2), false, false)).toBe("context");
    expect(mouseAction(press(2), false, true)).toBe("orbit");
  });

  it("distinguishes Ctrl-click selection from Ctrl-drag orbit", () => {
    expect(mouseAction(press(0, { ctrlKey: true }), false, false)).toBe(
      "select",
    );
    expect(mouseAction(press(0, { ctrlKey: true }), false, true)).toBe("orbit");
    expect(mouseAction(press(0, { metaKey: true }), false, true)).toBe(
      "select",
    );
  });

  it.each([0, 1, 2])("pans with Shift or Space and button %i", (button) => {
    expect(mouseAction(press(button, { shiftKey: true }), false, true)).toBe(
      "pan",
    );
    expect(mouseAction(press(button), true, true)).toBe("pan");
    expect(mouseAction(press(button), true, false)).toBe("ignore");
  });

  it("pans with middle drag and leaves ordinary left drag to editing", () => {
    expect(mouseAction(press(1), false, true)).toBe("pan");
    expect(mouseAction(press(1), false, false)).toBe("ignore");
    expect(mouseAction(press(0), false, true)).toBe("select");
    expect(mouseAction(press(3), false, true)).toBe("ignore");
  });

  it("allows a small amount of mouse movement on a click", () => {
    expect(crossedDragThreshold({ x: 5, y: 5 }, { x: 8, y: 9 })).toBe(false);
    expect(crossedDragThreshold({ x: 5, y: 5 }, { x: 9, y: 9 })).toBe(true);
  });
});
