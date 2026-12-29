import { FolderOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { type Row, type Page, type Result, labels, money, date, stamp, cadence } from "./api";
import type { ReactNode } from "react";

const heads = {
  customers: ["Cliente", "E-mail", "Cadastro"],
  plans: ["Plano", "Periodicidade", "Valor"],
  subscriptions: ["Cliente", "Plano", "Valor", "Situação"],
  invoices: ["Fatura", "Cliente", "Plano", "Competência", "Valor", "Situação"],
  payments: ["Fatura", "Valor", "Origem", "Data (UTC)", "Resultado"],
  events: ["Evento", "Referência", "Data (UTC)"],
  jobs: ["Fatura", "Tentativas", "Execução (UTC)", "Situação"],
};
const badge = (state: string) => <span className={"badge " + state}>{labels[state]}</span>;
export function Table({
  page,
  result,
  admin,
  open,
  move,
  search,
}: {
  page: Page;
  result: Result;
  admin: boolean;
  open: (name: string, row: Row) => void;
  move: (n: number) => void;
  search: (s: string) => void;
}) {
  const type = page === "overview" ? "invoices" : page;
  const actions = admin && ["subscriptions", "invoices", "jobs"].includes(type);
  function cells(r: Row): ReactNode[] {
    const number = <b>FAT-{String(r.number).padStart(4, "0")}</b>;
    const customer = (
      <span className="customer">
        <i>{r.customer?.slice(0, 1)}</i>
        {r.customer}
      </span>
    );
    switch (type) {
      case "customers":
        return [<b key="name">{r.name}</b>, r.email, date(r.created_at)];
      case "plans":
        return [<b key="name">{r.name}</b>, cadence(r.cadence), money(r.cents)];
      case "subscriptions":
        return [
          customer,
          r.plan,
          money(r.cents) + " / " + (r.cadence === "annual" ? "ano" : "mês"),
          badge(r.status),
        ];
      case "invoices":
        return [number, customer, r.plan, date(r.period), money(r.cents), badge(r.status)];
      case "payments":
        return [number, money(r.cents), r.source, stamp(r.created_at), badge(r.outcome)];
      case "events":
        return [
          <code key="kind">{r.kind}</code>,
          <code key="entity">{r.entity_id}</code>,
          stamp(r.created_at),
        ];
      case "jobs":
        return [number, r.attempts + " / 3", stamp(r.run_at), badge(r.status)];
    }
  }
  function options(r: Row) {
    if (type === "subscriptions" && r.status !== "canceled")
      return (
        <>
          <button onClick={() => open(r.status === "active" ? "pause" : "resume", r)}>
            {r.status === "active" ? "Pausar" : "Retomar"}
          </button>
          {r.status === "active" && <button onClick={() => open("issue", r)}>Faturar</button>}
          <button className="danger" onClick={() => open("cancel", r)}>
            Cancelar
          </button>
        </>
      );
    if (type === "invoices" && r.status === "open")
      return <button onClick={() => open("pay", r)}>Simular</button>;
    if (type === "jobs" && r.status === "failed")
      return <button onClick={() => open("replay", r)}>Reprocessar</button>;
    return "—";
  }
  return (
    <section className="card table-card">
      <div className="between table-head">
        <h2>{page === "overview" ? "Faturas recentes" : "Registros"}</h2>
        {page === "overview" ? (
          <button className="link" onClick={() => (location.hash = "invoices")}>
            Ver todas →
          </button>
        ) : (
          <input
            key={page}
            className="search"
            type="search"
            aria-label="Pesquisar"
            placeholder="Buscar nos registros"
            onChange={(e) => search(e.target.value)}
          />
        )}
      </div>
      {result.items.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {heads[type].map((h) => (
                  <th key={h}>{h}</th>
                ))}
                {actions && <th>Ações</th>}
              </tr>
            </thead>
            <tbody>
              {result.items.map((r) => (
                <tr key={r.id}>
                  {cells(r).map((v, i) => (
                    <td key={heads[type][i]} data-label={heads[type][i]}>
                      {v}
                    </td>
                  ))}
                  {actions && (
                    <td className="actions" data-label="Ações">
                      {options(r)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <FolderOpen size={28} />
          Nenhum registro encontrado.<small>Confira a busca ou tente outra operação.</small>
        </div>
      )}
      {page !== "overview" && (
        <footer>
          <small>Página {result.page}</small>
          <button
            aria-label="Anterior"
            disabled={result.page === 1}
            onClick={() => move(result.page - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            aria-label="Próxima"
            disabled={!result.has_more}
            onClick={() => move(result.page + 1)}
          >
            <ChevronRight />
          </button>
        </footer>
      )}
    </section>
  );
}
