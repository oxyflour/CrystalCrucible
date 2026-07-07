import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function readSource(path: string): string {
  return readFileSync(resolve(repoDir, path), "utf8");
}

describe("Hermes chat shell source contract", () => {
  it("uses resizable panels for the desktop shell", () => {
    const source = readSource("src/components/hermes-chat-shell.tsx");

    expect(source).toContain("react-resizable-panels");
    expect(source).toContain("<PanelGroup");
    expect(source).toContain("<Panel ");
    expect(source).toContain("<PanelResizeHandle");
    expect(source).toContain("collapsible");
  });

  it("shows per-session running state without globally disabling session controls", () => {
    const source = readSource("src/components/session-sidebar.tsx");

    expect(source).toContain("runningSessionIds");
    expect(source).toContain("isRunning");
    expect(source).toContain("session-sidebar__row-state");
    expect(source).toContain("onCreateSession");
    expect(source).toContain("onSelectSession(session.id)");
    expect(source).toContain("onRemoveSession(session.id)");
    expect(source).toContain("aria-current");
  });

  it("confirms destructive session removal before emitting it", () => {
    const source = readSource("src/components/hermes-chat-shell.tsx");

    expect(source).toContain("onRemoveSession");
    expect(source).toContain("window.confirm");
    expect(source).toContain("handleRemoveSession");
  });

  it("keeps the sidebar status panel fixed while sessions scroll", () => {
    const sidebarSource = readSource("src/components/session-sidebar.tsx");
    const cssSource = readSource("src/app/globals.css");

    expect(sidebarSource).toContain("session-sidebar__status-panel");
    expect(cssSource).toContain(".session-sidebar__list");
    expect(cssSource).toContain(".session-sidebar__status-panel");
    expect(cssSource).toContain("position: sticky");
  });

  it("provides a minimal drawer path for narrow screens", () => {
    const source = readSource("src/components/hermes-chat-shell.tsx");

    expect(source).toContain("isSidebarOpen");
    expect(source).toContain("session-shell__drawer");
    expect(source).toContain("aria-expanded={isSidebarOpen}");
    expect(source).toContain("setIsSidebarOpen(false)");
    expect(source).toContain("drawerButtonRef");
    expect(source).toContain("drawerCloseButtonRef");
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain(".focus()");
  });
});
