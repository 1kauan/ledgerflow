# LedgerFlow por dentro

Este guia acompanha uma cobrança de ponta a ponta. Leia com o editor aberto. A meta é conseguir prever o resultado de uma mudança antes de rodar o teste.

## Comece pelo problema

Imagine que uma empresa vende acesso mensal a uma ferramenta por R$ 149,90. O cliente é a empresa compradora. O plano descreve preço e frequência. A assinatura liga os dois ao longo do tempo. A fatura registra o valor de um período. Uma tentativa de pagamento registra o que aconteceu ao tentar quitar aquela fatura.

Uma assinatura pode gerar várias faturas. Uma fatura pode receber várias tentativas, mas só uma aprovação. A fila registra trabalho que ainda precisa ser feito. Os eventos contam o que já aconteceu.

## Leia o código nesta ordem

1. **`migrations/001_ledger.sql`** · Compare `subscriptions`, `invoices` e `payments`. Uma chave estrangeira composta exige que o recurso referenciado pertença à mesma organização. O índice parcial de aprovação só considera linhas com `outcome = 'approved'`.
2. **`server/domain.ts`** · O TypeScript orienta quem programa. O Zod verifica o JSON recebido durante a execução. Veja como `z.strictObject` rejeita um campo extra, inclusive uma organização enviada pelo formulário.
3. **`server/app.ts`** · Procure `/api/login`, depois o middleware de sessão. O servidor confere o hash da senha, cria um token aleatório, grava o resumo desse token e entrega o original em um cookie HttpOnly. A rota lê `c.var.user` após a autenticação. A organização vem dessa sessão.
4. **`server/billing.ts`** · Siga `issue`. Ela trava a assinatura, verifica o estado, consulta preço e competência, insere a fatura e registra um evento. A transação começa na rota com `db.begin`. O mesmo objeto `tx` chega a todas as consultas da operação.
5. **`server/jobs.ts`** · Siga `runOne`. O worker seleciona uma tarefa vencida, mantém o bloqueio e tenta aprovar o pagamento. O savepoint permite desfazer só o trecho que falhou. A transação externa ainda pode registrar a tentativa e o próximo horário.
6. **`server/queries.ts`** · Veja como as métricas usam agregações. A série usa `generate_series` e uma junção à esquerda para incluir dias sem recebimento. Observe a diferença entre datas UTC no servidor e o horário local do seu computador.
7. **`web/Form.tsx` e `web/api.ts`** · A entrada `149,90` é separada em parte inteira e fração. O cálculo é `149 × 100 + 90 = 14990`. A API confere novamente os limites. O navegador envia a requisição e refaz a consulta depois de salvar.
8. **`tests/integration.test.ts`** · Confira quais erros cada teste tenta reproduzir. Para testar isolamento, a suíte cria um esquema temporário no PostgreSQL. Todas as conexões da aplicação de teste usam aquele esquema.

## Exercício de demonstração

Entre na conta vazia, crie um cliente fictício e cadastre um plano anual de R$ 1.200,00. Crie uma assinatura e emita uma fatura. Antes de simular o pagamento, tente prever cada coluna.

| Situação | MRR | Em aberto | Recebido no período |
| --- | ---: | ---: | ---: |
| Fatura emitida | R$ 100 | R$ 1.200 | R$ 0 |
| Uma recusa | R$ 100 | R$ 1.200 | R$ 0 |
| Uma aprovação posterior | R$ 100 | R$ 0 | R$ 1.200 |
| Assinatura cancelada | R$ 0 | R$ 0 | R$ 1.200 |

Com uma recusa e uma aprovação, a taxa de falha fica em 50%. Uma tentativa pendente não muda esse percentual. Uma indisponibilidade técnica da fila gera um evento de tarefa antes de chegar ao simulador de aprovação.

### Confira no SQL

Em um terminal com Compose em execução, abra `docker compose exec db psql -U ledger -d ledgerflow`. Estas consultas são apenas de leitura e incluem todas as organizações da demo.

```sql
SELECT org, subscription_id, period, count(*)
FROM invoices
GROUP BY org, subscription_id, period
HAVING count(*) > 1;

SELECT i.number, i.cents, i.status, p.source, p.outcome, p.created_at
FROM invoices i
LEFT JOIN payments p ON (i.org, i.id) = (p.org, p.invoice_id)
ORDER BY i.number DESC, p.created_at DESC
LIMIT 12;
```

A primeira consulta deve retornar zero linhas. A segunda ajuda a entender por que duas tentativas podem aparecer para uma mesma fatura.

## Doze perguntas de entrevista

### 1. Por que usar um monólito modular?

A equipe e o produto são pequenos. Dividi rotas, domínio, serviços, consultas e persistência dentro do mesmo processo. Isso simplifica a execução e permite uma transação única para fatura e auditoria. O custo é que o worker e a API compartilham recursos e reiniciam juntos.

### 2. Qual a diferença entre autenticação e autorização aqui?

A autenticação identifica a conta pela sessão. A autorização verifica se o perfil pode escrever e se o recurso está na organização da sessão. Um visitante de leitura recebe 403 ao tentar alterar dados. Um identificador de outra organização se comporta como um recurso ausente.

### 3. Como impedir que uma organização use o cliente de outra?

O servidor inclui a organização em cada consulta de negócio. No banco, uma assinatura referencia o par organização e cliente. Mesmo se um código tentar associar o cliente errado, a chave estrangeira rejeita a gravação. As consultas ainda exigem revisão, pois a demo não usa políticas de segurança por linha do PostgreSQL.

### 4. Por que guardar centavos?

Frações decimais podem perder precisão na representação binária. Um preço como R$ 19,90 vira o inteiro 1990. Há limites e validação no servidor e no banco. A divisão de preços anuais usa o tipo numeric no PostgreSQL e o arredondamento é aplicado ao total.

### 5. O que acontece se duas pessoas emitirem a mesma fatura?

As transações disputam o bloqueio da assinatura. Depois da primeira gravação, a restrição única por organização, assinatura e período impede a segunda. O código traduz o conflito para HTTP 409. O teste concorrente dispara oito pedidos e verifica uma emissão e um evento.

### 6. O que é idempotência em um pagamento?

Se o cliente perder a resposta, pode repetir o pedido com o mesmo identificador. A API procura a combinação organização, origem e identificador e devolve a tentativa anterior quando os dados coincidem. Uma nova tentativa usa outra chave. O índice parcial limita cada fatura a uma aprovação, inclusive entre origens diferentes.

### 7. Por que assinar o corpo original do webhook?

O remetente e o servidor compartilham uma chave. O servidor recalcula o HMAC sobre o horário e os bytes recebidos, compara a assinatura em tempo constante e verifica a janela de cinco minutos. Reformatar o JSON muda os bytes. A assinatura autentica o conteúdo, e o identificador persistido trata reentregas.

### 8. Como a fila distribui trabalho?

O PostgreSQL seleciona uma linha vencida com `FOR UPDATE SKIP LOCKED`. Um segundo worker pode selecionar outra linha livre. Se o processo morrer antes do commit, o banco desfaz a transação e libera a tarefa. Uma chamada a um provedor externo exigiria outro desenho, pois o banco não consegue desfazer uma chamada de rede.

### 9. Por que usar backoff e limite de tentativas?

Repetir imediatamente durante uma falha pode aumentar a carga. Aqui o atraso é de cinco segundos após a primeira falha e dez após a segunda, além do intervalo de consulta do worker. A terceira falha exige intervenção. O reprocessamento exige permissão, tarefa em falha e fatura aberta. A simulação desativa a indisponibilidade nessa etapa.

### 10. Como demonstrar rollback de verdade?

Um teste executa a aprovação, provoca uma exceção antes do commit e depois consulta o banco. A fatura deve permanecer aberta, sem pagamento nem evento de aprovação. Esse teste verifica o resultado persistido e detecta se alguém gravou fora da transação.

### 11. Como diferenciar MRR de dinheiro recebido?

O MRR é a soma mensal equivalente dos contratos ativos. Um contrato anual de R$ 1.200 contribui com R$ 100 de MRR. O gráfico mostra R$ 1.200 no dia da aprovação. Cancelar a assinatura reduz o MRR e preserva o histórico.

### 12. O que você mudaria antes de usar em produção?

Eu removeria as contas compartilhadas, separaria privilégios de banco, usaria chaves por integração e limites distribuídos. Para pagamentos reais, implementaria reconciliação com o provedor e uma outbox transacional para publicar trabalho após o commit. Acrescentaria monitoramento e testes de recuperação. Hoje a fila é local e o plano gratuito pode dormir.

## Como falar sobre a IA

Uma apresentação honesta pode começar assim.

> Usei assistência de IA na arquitetura, no código, nos testes e na documentação deste projeto de estudo. Quero mostrar como o sistema impede que uma mesma assinatura gere duas faturas no mesmo período. Posso demonstrar a restrição no banco e o teste concorrente.

Só diga que executou ou modificou algo por conta própria depois de fazê-lo. Uma boa primeira contribuição é adicionar um filtro exato por situação nas faturas. Escreva um teste que falhe antes da mudança, valide a entrada, preserve o filtro de organização, atualize o contrato e depois adicione o controle no painel.
