import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../circuit-breaker.js";

describe("CircuitBreaker", () => {
  it("starts in CLOSED state (not open)", () => {
    const cb = new CircuitBreaker();
    expect(cb.isOpen()).toBe(false);
    expect(cb.blockedUntil).toBeNull();
  });

  it("trips and blocks requests for duration", () => {
    const cb = new CircuitBreaker(10_000);
    cb.trip();
    expect(cb.isOpen()).toBe(true);
    expect(cb.blockedUntil).toBeGreaterThan(Date.now());
  });

  it("resets back to CLOSED", () => {
    const cb = new CircuitBreaker(10_000);
    cb.trip();
    expect(cb.isOpen()).toBe(true);
    cb.reset();
    expect(cb.isOpen()).toBe(false);
    expect(cb.blockedUntil).toBeNull();
  });
});
