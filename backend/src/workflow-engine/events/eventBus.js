const { Subject, defer, finalize } = require("rxjs");

/**
 * EventBus = the clean INPUT INTERFACE for events (sensor data, etc.).
 *
 * The engine never knows where events come from. Anyone (the telemetry module,
 * the POST /api/events endpoint, a test) calls  eventBus.publish(event).
 * Every running execution subscribes to  eventBus.events$.
 *
 * Event envelope:  { type: "sensor_data", data: { temperature: 45 }, timestamp?, source? }
 *
 * A Subject is a "hot" Observable: it is both something you can push values into
 * (.next) and something you can subscribe to. Subscribers only see events that
 * arrive AFTER they subscribe.
 */
class EventBus {
  #subject = new Subject();
  #subscribers = 0;

  // defer + finalize give us a live subscriber count, which lets us PROVE in tests
  // that stopping an execution really releases its subscription.
  events$ = defer(() => {
    this.#subscribers += 1;
    return this.#subject.asObservable();
  }).pipe(
    finalize(() => {
      this.#subscribers -= 1;
    })
  );

  publish(event) {
    this.#subject.next(event);
  }

  get subscriberCount() {
    return this.#subscribers;
  }

  // Completing the bus makes every running execution finish as COMPLETED.
  complete() {
    this.#subject.complete();
  }
}

module.exports = { EventBus, eventBus: new EventBus() };
