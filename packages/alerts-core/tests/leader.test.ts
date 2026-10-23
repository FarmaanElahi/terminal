import { describe, expect, it } from "vitest";
import { LocalLeaderElection, createMemoryStorage } from "../src/local/index.js";

describe("localStorage leader lease", () => {
  it("elects one owner and hands leadership over after the lease expires", () => {
    const storage = createMemoryStorage();
    let clock = 1_000;
    const now = () => clock;
    const events: string[] = [];
    const first = new LocalLeaderElection({
      storage,
      owner: "tab-a",
      now,
      leaseMs: 3_000,
      onLeader: () => events.push("a:leader"),
      onFollower: () => events.push("a:follower"),
    });
    const second = new LocalLeaderElection({
      storage,
      owner: "tab-b",
      now,
      leaseMs: 3_000,
      onLeader: () => events.push("b:leader"),
      onFollower: () => events.push("b:follower"),
    });
    first.start();
    second.start();
    expect(first.isLeader()).toBe(true);
    expect(second.isLeader()).toBe(false);

    clock += 1_000;
    first.tick();
    second.tick();
    expect(first.isLeader()).toBe(true);
    expect(second.isLeader()).toBe(false);

    // tab-a stops renewing; the lease expires and tab-b claims it.
    clock += 5_000;
    second.tick();
    expect(second.isLeader()).toBe(true);
    first.tick();
    expect(first.isLeader()).toBe(false);
    expect(events).toContain("b:leader");
    expect(events).toContain("a:follower");
    first.stop();
    second.stop();
  });
});
