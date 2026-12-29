# LedgerFlow

**Português (Brasil)** | [English](README.en.md)

[![LedgerFlow CI](https://github.com/1kauan/ledgerflow/actions/workflows/ci.yml/badge.svg)](https://github.com/1kauan/ledgerflow/actions/workflows/ci.yml)

Sistema de faturamento recorrente multi-tenant, desenvolvido com **Bun, Hono, TypeScript, PostgreSQL, React e Vite**. O projeto simula a emissão de faturas, pagamentos, renovação de assinaturas, webhooks e recuperação de tarefas com falha. Cada organização possui dados isolados.

Projeto educacional de portfólio para estudar back-end de aplicações SaaS. Todos os valores são fictícios, em reais (BRL). Não há gateway de pagamentos, coleta de cartões nem movimentação de dinheiro. A interface está em português.

[Guia de estudo e entrevista](docs/ESTUDO.md) · [API HTTP](docs/API.md) · [Plano de deploy](docs/DEPLOY.md) · [Validação](docs/VALIDATION.md)

![Painel LedgerFlow com histórico de pagamentos e faturas da demonstração](docs/overview.jpg)

<details>
<summary>Controle de assinaturas e interface mobile</summary>

![Lista de assinaturas com ações de faturamento e controle de status](docs/subscriptions.jpg)

<img src="docs/mobile.jpg" alt="Painel mobile com faturas exibidas como cartões" width="330">
</details>

## Executar com Docker Compose

Na raiz do repositório, utilize Docker com Compose v2 e as portas locais 3000 e 55432 livres. A primeira compilação necessita de acesso ao Docker Hub e ao npm.

```sh
cp .env.example .env
docker compose up --build --wait
```

No PowerShell, utilize `Copy-Item .env.example .env` no lugar da primeira linha. Abra o [painel](http://127.0.0.1:3000), o [Swagger UI](http://127.0.0.1:3000/docs) ou o [OpenAPI em JSON](http://127.0.0.1:3000/openapi.json). O servidor executa as migrações ao iniciar e carrega dados de demonstração quando `DEMO_SEED=true`. Executar novamente o seed preserva os dados existentes.

```sh
docker compose logs -f app
docker compose --profile test run --rm --build checks
docker compose down
```

O banco é armazenado em um volume nomeado e permanece após o encerramento. O Compose configura o endereço interno do banco e a porta do contêiner. As portas expostas no host ficam vinculadas a loopback. A senha e a chave de assinatura de exemplo são valores públicos, utilizados apenas para demonstração local.

## Windows sem Docker

Com Bun 1.5.0 e as ferramentas do PostgreSQL 17 no PATH, execute no PowerShell a partir desta pasta, sem necessidade de administrador.

```powershell
.\scripts\demo.ps1 -Check
.\scripts\demo.ps1
```

Se os executáveis estiverem fora do PATH, informe `-BunExe` com o caminho para `bun.exe` e `-PgBin` com a pasta que contém `postgres.exe`, `pg_ctl.exe` e `initdb.exe`. Mantenha as pastas `lib` e `share` da distribuição PostgreSQL. O script cria um cluster local separado em `.local/pg`, na porta 55433, vinculada a loopback. Configura variáveis de demonstração somente para a sessão, instala dependências quando necessário e compila o cliente. Não inicia serviços do Windows. A primeira inicialização do banco pode levar um minuto.

Abra a [demonstração no Windows](http://127.0.0.1:3010) ou seu [Swagger](http://127.0.0.1:3010/docs). Para encerrar, pressione Ctrl+C no terminal. Evite executar duas instâncias ao mesmo tempo. O script usa valores públicos de demonstração e deve ser utilizado apenas em um computador local confiável.

Se o terminal for encerrado de forma inesperada e o cluster permanecer ativo, use a versão correspondente de `pg_ctl.exe -D .local/pg -m fast -w stop` na raiz do projeto. Durante a execução, o script altera a porta e a chave do webhook. Para reproduzir o exemplo separado do webhook por linha de comando, utilize a configuração padrão.

## Experimente o sistema

As três contas usam a senha `ledger-demo`. A interface já sugere um login de demonstração.

| E-mail | Organização | Acesso |
| --- | --- | --- |
| admin@nebula.test | Nébula Labs | Escrita, com dados de exemplo |
| viewer@nebula.test | Nébula Labs | Somente leitura |
| admin@orbita.test | Orbita Dev | Escrita, começa sem dados |

1. Explore o painel com dados de exemplo, altere o período do gráfico e consulte **Eventos**.
2. Saia, selecione Orbita Dev e cadastre um cliente fictício e um plano mensal de R$ 149,90. Use endereços com domínio `example.test`.
3. Crie uma assinatura e selecione **Faturar**. Repita a ação para conferir a prevenção de duplicidade.
4. Em **Faturas**, simule um pagamento recusado. A fatura permanece em aberto. Selecione **Fila → Simular indisponibilidade** na mesma fatura.
5. Observe a atualização automática da **Fila de tarefas**. Após três falhas, selecione **Reprocessar**. Isso remove a indisponibilidade simulada e enfileira uma nova tentativa. Confira **Pagamentos** e **Visão geral**: uma recusa, uma aprovação e R$ 149,90 recebidos.
6. Pause, reative e cancele a assinatura. Compare a receita recorrente mensal (MRR) com o valor efetivamente recebido.

## Desenvolvimento local

Utilize [Bun 1.5.0](https://bun.com/docs/installation) e PostgreSQL 17. O build do front-end com dependências travadas atende Windows x64, macOS x64/arm64 e Linux glibc x64/arm64. A URL padrão do banco pressupõe o banco do Compose. Se preferir, configure em `.env` um banco PostgreSQL vazio, com permissão para criar objetos e schemas de teste.

```sh
cp .env.example .env
docker compose up -d --wait db
bun install --frozen-lockfile --ignore-scripts
bun run migrate
bun run seed
bun run verify
bun run start
```

Se utilizar um PostgreSQL próprio, pule a linha do Docker. Para recarregamento automático, execute `bun run dev` e `bun run web` em terminais separados, no lugar de `bun run start`. Abra a URL do Vite exibida no terminal. O proxy de desenvolvimento espera a API na porta 3000. Em produção, o servidor entrega `dist/` e a API na mesma origem.

| Comando | Finalidade |
| --- | --- |
| `bun run unit` | Testes de domínio, sem banco de dados |
| `bun run integration` | Testes HTTP e de concorrência em schema PostgreSQL isolado |
| `bun run lint` / `bun run typecheck` | Linter do Bun sem avisos e verificação estrita de TypeScript |
| `bun run build` | Build de produção do cliente com Vite |
| `bun run verify` | Lint, typecheck, todos os testes e build |

Os testes de integração criam um schema aleatório `lf_test_*` e o removem ao finalizar. Utilize um banco descartável. O fluxo de integração contínua (CI) também compila e verifica a aplicação pelo Docker Compose.

## Arquitetura

```mermaid
flowchart TD
    UI[Painel React] --> HTTP[Rotas Hono]
    Hook[Simulador assinado] --> HTTP
    HTTP --> Guard[Sessão ou HMAC e Zod]
    Guard --> Billing[Serviços de faturamento]
    Guard --> Read[Consultas e relatórios]
    Worker[Worker periódico] --> Renewal[Renovação de calendário]
    Worker --> Queue[Seleção de tarefa]
    Queue --> Billing
    Renewal --> Billing
    Billing --> Tx[Transação e auditoria]
    Tx --> PG[(PostgreSQL)]
    Read --> PG
    Queue --> PG
```

Um único processo executa a API HTTP e o worker, cujos ciclos não se sobrepõem. Assim, os efeitos dos pagamentos simulados e seus registros de auditoria ficam na mesma transação. Um serviço de filas separado adicionaria outro ponto de falha. Postgres.js oferece SQL parametrizado e bloqueio explícito de linhas. Vite compila a aplicação React executada no cliente. Não é necessário utilizar serviços externos de gráficos nem CDN em tempo de execução.

| Área | Arquivos principais |
| --- | --- |
| HTTP, sessões, erros e schema da API | `server/app.ts`, `server/openapi.ts` |
| Validação, máquina de estados e assinaturas | `server/domain.ts` |
| Ciclo das faturas, pagamentos e renovações | `server/billing.ts` |
| Seleção e recuperação de tarefas | `server/jobs.ts`, `server/main.ts` |
| Migrações, dados de exemplo e relatórios | `server/db.ts`, `server/setup.ts`, `server/queries.ts` |
| Restrições de integridade do banco | `migrations/001_ledger.sql` |
| Painel e operações | `web/main.tsx`, `web/Overview.tsx`, `web/Table.tsx`, `web/Form.tsx` |

## Decisões técnicas e regras de integridade

- O isolamento de organizações vem da sessão mantida no servidor. Chaves estrangeiras compostas impedem associações entre organizações distintas. As permissões administrativas são verificadas na API. O worker é um componente confiável que opera entre organizações.
- Os estados de uma assinatura são ativa, pausada e cancelada. Assinaturas ativas podem ser pausadas ou canceladas; pausadas podem ser reativadas ou canceladas. O cancelamento é definitivo. Pausar ou cancelar preserva dívidas já emitidas e tarefas de pagamento existentes.
- O preço de um plano é imutável, armazenado em centavos inteiros entre 1 e 100.000.000. Cada fatura copia o preço. Os períodos começam no primeiro dia do mês em UTC ou em 1º de janeiro. O primeiro período é faturado manualmente. Períodos ativos seguintes são emitidos automaticamente, mesmo se o primeiro foi pulado. Não há cálculo proporcional nem cobrança retroativa.
- Uma fatura é única por organização, assinatura e período. Bloqueios de linhas coordenam alterações de estado. Um índice único parcial permite no máximo uma tentativa aprovada por fatura. Tentativas recusadas e pendentes permanecem no histórico. Um novo resultado usa uma nova tentativa com novo UUID.
- Cada tarefa bloqueia uma linha com `FOR UPDATE SKIP LOCKED`. O simulador utiliza um savepoint. Em caso de falha, os efeitos locais são revertidos enquanto a transação externa registra a tentativa. O intervalo de repetição é de 5 e depois 10 segundos, mais a latência de consulta do worker. O terceiro erro é definitivo até que um administrador reprocese a tarefa. Faturas já pagas são ignoradas. Uma falha antes do commit libera o bloqueio e reverte os efeitos.
- O worker verifica até 25 renovações vencidas e 10 tarefas de pagamento a cada ciclo. Defina `WORKER_MS=0` para desativá-lo. Use pelo menos 500 ms para ativá-lo. O estado das tarefas é persistente, enquanto os temporizadores ficam no processo da aplicação.
- O MRR soma os preços de assinaturas mensais ativas e os preços anuais divididos por 12, arredondando o total uma única vez no PostgreSQL. O número e o saldo de faturas em aberto refletem o momento atual. O gráfico soma valores de faturas aprovadas pela data de pagamento em UTC. A taxa de falhas divide recusas pela soma de aprovações e recusas no intervalo escolhido; sem resultados finais, mostra zero. O gráfico de rosca considera todas as tentativas, inclusive pendentes.

## Exemplo de uso da API HTTP

Com o servidor em execução, utilize um shell POSIX ou o Swagger local. As respostas bem-sucedidas abaixo são exemplos exatos.

```sh
curl -sS -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"admin@orbita.test","password":"ledger-demo"}' http://127.0.0.1:3000/api/login
# {"ok":true}
curl -sS -b cookies.txt 'http://127.0.0.1:3000/api/invoices?page=1&limit=10'
# {"items":[],"page":1,"has_more":false}  (Orbita Dev sem dados)
```

Consulte os [exemplos da API](docs/API.md) para operações de escrita, códigos de erro e um webhook assinado. Descarte o arquivo local de cookies após os testes. Não publique segredos no Git.

## Segurança e limites do projeto

As credenciais de demonstração são compartilhadas. Visitantes que utilizam a mesma organização compartilham seus registros. Use exclusivamente dados fictícios. As senhas são protegidas com Argon2id, tokens aleatórios de sessão são armazenados como hashes e cookies expiram após oito horas. A API aceita operações de escrita em JSON, rejeita escritas de outras origens pelo navegador e impõe um limite de 16 KiB no corpo da requisição. Os logs registram método, status e duração, sem corpos de requisição, cookies ou parâmetros de consulta. A limitação simples de login é global ao processo e não é apropriada para limites independentes por usuário em produção.

A simulação utiliza um único assinante confiável de webhooks e um histórico de eventos gerenciado pela aplicação. Não há emissão fiscal de notas, contabilidade formal, processamento real de pagamentos, armazenamento externo e imutável de auditoria, envio de e-mails ou cálculo de créditos de assinaturas. Uma integração real exigiria um outbox persistente, idempotência no provedor, reconciliação, controles de acesso mais robustos e monitoramento operacional independente.

## Transparência sobre o desenvolvimento

Este projeto educacional de portfólio foi gerado e testado com assistência substancial de inteligência artificial, incluindo arquitetura, implementação, testes e documentação. Foi criado para estudo prático. Reproduza os testes, acompanhe uma transação e faça uma alteração que compreenda antes de apresentá-lo em uma entrevista.
