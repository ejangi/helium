import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.tsx";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.classList.add("dark");
  });

  it("auto-opens settings dialog on first start and lets user choose demo mode", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: false, mode: null, remember: false }))
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "mock", remember: true }));

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Connect Helium to Up Bank" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use Demo Data" }));

    expect(await screen.findByText("connected")).toBeInTheDocument();
    expect(screen.getByText("mock")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "/api/auth/mock",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  it("submits token to server without saving it in localStorage or sessionStorage", async () => {
    const secret = "mock-client-token-xyz";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: false, mode: null, remember: false }))
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "live", remember: false }));

    render(<App />);

    const input = await screen.findByLabelText("Up Personal Access Token");
    fireEvent.change(input, { target: { value: secret } });
    fireEvent.click(screen.getByRole("button", { name: "Verify & Connect" }));

    expect(await screen.findByText("live")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenLastCalledWith(
      "/api/auth/token",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: secret, remember: false }),
      }),
    );
    expect(window.localStorage.length).toBe(1);
    expect(JSON.stringify(window.localStorage)).not.toContain(secret);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("defaults to dark mode and toggles to light mode", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ configured: true, mode: "mock", remember: true }),
    );

    render(<App />);

    expect(await screen.findByText("connected")).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(window.localStorage.getItem("helium-theme")).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem("helium-theme")).toBe("dark");
  });
});
