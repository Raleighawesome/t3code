const storageKey = "t3:usage-window-bounds:v1";

function readBounds() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    if (!value || typeof value !== "object") return;
    const { x, y, width, height } = value as Record<string, unknown>;
    if (
      typeof x === "number" &&
      typeof y === "number" &&
      typeof width === "number" &&
      typeof height === "number" &&
      [x, y, width, height].every(Number.isSafeInteger) &&
      width > 0 &&
      height > 0
    )
      return { x, y, width, height };
  } catch {
    // Storage can be unavailable or contain invalid JSON.
  }
}

export function rememberUsageWindow(child: Window) {
  const bounds = readBounds();
  if (bounds) {
    // Chromium constrains window.open popups to the available display work area.
    child.resizeTo(bounds.width, bounds.height);
    child.moveTo(bounds.x, bounds.y);
  }

  let last = JSON.stringify(bounds);
  let timer: number | undefined;
  function save() {
    window.clearTimeout(timer);
    if (child.closed) return;
    const { screenX: x, screenY: y, outerWidth: width, outerHeight: height } = child;
    if (width <= 0 || height <= 0) return;
    const next = JSON.stringify({ x, y, width, height });
    if (last === next) return;
    try {
      window.localStorage.setItem(storageKey, next);
      last = next;
      void window.desktopBridge?.flushLocalStorage?.().catch(() => undefined);
    } catch {
      // The pop-out remains usable without persistent storage.
    }
  }
  function resized() {
    window.clearTimeout(timer);
    timer = window.setTimeout(save, 200);
  }

  // Moving alone emits no resize event. The opener can also quit before the child closes.
  child.addEventListener("resize", resized);
  child.addEventListener("blur", save);
  child.addEventListener("pagehide", save);
  window.addEventListener("beforeunload", save);
  return () => {
    save();
    child.removeEventListener("resize", resized);
    child.removeEventListener("blur", save);
    child.removeEventListener("pagehide", save);
    window.removeEventListener("beforeunload", save);
  };
}
