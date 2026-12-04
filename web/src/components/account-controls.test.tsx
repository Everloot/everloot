// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_CHANGED_EVENT } from "./AccountControls";
import Header from "./Header";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }), usePathname: () => "/" }));

let container: HTMLDivElement;
let root: Root;
const user = { id: "test-user", bnet_id: "1", battletag: "Tester#1", entitlements: [] };
function signInLink() {
  return Array.from(container.querySelectorAll("a")).find(a => /sign in/i.test(a.textContent ?? ""));
}
function button(label: string) {
  const result = Array.from(container.querySelectorAll("button")).find(b => b.textContent === label);
  expect(result).toBeDefined();
  return result!;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  refresh.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("header account controls", () => {
  it("keeps a compact close control with an accessible menu name and Escape focus restoration", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ user }));
    await act(async () => root.render(<Header />));
    const toggle = button("Menu");
    await act(async () => toggle.click());
    expect(toggle.textContent).toBe("Close");
    expect(toggle.getAttribute("aria-label")).toBe("Close menu");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("lets an anonymous visitor start Battle.net sign-in from the header", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ user: null }));
    await act(async () => root.render(<Header />));
    expect(signInLink()?.getAttribute("href")).toBe("/sign-in");
  });

  it("says Sign in before the account answer arrives, as an error page's header did not (it said Account)", async () => {
    // The HTML a 404 or error page is served with, before (or without) the browser asking who is signed in.
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(<Header />);
    expect(html).toMatch(/<a href="\/sign-in"[^>]*>Sign in<\/a>/);
    expect(html).not.toContain(">Account<");
    // An answer that never comes leaves the link, not a disabled placeholder.
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    await act(async () => root.render(<Header />));
    expect(signInLink()?.getAttribute("href")).toBe("/sign-in");
    expect(container.textContent).not.toContain("Account");
  });

  it("keeps the addon download reachable in the mobile menu", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ user: null }));
    await act(async () => root.render(<Header />));
    await act(async () => button("Menu").click());
    expect(container.querySelector('#site-navigation a[href="/addon"]')?.textContent).toBe("Get the addon");
  });

  it("gives the bar's 32 px Download pill a 44 px touch area, signed in or out", async () => {
    for (const body of [{ user: null }, { user }]) {
      vi.stubGlobal("fetch", async () => Response.json(body));
      await act(async () => root.render(<Header key={String(body.user)} />));
      const download = Array.from(container.querySelectorAll<HTMLAnchorElement>('header a.btn[href="/addon"]')).find((a) => !a.closest("#site-navigation"))!;
      expect(download.className).toMatch(/(?:^|\s)tap-44(?:\s|$)/);
    }
  });

  it("keeps the addon download in the mobile menu when signed in", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ user }));
    await act(async () => root.render(<Header />));
    await act(async () => button("Menu").click());
    expect(container.querySelector('#site-navigation a[href="/addon"]')?.textContent).toBe("Get the addon");
  });

  // The text links moved into the avatar menu, and My builds is now Your builds there (account shell spec).
  it("links a signed-in visitor to Characters and builds only with saved builds on", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ user }));
    await act(async () => root.render(<Header />));
    expect(container.querySelector('a[href="/me"]')).toBeNull();
    await act(async () => root.render(<Header savedBuilds />));
    expect(container.querySelector('#account-menu a[href="/me"]')?.textContent).toBe("Characters and builds");
  });

  it("signs an authenticated visitor out with POST and returns to sign-in", async () => {
    let logoutMethod: string | undefined;
    vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
      if (url === "/api/auth/me") return Response.json({ user });
      if (url === "/api/auth/logout") { logoutMethod = options?.method; return Response.json({ ok: true }); }
      throw new Error("Unexpected request");
    });
    await act(async () => root.render(<Header />));
    expect(signInLink()).toBeUndefined();
    await act(async () => button("Sign out").click());
    expect(logoutMethod).toBe("POST");
    expect(signInLink()?.getAttribute("href")).toBe("/sign-in");
  });

  it("reports an unavailable account lookup and lets the visitor retry", async () => {
    let lookup = 0;
    vi.stubGlobal("fetch", async () => ++lookup === 1
      ? Response.json({ error: "Authentication is temporarily unavailable" }, { status: 503 })
      : Response.json({ user: null }));
    await act(async () => root.render(<Header />));
    expect(signInLink()).toBeUndefined();
    expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/account.*unavailable/i);
    await act(async () => button("Retry").click());
    expect(signInLink()?.getAttribute("href")).toBe("/sign-in");
  });

  it("keeps sign-out available after a failed logout and supports a successful retry", async () => {
    let attempts = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/auth/me") return Response.json({ user });
      if (url === "/api/auth/logout") return ++attempts === 1
        ? Response.json({ error: "Logout is temporarily unavailable" }, { status: 503 })
        : Response.json({ ok: true });
      throw new Error("Unexpected request");
    });
    await act(async () => root.render(<Header />));
    await act(async () => button("Sign out").click());
    expect(signInLink()).toBeUndefined();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/sign out.*failed/i);
    await act(async () => button("Sign out").click());
    expect(signInLink()).toBeDefined();
  });

  it("says the account changed once a sign-out leaves no one signed in, and not when the sign-out fails", async () => {
    const heard = vi.fn();
    window.addEventListener(ACCOUNT_CHANGED_EVENT, heard);
    let attempts = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/auth/me") return Response.json({ user });
      if (url === "/api/auth/logout") return ++attempts === 1
        ? Response.json({ error: "Logout is temporarily unavailable" }, { status: 503 })
        : Response.json({ ok: true, next: false });
      throw new Error("Unexpected request");
    });
    try {
      await act(async () => root.render(<Header />));
      await act(async () => button("Sign out").click());
      expect(heard).not.toHaveBeenCalled();
      await act(async () => button("Sign out").click());
      expect(heard).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(ACCOUNT_CHANGED_EVENT, heard);
    }
  });

  it("still reloads, and says nothing, when the sign-out hands the page to another account on this browser", async () => {
    const heard = vi.fn();
    const reload = vi.fn();
    const realLocation = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, reload } });
    window.addEventListener(ACCOUNT_CHANGED_EVENT, heard);
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/auth/me") return Response.json({ user });
      if (url === "/api/auth/logout") return Response.json({ ok: true, next: true });
      throw new Error("Unexpected request");
    });
    try {
      await act(async () => root.render(<Header />));
      await act(async () => button("Sign out").click());
      expect(reload).toHaveBeenCalledTimes(1);
      expect(heard).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(ACCOUNT_CHANGED_EVENT, heard);
      Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    }
  });

  it("announces pending logout and prevents duplicate submissions", async () => {
    let finish!: (response: Response) => void;
    let attempts = 0;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/auth/me") return Response.json({ user });
      // The avatar menu also asks for the player's shell; only logout attempts count here.
      if (url === "/api/me/shell") return Response.json({ error: "Not found" }, { status: 404 });
      attempts++;
      return pending;
    });
    await act(async () => root.render(<Header />));
    await act(async () => button("Sign out").click());
    const pendingButton = Array.from(container.querySelectorAll("button")).find(b => /sign.*out/i.test(b.textContent ?? ""))!;
    expect(pendingButton.disabled).toBe(true);
    expect(pendingButton.getAttribute("aria-busy")).toBe("true");
    await act(async () => pendingButton.click());
    expect(attempts).toBe(1);
    await act(async () => finish(Response.json({ ok: true })));
    expect(signInLink()).toBeDefined();
  });
});
