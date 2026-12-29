import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CreditCard,
  Layers,
  LayoutGrid,
  ListRestart,
  LogOut,
  Menu,
  Package,
  Plus,
  ReceiptText,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import { api, titles, type Account, type Page, type Row, type Result, type Stats } from "./api";
import { Overview } from "./Overview";
import { Table } from "./Table";
import { Form, actions } from "./Form";
import "./styles.css";

const icons = {
  overview: LayoutGrid,
  customers: Users,
  plans: Package,
  subscriptions: Layers,
  invoices: ReceiptText,
  payments: CreditCard,
  events: Activity,
  jobs: ListRestart,
};
function Brand() {
  return (
    <div className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <path fill="#af9eff" d="M3 9 17 2l12 6-14 7z" />
        <path fill="#8864ff" d="m3 13 12 6 14-7v6l-14 7-12-6z" />
        <path fill="#6341ec" d="m3 22 12 6 14-7v4l-14 7-12-6z" />
      </svg>
      LedgerFlow
    </div>
  );
}
function Login({ enter }: { enter: () => void }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("login", Object.fromEntries(new FormData(e.currentTarget)));
      enter();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <section>
        <Brand />
        <div className="login-copy">
          <small>AMBIENTE DE DEMONSTRAÇÃO</small>
          <h1>
            Cobranças
            <br />
            recorrentes<span>.</span>
          </h1>
          <p>Explore o ciclo de uma assinatura, da primeira fatura ao último pagamento.</p>
        </div>
        <span>Dados fictícios · Nenhuma transação real</span>
      </section>
      <form onSubmit={login}>
        <h1>Acessar painel</h1>
        <p>Escolha uma conta de demonstração.</p>
        <label>
          Conta
          <select name="email">
            <option value="admin@nebula.test">Nébula Labs · Administrador</option>
            <option value="viewer@nebula.test">Nébula Labs · Leitura</option>
            <option value="admin@orbita.test">Órbita Dev · Administrador</option>
          </select>
        </label>
        <label>
          Senha
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            defaultValue="ledger-demo"
            required
          />
        </label>
        <small>Senha de teste · ledger-demo</small>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Entrando…" : "Entrar na demo"}
          <ChevronRight />
        </button>
        <a href="/docs">
          <BookOpen size={16} /> Documentação da API
        </a>
      </form>
    </main>
  );
}
function current(): Page {
  const hash = location.hash.slice(1);
  return Object.hasOwn(titles, hash) ? (hash as Page) : "overview";
}
function Panel({ account, logout }: { account: Account; logout: () => void }) {
  const [page, setPage] = useState(current),
    [days, setDays] = useState(30),
    [num, setNum] = useState(1),
    [query, setQuery] = useState("");
  const [mobile, setMobile] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [modal, setModal] = useState<{ name: string; row?: Row } | null>(null);
  const [stats, setStats] = useState<Stats>(),
    [list, setList] = useState<Result>();
  const [error, setError] = useState(""),
    [toast, setToast] = useState("");
  const admin = account.role === "admin",
    overview = page === "overview";
  const create = overview ? "subscriptions" : page;
  useEffect(() => {
    const change = () => {
      setList(undefined);
      setPage(current());
      setQuery("");
      setNum(1);
      setMobile(false);
      setModal(null);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [records, metrics] = await Promise.all([
          api<Result>(
            (overview ? "invoices" : page) +
              "?page=" +
              num +
              "&limit=" +
              (overview ? 5 : 10) +
              "&q=" +
              encodeURIComponent(query),
          ),
          overview ? api<Stats>("dashboard?days=" + days) : undefined,
        ]);
        if (live) {
          setList(records);
          setStats(metrics);
          setError("");
        }
      } catch {
        if (live) setError("Falha ao carregar. Tente atualizar os dados.");
      }
    };
    const timer = setTimeout(load, query ? 200 : 0);
    const update = setInterval(load, page === "jobs" ? 3000 : 30000);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(update);
    };
  }, [days, num, overview, page, query, refresh]);
  return (
    <div className="shell">
      {mobile && (
        <button className="backdrop" aria-label="Fechar menu" onClick={() => setMobile(false)} />
      )}
      <aside className={mobile ? "show" : ""}>
        <Brand />
        {mobile && (
          <button
            className="close-nav"
            aria-label="Fechar navegação"
            onClick={() => setMobile(false)}
          >
            <X size={16} />
          </button>
        )}
        <div className="org">
          <i>{account.organization[0]}</i>
          <div>
            <b>{account.organization}</b>
            <small>Organização</small>
          </div>
        </div>
        <nav>
          {(Object.keys(icons) as Page[]).map((key) => {
            const Icon = icons[key];
            return (
              <div key={key}>
                {(key === "overview" || key === "events") && (
                  <small>{key === "overview" ? "GESTÃO" : "OPERAÇÕES"}</small>
                )}
                <a
                  className={page === key ? "selected" : ""}
                  href={"#" + key}
                  onClick={() => setMobile(false)}
                >
                  <Icon size={18} />
                  {titles[key]}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="account">
          <div>
            <b>{admin ? "Administrador" : "Somente leitura"}</b>
            <small>{account.email}</small>
          </div>
          <button
            aria-label="Sair"
            title="Sair"
            onClick={() =>
              api("logout", {})
                .then(logout)
                .catch(() => setError("Não foi possível sair."))
            }
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button className="hamburger" aria-label="Menu" onClick={() => setMobile(true)}>
            <Menu />
          </button>
          <span className="crumb">
            Painel <ChevronRight size={14} />
          </span>
          {titles[page]}
          <div className="right">
            <span className="demo">
              <i className="dot" />
              Demo
            </span>
            <a href="/docs" target="_blank" rel="noreferrer">
              API
              <ArrowUpRight size={15} />
            </a>
          </div>
        </header>
        <div className="content">
          <div className="between heading">
            <h1>{titles[page]}</h1>
            <div className="tools">
              <button
                className="outline refresh"
                aria-label="Atualizar"
                onClick={() => setRefresh((r) => r + 1)}
              >
                <RefreshCw size={15} />
              </button>
              {overview && (
                <label className="period">
                  <CalendarDays size={16} />
                  <select
                    aria-label="Período"
                    value={days}
                    onChange={(e) => setDays(+e.target.value)}
                  >
                    {[7, 30, 90].map((d) => (
                      <option value={d} key={d}>
                        Últimos {d} dias
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {admin && actions[create] && (
                <button className="primary" onClick={() => setModal({ name: create })}>
                  <Plus size={17} />
                  {actions[create]}
                </button>
              )}
            </div>
          </div>
          {error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : !list ? (
            <div className="empty" role="status">
              Carregando…
            </div>
          ) : (
            <>
              {overview && stats && <Overview stats={stats} days={days} />}
              <Table
                page={page}
                result={list}
                admin={admin}
                open={(name, row) => setModal({ name, row })}
                move={setNum}
                search={(q) => {
                  setQuery(q);
                  setNum(1);
                }}
              />
            </>
          )}
        </div>
      </main>
      {modal && (
        <Form
          {...modal}
          close={() => setModal(null)}
          done={(msg) => {
            setModal(null);
            setRefresh((r) => r + 1);
            setToast(msg);
          }}
        />
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
          <button aria-label="Dispensar" onClick={() => setToast("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
function App() {
  const [user, setUser] = useState<Account | null>();
  const load = () => {
    void api<Account>("me")
      .then(setUser)
      .catch(() => setUser(null));
  };
  useEffect(() => {
    load();
    const expired = () => setUser(null);
    window.addEventListener("expired", expired);
    return () => window.removeEventListener("expired", expired);
  }, []);
  if (user === undefined) return null;
  return user ? (
    <Panel
      account={user}
      logout={() => {
        location.hash = "";
        setUser(null);
      }}
    />
  ) : (
    <Login enter={load} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
