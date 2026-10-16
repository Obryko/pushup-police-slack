import { assertEquals, assertThrows } from "@std/assert";
import {
  DEFAULT_SPRINT_START,
  defaultConfig,
  periodRange,
  validateSprintConfig,
} from "./periods.ts";
import { DEFAULT_ECONOMY } from "./economy.ts";
import { DEFAULT_SPRINT_DAYS } from "./types.ts";

Deno.test("defaultConfig returns channel config with default sprint settings", () => {
  const config = defaultConfig("C12345");
  assertEquals(config, {
    ...DEFAULT_ECONOMY,
    channel_id: "C12345",
    sprint_start: DEFAULT_SPRINT_START,
    sprint_length_days: DEFAULT_SPRINT_DAYS,
  });
});

Deno.test("defaultConfig rejects invalid channel_id", () => {
  assertThrows(() => defaultConfig(""), Error);
});

Deno.test("validateSprintConfig accepts valid dates and lengths", () => {
  assertEquals(validateSprintConfig("2026-01-05", 14), {
    sprint_start: "2026-01-05",
    sprint_length_days: 14,
  });
  // Leap year Feb 29
  assertEquals(validateSprintConfig("2024-02-29", 1), {
    sprint_start: "2024-02-29",
    sprint_length_days: 1,
  });
  // Maximum allowed length (90)
  assertEquals(validateSprintConfig("2026-12-31", 90), {
    sprint_start: "2026-12-31",
    sprint_length_days: 90,
  });
});

Deno.test("validateSprintConfig rejects invalid calendar dates", () => {
  // 2026 is not a leap year: Feb 29 does not exist
  assertThrows(() => validateSprintConfig("2026-02-29", 14), Error);
  // Feb 30 never exists
  assertThrows(() => validateSprintConfig("2026-02-30", 14), Error);
  // April 31 does not exist
  assertThrows(() => validateSprintConfig("2026-04-31", 14), Error);
  // Month out of range
  assertThrows(() => validateSprintConfig("2026-13-01", 14), Error);
  assertThrows(() => validateSprintConfig("2026-00-10", 14), Error);
  // Malformed date strings and non-strings
  assertThrows(() => validateSprintConfig("not-a-date", 14), Error);
  assertThrows(() => validateSprintConfig("2026/01/05", 14), Error);
  assertThrows(() => validateSprintConfig(null, 14), Error);
  assertThrows(() => validateSprintConfig(undefined, 14), Error);
  assertThrows(() => validateSprintConfig(12345, 14), Error);
});

Deno.test("validateSprintConfig rejects invalid sprint lengths (0, 1.5, 91, etc.)", () => {
  assertThrows(() => validateSprintConfig("2026-01-05", 0), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", 1.5), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", 91), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", -1), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", NaN), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", "14"), Error);
  assertThrows(() => validateSprintConfig("2026-01-05", null), Error);
});

Deno.test("periodRange week covers Monday 00:00 UTC through next Monday 00:00 UTC", () => {
  const config = defaultConfig("C1");

  // Mid-week Wednesday 2026-10-14 15:30:00 UTC
  const midWeek = new Date("2026-10-14T15:30:00.000Z");
  const rangeMid = periodRange("week", midWeek, config);
  assertEquals(rangeMid, {
    start: new Date("2026-10-12T00:00:00.000Z"),
    end: new Date("2026-10-19T00:00:00.000Z"),
    label: "Week of 2026-10-12",
  });
});

Deno.test("periodRange week boundaries: Sunday 23:59:59.999 vs Monday 00:00:00.000", () => {
  const config = defaultConfig("C1");

  // Sunday 2026-10-18 at 23:59:59.999 UTC belongs to week of 2026-10-12
  const sundayEnd = new Date("2026-10-18T23:59:59.999Z");
  const rangeSunday = periodRange("week", sundayEnd, config);
  assertEquals(rangeSunday, {
    start: new Date("2026-10-12T00:00:00.000Z"),
    end: new Date("2026-10-19T00:00:00.000Z"),
    label: "Week of 2026-10-12",
  });

  // Monday 2026-10-19 at 00:00:00.000 UTC begins the next week
  const mondayStart = new Date("2026-10-19T00:00:00.000Z");
  const rangeMonday = periodRange("week", mondayStart, config);
  assertEquals(rangeMonday, {
    start: new Date("2026-10-19T00:00:00.000Z"),
    end: new Date("2026-10-26T00:00:00.000Z"),
    label: "Week of 2026-10-19",
  });
});

Deno.test("periodRange sprint boundaries incl. exact start/end instants", () => {
  const config = {
    ...defaultConfig("C1"),
    sprint_start: "2026-01-05",
    sprint_length_days: 14,
  };

  // Exact sprint 0 start: 2026-01-05T00:00:00.000Z
  const exactStart = new Date("2026-01-05T00:00:00.000Z");
  const rangeStart = periodRange("sprint", exactStart, config);
  assertEquals(rangeStart, {
    start: new Date("2026-01-05T00:00:00.000Z"),
    end: new Date("2026-01-19T00:00:00.000Z"),
    label: "Sprint 2026-01-05 \u2013 2026-01-18",
  });

  // 1ms before sprint 0 start: 2026-01-04T23:59:59.999Z belongs to sprint -1
  const beforeStart = new Date("2026-01-04T23:59:59.999Z");
  const rangeBefore = periodRange("sprint", beforeStart, config);
  assertEquals(rangeBefore, {
    start: new Date("2025-12-22T00:00:00.000Z"),
    end: new Date("2026-01-05T00:00:00.000Z"),
    label: "Sprint 2025-12-22 \u2013 2026-01-04",
  });

  // 1ms before sprint 0 end: 2026-01-18T23:59:59.999Z belongs to sprint 0
  const beforeEnd = new Date("2026-01-18T23:59:59.999Z");
  const rangeBeforeEnd = periodRange("sprint", beforeEnd, config);
  assertEquals(rangeBeforeEnd, {
    start: new Date("2026-01-05T00:00:00.000Z"),
    end: new Date("2026-01-19T00:00:00.000Z"),
    label: "Sprint 2026-01-05 \u2013 2026-01-18",
  });

  // Exact sprint 0 end: 2026-01-19T00:00:00.000Z belongs to sprint 1
  const exactEnd = new Date("2026-01-19T00:00:00.000Z");
  const rangeEnd = periodRange("sprint", exactEnd, config);
  assertEquals(rangeEnd, {
    start: new Date("2026-01-19T00:00:00.000Z"),
    end: new Date("2026-02-02T00:00:00.000Z"),
    label: "Sprint 2026-01-19 \u2013 2026-02-01",
  });
});

Deno.test("periodRange sprint with custom length (7 days)", () => {
  const config = {
    ...defaultConfig("C1"),
    sprint_start: "2026-10-05",
    sprint_length_days: 7,
  };

  const now = new Date("2026-10-08T12:00:00.000Z");
  const range = periodRange("sprint", now, config);
  assertEquals(range, {
    start: new Date("2026-10-05T00:00:00.000Z"),
    end: new Date("2026-10-12T00:00:00.000Z"),
    label: "Sprint 2026-10-05 \u2013 2026-10-11",
  });
});

Deno.test("periodRange sprint when now is well before sprint_start (floor division)", () => {
  const config = {
    ...defaultConfig("C1"),
    sprint_start: "2026-01-05",
    sprint_length_days: 14,
  };

  // 2025-11-15 is several sprints prior to 2026-01-05
  const now = new Date("2025-11-15T10:00:00.000Z");
  const range = periodRange("sprint", now, config);
  // Sprints prior:
  // -1: 2025-12-22 to 2026-01-05
  // -2: 2025-12-08 to 2025-12-22
  // -3: 2025-11-24 to 2025-12-08
  // -4: 2025-11-10 to 2025-11-24 -> 2025-11-15 falls in sprint -4
  assertEquals(range, {
    start: new Date("2025-11-10T00:00:00.000Z"),
    end: new Date("2025-11-24T00:00:00.000Z"),
    label: "Sprint 2025-11-10 \u2013 2025-11-23",
  });
});

Deno.test("periodRange quarter boundaries: Mar 31 / Apr 1 and Dec 31 / Jan 1", () => {
  const config = defaultConfig("C1");

  // Q1 end instant: 2026-03-31T23:59:59.999Z
  const q1End = new Date("2026-03-31T23:59:59.999Z");
  assertEquals(periodRange("quarter", q1End, config), {
    start: new Date("2026-01-01T00:00:00.000Z"),
    end: new Date("2026-04-01T00:00:00.000Z"),
    label: "Q1 2026",
  });

  // Q2 start instant: 2026-04-01T00:00:00.000Z
  const q2Start = new Date("2026-04-01T00:00:00.000Z");
  assertEquals(periodRange("quarter", q2Start, config), {
    start: new Date("2026-04-01T00:00:00.000Z"),
    end: new Date("2026-07-01T00:00:00.000Z"),
    label: "Q2 2026",
  });

  // Q4 end instant: 2026-12-31T23:59:59.999Z
  const q4End = new Date("2026-12-31T23:59:59.999Z");
  assertEquals(periodRange("quarter", q4End, config), {
    start: new Date("2026-10-01T00:00:00.000Z"),
    end: new Date("2027-01-01T00:00:00.000Z"),
    label: "Q4 2026",
  });

  // Q1 of next year start instant: 2027-01-01T00:00:00.000Z
  const nextQ1Start = new Date("2027-01-01T00:00:00.000Z");
  assertEquals(periodRange("quarter", nextQ1Start, config), {
    start: new Date("2027-01-01T00:00:00.000Z"),
    end: new Date("2027-04-01T00:00:00.000Z"),
    label: "Q1 2027",
  });
});

Deno.test("periodRange all returns null start and end with 'All time' label", () => {
  const config = defaultConfig("C1");
  const now = new Date("2026-10-16T12:00:00.000Z");
  assertEquals(periodRange("all", now, config), {
    start: null,
    end: null,
    label: "All time",
  });
});
