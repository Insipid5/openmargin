/**
 * Keeps the demo ending "today": `refresh(db)` re-runs `ensure` when the demo's calendar day
 * (`dayOf(now())`) differs from the day it last ran for. Concurrent callers share one run; a
 * failed run is retried by the next call.
 */
export function demoRefresher<D>(ensure: (db: D) => Promise<void>, dayOf: (d: Date) => string, now: () => Date = () => new Date()) {
  let seededDay: string | undefined;
  let inFlight: { day: string; promise: Promise<void> } | undefined;
  return {
    async refresh(db: D): Promise<void> {
      const day = dayOf(now());
      if (day === seededDay) return;
      if (inFlight?.day !== day) {
        const promise = ensure(db).then(
          () => {
            seededDay = day;
            if (inFlight?.promise === promise) inFlight = undefined;
          },
          (err) => {
            if (inFlight?.promise === promise) inFlight = undefined;
            throw err;
          },
        );
        inFlight = { day, promise };
      }
      return inFlight.promise;
    },
    get seededDay() {
      return seededDay;
    },
  };
}
