import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { api, asCents, cadence, money, type Row, type Result } from "./api";

export const actions: Record<string, string> = {
  customers: "Novo cliente",
  plans: "Novo plano",
  subscriptions: "Nova assinatura",
  pause: "Pausar assinatura",
  resume: "Retomar assinatura",
  cancel: "Cancelar assinatura",
  issue: "Emitir fatura",
  pay: "Simular pagamento",
  replay: "Reprocessar tarefa",
};
const help: Record<string, string> = {
  pause: "Novas faturas ficam suspensas até a retomada.",
  resume: "A cobrança volta ao ciclo atual, sem retroativos.",
  cancel:
    "Esta ação é definitiva. Faturas emitidas e tarefas de pagamento existentes continuam válidas.",
  issue: "Será gerada uma única fatura para o período atual, com o valor integral do plano.",
  replay: "A falha simulada será desativada e a tarefa voltará para a fila.",
  subscriptions:
    "Emita a primeira fatura na tela Assinaturas. As próximas serão geradas automaticamente.",
};
function Picker({ resource }: { resource: "plans" | "customers" }) {
  const [items, setItems] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        api<Result>(resource + "?limit=100&q=" + encodeURIComponent(q))
          .then((data) => {
            if (live) {
              setItems(data.items);
              setError(false);
            }
          })
          .catch(() => {
            if (live) setError(true);
          }),
      160,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, resource]);
  return (
    <div className="picker">
      {resource === "plans" ? "Plano" : "Cliente"}
      <input
        aria-label={resource === "plans" ? "Filtrar planos" : "Filtrar clientes"}
        placeholder="Filtrar opções"
        maxLength={80}
        onChange={(e) => {
          setQ(e.target.value);
          setItems([]);
        }}
      />
      <select
        aria-label={resource === "plans" ? "Plano" : "Cliente"}
        name={resource === "plans" ? "plan_id" : "customer_id"}
        required
        defaultValue=""
        key={q}
      >
        <option value="">
          {error ? "Erro ao buscar" : items.length ? "Selecione…" : "Sem opções disponíveis"}
        </option>
        {items.map((r) => (
          <option value={r.id} key={r.id}>
            {r.name} · {resource === "plans" ? money(r.cents) + " " + cadence(r.cadence) : r.email}
          </option>
        ))}
      </select>
    </div>
  );
}
export function Form({
  name,
  row,
  close,
  done,
}: {
  name: string;
  row?: Row;
  close: () => void;
  done: (msg: string) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    let path = name;
    let payload: unknown = data;
    if (name === "plans")
      payload = { name: data.name, cadence: data.cadence, cents: asCents(data.price) };
    if (row) {
      if (name === "issue") {
        path = "invoices";
        payload = { subscription_id: row.id };
      } else if (name === "pay") {
        const queue = ["queued", "fault"].includes(data.outcome);
        path = queue ? "jobs" : "payments";
        payload = queue
          ? { invoice_id: row.id, simulate_fault: data.outcome === "fault" }
          : { invoice_id: row.id, outcome: data.outcome, request_id: requestId };
      } else if (name === "replay") path = "jobs/" + row.id + "/replay";
      else {
        path = "subscriptions/" + row.id + "/transition";
        payload = { action: name };
      }
    }
    try {
      await api(path, payload);
      done(
        path === "jobs"
          ? "Tarefa adicionada à fila."
          : path === "invoices"
            ? "Fatura emitida. Consulte Faturas."
            : "Operação concluída.",
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="form-title"
    >
      <form onSubmit={save}>
        <div className="between">
          <h2 id="form-title">{actions[name]}</h2>
          <button type="button" disabled={busy} onClick={close} aria-label="Fechar">
            <X />
          </button>
        </div>
        {row && (
          <b>
            {row.customer
              ? row.customer + " · " + row.plan
              : "FAT-" + String(row.number).padStart(4, "0")}
            {row.cents ? " · " + money(row.cents) : ""}
          </b>
        )}
        {help[name] && <p>{help[name]}</p>}
        {["customers", "plans"].includes(name) && (
          <label>
            Nome
            <input required minLength={2} maxLength={80} name="name" />
          </label>
        )}
        {name === "customers" && (
          <label>
            E-mail
            <input required type="email" name="email" placeholder="contato@example.test" />
          </label>
        )}
        {name === "plans" && (
          <>
            <label>
              Valor em reais
              <input
                name="price"
                required
                inputMode="decimal"
                pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                placeholder="149,90"
              />
            </label>
            <label>
              Periodicidade
              <select name="cadence">
                <option value="monthly">Mensal</option>
                <option value="annual">Anual</option>
              </select>
            </label>
          </>
        )}
        {name === "subscriptions" && (
          <>
            <Picker resource="customers" />
            <Picker resource="plans" />
          </>
        )}
        {name === "pay" && (
          <>
            <label>
              Resultado da simulação
              <select name="outcome">
                <option value="approved">Aprovado</option>
                <option value="declined">Recusado</option>
                <option value="pending">Pendente</option>
                <option value="queued">Fila · Aprovar em segundo plano</option>
                <option value="fault">Fila · Simular indisponibilidade</option>
              </select>
            </label>
            <p>A indisponibilidade gera até três tentativas. Acompanhe em Fila de tarefas.</p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy} className={"primary " + (name === "cancel" ? "red" : "")}>
          {busy ? "Salvando…" : name === "cancel" ? "Confirmar cancelamento" : "Confirmar"}
        </button>
      </form>
    </dialog>
  );
}
