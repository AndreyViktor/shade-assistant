# ADR 0038 — Recuperação manual de rede na sessão

Data: 2026-12-09. Escopo: T033; complementa a suspensão de falhas de T079.

## Contexto

RF13 pede reconexão limitada, mas a política de T079 suspendia qualquer tentativa após falha até uma nova sessão. Criar retries automáticos poderia gastar o orçamento e enviar contexto sem um novo gesto após uma interrupção.

## Decisão

Uma falha de transporte classificada como `network` suspende os gatilhos automáticos e descarta trabalho pendente. Com sessão ativa, consentimento vigente e orçamento restante, o atalho existente **Pedir ajuda** permite uma tentativa manual com o contexto final atual. Cada gesto admitido consome uma tentativa quando despachado; falhas também contam. Um novo erro de rede volta a exigir gesto manual. Uma resposta válida restaura a avaliação normal. Sem orçamento, não há tentativa. A execução permanece serializada mesmo quando o transporte cancelado não coopera; pausa, revogação e parada mantêm o cancelamento e descarte de resultados tardios. O perfil de vídeo pode reenviar os trechos cuja tentativa falhou por rede, sujeito ao mesmo consentimento de pesquisa e orçamento.

O adapter classifica como `network` uma rejeição do transporte; exceções locais fora dele permanecem `unavailable`. Autenticação, credenciais, 429, timeout, 5xx e outras falhas continuam suspensos até nova sessão. Timeout e 5xx podem ser transitórios, mas não identificam suficientemente a causa para esta exceção conservadora. Nenhuma tentativa automática de reconexão ou teste de conexão é adicionada. O diagnóstico explica o gesto e o consumo; o atalho depende de registro pelo sistema. A falha não apaga cartões ou contexto; as regras anteriores de limpeza no ciclo permanecem.

## Alternativas e consequências

Retry automático e reabertura de todas as categorias foram rejeitados pelo risco de chamadas e custos inesperados ou falhas persistentes. A recuperação é limitada pelo orçamento por sessão, não garante sucesso e pode ser impossível quando o limite padrão de uma tentativa já foi consumido. Não houve teste de interrupção de rede real ou chamada paga nesta retomada; a evidência sintética e os soaks anteriores estão em [T033](../evidence/tasks/T033.md).
