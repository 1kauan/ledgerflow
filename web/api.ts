import type { Resource } from "../server/queries";
export type Page = Resource | "overview";
export type Account = {
  email: string;
  org: string;
  organization: string;
  role: "admin" | "viewer";
};
export type Row = {
  id: string;
  name: string;
  email: string;
  number: string;
  customer: string;
  plan: string;
  cadence: string;
  status: string;
  outcome: string;
  created_at: string;
  period: string;
  cents: number;
  kind: string;
  entity_id: string;
  source: string;
  run_at: string;
  attempts: number;
  invoice_id: string;
};
export type Result = { items: Row[]; has_more: boolean; page: number };
export type Stats = {
  mrr: number;
  active: number;
  outstanding: number;
  balance: number;
  failure: number;
  approved: number;
  pending: number;
  declined: number;
  series: { day: string; revenue: number }[];
};
export const money = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n / 100);
export const date = (d: string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "UTC" });
export const stamp = (d: string) =>
  new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" });
export const cadence = (s: string) => (s === "annual" ? "Anual" : "Mensal");
const messages: Record<string, string> = {
  invalid_login: "Confira o e-mail e a senha.",
  invalid_transition: "Transição indisponível. Atualize a lista.",
  already_paid: "Esta fatura já foi paga.",
  already_issued: "Já existe uma fatura para este período.",
  conflict: "Registro duplicado. Verifique os dados.",
  validation: "Verifique os dados preenchidos.",
  not_found: "Registro não encontrado.",
  forbidden: "Acesso somente para leitura.",
  rate_limit: "Muitas tentativas. Aguarde um minuto.",
  inactive_subscription: "A assinatura não está ativa.",
  not_failed: "Apenas falhas definitivas podem ser reprocessadas.",
};
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (response.status === 401 && path !== "login" && path !== "me")
    window.dispatchEvent(new Event("expired"));
  const result = await response.json();
  if (!response.ok) throw Error(messages[result.error] ?? "Não foi possível concluir a operação.");
  return result as T;
}
export const titles = {
  overview: "Visão geral",
  customers: "Clientes",
  plans: "Planos",
  subscriptions: "Assinaturas",
  invoices: "Faturas",
  payments: "Pagamentos",
  events: "Eventos",
  jobs: "Fila de tarefas",
};
export const labels: Record<string, string> = {
  paid: "Paga",
  open: "Em aberto",
  queued: "Na fila",
  failed: "Falhou",
  skipped: "Ignorada",
  done: "Concluída",
  active: "Ativa",
  paused: "Pausada",
  canceled: "Cancelada",
  approved: "Aprovado",
  pending: "Pendente",
  declined: "Recusado",
};
export function asCents(s: string) {
  const [whole, fraction = ""] = s.replace(",", ".").split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
