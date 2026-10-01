/**
 * CircuitBreaker — Resilience state machine for API rate-limiting and failure cooldowns.
 * Zero non-null assertions (!).
 */

export class CircuitBreaker {
  private blockedUntilTs = 0;

  constructor(private readonly defaultCooldownMs = 5 * 60 * 1000) {}

  /**
   * Checks if the circuit breaker is currently OPEN (blocking requests).
   */
  isOpen(): boolean {
    return Date.now() < this.blockedUntilTs;
  }

  /**
   * Trips the circuit breaker for the specified duration (or default).
   */
  trip(durationMs = this.defaultCooldownMs): void {
    this.blockedUntilTs = Date.now() + durationMs;
  }

  /**
   * Resets the circuit breaker to CLOSED (allowing requests).
   */
  reset(): void {
    this.blockedUntilTs = 0;
  }

  get blockedUntil(): number | null {
    return this.isOpen() ? this.blockedUntilTs : null;
  }
}
