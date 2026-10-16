import { assertEquals, assertThrows } from "@std/assert";
import {
  activityText,
  DEFAULT_ECONOMY,
  kmText,
  parseQuantity,
  rateText,
  step,
  toUnits,
  validateEconomy,
} from "./economy.ts";
import { defaultConfig, normalizeConfig } from "./periods.ts";

const config = defaultConfig("C1");

Deno.test("default rates match the spec", () => {
  assertEquals(toUnits(config, "pushups", 10), 10);
  assertEquals(toUnits(config, "squats", 20), 10);
  assertEquals(toUnits(config, "situps", 30), 10);
  assertEquals(toUnits(config, "running", 1000), 10);
});

Deno.test("conversion is exact and scales", () => {
  assertEquals(toUnits(config, "squats", 40), 20);
  assertEquals(toUnits(config, "running", 2000), 20);
  assertEquals(toUnits(config, "running", 100), 1);
  assertEquals(toUnits(config, "pushups", 7), 7);
});

Deno.test("amounts that would need rounding are rejected with the allowed step", () => {
  assertThrows(() => toUnits(config, "squats", 15), Error, "multiples of 2");
  assertThrows(() => toUnits(config, "situps", 31), Error, "multiples of 3");
  assertThrows(() => toUnits(config, "running", 150), Error, "0.1 km");
  assertEquals(step(config, "squats"), 2);
  assertEquals(step(config, "running"), 100);
});

Deno.test("custom rates change future conversions only", () => {
  const custom = { ...config, squats_per_10: 5 };
  assertEquals(toUnits(custom, "squats", 5), 10);
  assertEquals(toUnits(custom, "squats", 1), 2);
  assertEquals(toUnits(config, "squats", 20), 10); // old config untouched
});

Deno.test("parseQuantity reads whole reps and exact km", () => {
  assertEquals(parseQuantity("pushups", "25"), 25);
  assertEquals(parseQuantity("running", "2"), 2000);
  assertEquals(parseQuantity("running", "1.5"), 1500);
  assertEquals(parseQuantity("running", "0.125"), 125);
  assertThrows(() => parseQuantity("pushups", "2.5"));
  assertThrows(() => parseQuantity("running", "1.2345"));
  assertThrows(() => parseQuantity("running", "-1"));
  assertThrows(() => parseQuantity("squats", ""));
  assertThrows(() => parseQuantity("squats", "0"));
});

Deno.test("text helpers", () => {
  assertEquals(kmText(2000), "2 km");
  assertEquals(kmText(1250), "1.25 km");
  assertEquals(kmText(50), "0.05 km");
  assertEquals(
    activityText(config, "running", 2000, 20),
    "🏃 2 km running = 20 PU",
  );
  assertEquals(rateText(config, "squats"), "20 squats = 10 PU");
});

Deno.test("validateEconomy accepts defaults and reports per-field errors", () => {
  assertEquals(validateEconomy(DEFAULT_ECONOMY).value, DEFAULT_ECONOMY);
  const bad = validateEconomy({
    ...DEFAULT_ECONOMY,
    currency_name: "<!channel>",
    currency_symbol: "",
    squats_per_10: 0,
    fine_per_minute: 1.5,
  });
  assertEquals(bad.value, undefined);
  assertEquals(
    Object.keys(bad.errors).sort(),
    ["currency_name", "currency_symbol", "fine_per_minute", "squats_per_10"],
  );
});

Deno.test("normalizeConfig fills legacy sprint-only records", () => {
  const legacy = normalizeConfig("C1", {
    channel_id: "C1",
    sprint_start: "2026-03-02",
    sprint_length_days: 7,
  });
  assertEquals(legacy.sprint_length_days, 7);
  assertEquals(legacy.currency_symbol, "PU");
  assertEquals(legacy.fine_per_minute, 10);
});
