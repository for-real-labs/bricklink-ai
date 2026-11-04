type Press = Pick<PointerEvent, "button" | "ctrlKey" | "shiftKey" | "metaKey">;
export type MouseAction = "select" | "orbit" | "pan" | "context" | "ignore";

export function mouseAction(
  event: Press,
  space: boolean,
  dragged: boolean,
): MouseAction {
  if (event.button < 0 || event.button > 2) return "ignore";
  if (dragged && (space || event.shiftKey || event.button === 1)) return "pan";
  if (dragged && (event.button === 2 || (event.button === 0 && event.ctrlKey)))
    return "orbit";
  if (space || event.button === 1) return "ignore";
  if (event.button === 2) return event.shiftKey ? "ignore" : "context";
  return "select";
}

export function crossedDragThreshold(
  start: { x: number; y: number },
  point: { x: number; y: number },
) {
  return Math.hypot(point.x - start.x, point.y - start.y) > 5;
}
