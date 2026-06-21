import { EventEmitter } from "events";

/**
 * In-process pub/sub for trip status changes.
 *
 * When a trip transitions to a new status the mutation route calls
 * `tripEvents.emit(tripId)`.  The SSE endpoint subscribes per-trip and
 * writes an event to every connected client for that trip.
 *
 * EventEmitter default max-listeners warning fires at 10. Each open SSE
 * connection adds one listener per trip, so we raise the cap to 100 per
 * trip to avoid noisy warnings without hiding real leaks.
 */
class TripEventEmitter extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(100);
  }

  /** Notify all SSE subscribers that trip `tripId` changed status. */
  notifyStatusChange(tripId: number): void {
    this.emit(`trip:${tripId}`);
  }

  /** Subscribe to status-change events for a specific trip. */
  onStatusChange(tripId: number, listener: () => void): void {
    this.on(`trip:${tripId}`, listener);
  }

  /** Unsubscribe from status-change events for a specific trip. */
  offStatusChange(tripId: number, listener: () => void): void {
    this.off(`trip:${tripId}`, listener);
  }
}

export const tripEvents = new TripEventEmitter();
