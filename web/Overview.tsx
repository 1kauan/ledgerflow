import { useState } from "react";
import { ArrowDownLeft, Activity, Layers, ReceiptText, Wallet } from "lucide-react";
import { date, money, type Stats } from "./api";

export function Overview({ stats: s, days }: { stats: Stats; days: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const revenue = s.series.reduce((n, x) => n + x.revenue, 0);
  const max = Math.max(...s.series.map((x) => x.revenue), 100);
  const unit = 10 ** Math.floor(Math.log10(max)) / 4;
  const ceil = Math.ceil(max / unit) * unit;
  const total = s.approved + s.declined + s.pending;
  const a = (s.approved / (total || 1)) * 100,
    b = (s.pending / (total || 1)) * 100;
  const cards = [
    {
      title: "Receita mensal (MRR)",
      value: money(s.mrr),
      info: "Planos ativos mensalizados",
      Icon: Wallet,
    },
    {
      title: "Assinaturas ativas",
      value: s.active,
      info: "Exclui pausas e cancelamentos",
      Icon: Layers,
    },
    {
      title: "Faturas em aberto",
      value: s.outstanding,
      info: money(s.balance) + " a receber",
      Icon: ReceiptText,
    },
    {
      title: "Taxa de falhas",
      value: (s.failure * 100).toFixed(1).replace(".", ",") + "%",
      info: s.declined + " recusas em " + (s.approved + s.declined) + " respostas",
      Icon: Activity,
    },
  ];
  return (
    <>
      <div className="cards">
        {cards.map(({ title, value, info, Icon }, i) => (
          <section className="card" key={title}>
            <div className="between">
              {title}
              <span className={"symbol c" + i}>
                <Icon size={17} />
              </span>
            </div>
            <strong>{value}</strong>
            <small>{info}</small>
          </section>
        ))}
      </div>
      <div className="charts">
        <section className="card revenue">
          <div className="between">
            <h2>Receita recebida</h2>
            <span className="muted">
              <i className="dot purple" />
              Últimos {days} dias
            </span>
          </div>
          <strong>{money(revenue)}</strong>
          {revenue ? (
            <div className="plot" onMouseLeave={() => setHover(null)}>
              {[0, 1, 2, 3, 4].map((i) => {
                const v = (ceil * (4 - i)) / 400;
                return (
                  <div className="gridline" style={{ top: i * 25 + "%" }} key={i}>
                    <span>
                      {v >= 1000
                        ? Number((v / 1000).toFixed(1)).toLocaleString("pt-BR") + " mil"
                        : Number(v.toFixed(2))}
                    </span>
                  </div>
                );
              })}
              <div className="bars">
                {s.series.map((d, i) => (
                  <div
                    key={d.day}
                    onMouseEnter={() => setHover(i)}
                    className="bar"
                    title={date(d.day) + " • " + money(d.revenue)}
                  >
                    <div style={{ height: Math.max(1, (100 * d.revenue) / ceil) + "%" }} />
                    {(i % Math.ceil(days / 6) === 0 || i === days - 1) && (
                      <small>{date(d.day).slice(0, 5)}</small>
                    )}
                  </div>
                ))}
              </div>
              {hover !== null && s.series[hover] && (
                <div
                  className="tooltip"
                  style={{ left: Math.min(85, Math.max(15, ((hover + 0.5) / days) * 100)) + "%" }}
                >
                  {date(s.series[hover].day)} · {money(s.series[hover].revenue)}
                </div>
              )}
            </div>
          ) : (
            <div className="empty">
              <ArrowDownLeft />
              Sem recebimentos neste período.
            </div>
          )}
        </section>
        <section className="card distribution">
          <h2>Pagamentos</h2>
          <div
            className="donut"
            style={{
              background: total
                ? `conic-gradient(#13ab85 0 ${a}%,#f6b743 ${a}% ${a + b}%,#f46b79 ${a + b}% 100%)`
                : "#ebedf4",
            }}
          >
            <div>
              <strong>{total}</strong>
              <small>Tentativas</small>
            </div>
          </div>
          {["Aprovados", "Pendentes", "Recusados"].map((label, i) => (
            <div className="between legend" key={label}>
              <span>
                <i className={"dot d" + i} />
                {label}
              </span>
              <b>{[s.approved, s.pending, s.declined][i]}</b>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
