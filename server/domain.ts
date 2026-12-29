import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export class Problem extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 429 | 413,
    public code: string,
  ) {
    super(code);
  }
}
export const uuid = z.uuid();
const name = z.string().trim().min(2).max(80);
const email = z.email().max(150).toLowerCase();
const payment = {
  invoice_id: uuid,
  outcome: z.enum(["approved", "declined", "pending"]),
  request_id: uuid,
};
export const input = {
  login: z.strictObject({ email, password: z.string().min(1).max(128) }),
  customers: z.strictObject({ name, email }),
  plans: z.strictObject({
    name,
    cents: z.int().min(1).max(100_000_000),
    cadence: z.enum(["monthly", "annual"]),
  }),
  subscriptions: z.strictObject({ customer_id: uuid, plan_id: uuid }),
  transition: z.strictObject({ action: z.enum(["pause", "resume", "cancel"]) }),
  invoices: z.strictObject({ subscription_id: uuid }),
  payments: z.strictObject(payment),
  webhook: z.strictObject({ ...payment, org: uuid }),
  jobs: z.strictObject({ invoice_id: uuid, simulate_fault: z.boolean() }),
};
export type Payment = z.infer<typeof input.payments>;
export type Action = z.infer<typeof input.transition>["action"];
export type Principal = { org: string; id: string | null };
export function transition(state: string, action: Action) {
  if (state === "active" && action === "pause") return "paused";
  if (state === "paused" && action === "resume") return "active";
  if ((state === "active" || state === "paused") && action === "cancel") return "canceled";
  throw new Problem(409, "invalid_transition");
}
export function delaySeconds(attempt: number) {
  return Math.min(300, 5 * 2 ** (attempt - 1));
}
export function sign(key: string, time: string, raw: string) {
  return createHmac("sha256", key)
    .update(time + "." + raw)
    .digest("hex");
}
export function verify(key: string, time: string, sig: string, raw: string, now = Date.now()) {
  if (
    !/^\d{10}$/.test(time) ||
    Math.abs(now / 1000 - Number(time)) > 300 ||
    !/^[a-f0-9]{64}$/.test(sig)
  )
    return false;
  return timingSafeEqual(Buffer.from(sign(key, time, raw), "hex"), Buffer.from(sig, "hex"));
}
