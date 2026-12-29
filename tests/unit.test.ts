import { test, expect } from "bun:test";
import { delaySeconds, input, sign, transition, verify } from "../server/domain";

test("only explicit transitions, cancellation is final", () => {
  expect(transition("active", "pause")).toBe("paused");
  expect(transition("paused", "resume")).toBe("active");
  expect(transition("paused", "cancel")).toBe("canceled");
  for (const action of ["cancel", "pause", "resume"] as const)
    expect(() => transition("canceled", action)).toThrow();
  expect(() => transition("active", "resume")).toThrow();
});
test("BRL accepts integer cents only", () => {
  for (const cents of [0, -1, 2.5, 100000001, NaN, Infinity, "12", null])
    expect(input.plans.safeParse({ name: "Pro", cadence: "monthly", cents }).success).toBe(false);
  for (const cents of [1, 100000000])
    expect(input.plans.safeParse({ name: "Pro", cadence: "monthly", cents }).success).toBe(true);
});
test("signed exact bytes and timestamp tolerance", () => {
  const t = "1760000000",
    now = Number(t) * 1000,
    s = sign("test", t, "{}");
  expect(verify("test", t, s, "{}", now)).toBe(true);
  expect(verify("test", t, s, "{ }", now)).toBe(false);
  for (const delta of [-301000, 301000])
    expect(verify("test", t, s, "{}", now + delta)).toBe(false);
  expect(verify("test", t, "00", "{}", now)).toBe(false);
});
test("bounded retry delays", () => expect([1, 2, 10].map(delaySeconds)).toEqual([5, 10, 300]));
