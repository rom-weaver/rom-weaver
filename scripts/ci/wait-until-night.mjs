#!/usr/bin/env node

// Holds a scheduled test run until 3 AM in New York, so the tests finish before the working day.
// GitHub often starts a schedule hours late, so each cron is set to the evening before and this step
// takes up the rest of the time. A run that starts after 3 AM goes ahead at once: late tests are
// better than none.

import process from "node:process";
import { pathToFileURL } from "node:url";

export const NIGHT = { hour: 3, timeZone: "America/New_York" };
// From this local hour a run is early for the next night. Before it, the run is late for this one.
const EVENING_HOUR = 19;
// A GitHub-hosted job stops after 6 hours, and the tests in the same job need the last one.
export const MAX_WAIT_MINUTES = 300;
const POLL_MINUTES = 10;
const MINUTE_MS = 60_000;

/** Minutes from `now` until the night's start, or 0 when that has passed. */
export function minutesUntilNight(now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NIGHT.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const [hour, minute] = ["hour", "minute"].map((type) =>
    Number(parts.find((part) => part.type === type).value),
  );
  if (hour >= NIGHT.hour && hour < EVENING_HOUR) return 0;
  return (((NIGHT.hour - hour + 24) % 24) * 60) - minute;
}

/** Sleeps until the night starts. The clock is read again after each nap, so a clock change is seen. */
export async function waitUntilNight({ clock, sleep, log }) {
  const deadline = clock() + MAX_WAIT_MINUTES * MINUTE_MS;
  for (;;) {
    const left = Math.min(minutesUntilNight(clock()), Math.ceil((deadline - clock()) / MINUTE_MS));
    if (left <= 0) break;
    log(`${left} minutes until the tests start`);
    await sleep(Math.min(left, POLL_MINUTES) * MINUTE_MS);
  }
  log("starting the tests");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await waitUntilNight({
    clock: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => process.stdout.write(`${line}\n`),
  });
}
