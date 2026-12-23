# Execução de tarefas no Meeting Copilot

O backlog é executado pelo ciclo por papéis do Flexus. Nesse ciclo valem o [workflow](../../../flexus-runtime/docs/WORKFLOW.md) e a [metodologia](../../../flexus-runtime/methodology/ENGINEERING-STANDARDS.md) do runtime, que o Runner inclui no prompt de cada papel, junto com [AGENTS.md](../AGENTS.md) e [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md) deste projeto. Este arquivo cobre o que é local: a entrada, a versão adotada e a contingência. A fonte de estados, dependências e aceite é [TASKS.md](TASKS.md).

## Quem responde por quê

| Assunto | Responsável |
| --- | --- |
| Seleção, sessões, papéis, handoffs, TDD, recuperação e métricas | Flexus, na versão fixada em [flexus.yaml](../flexus.yaml) |
| Execução dos gates e decisão de avançar | Runner do Flexus, com o [catálogo do projeto](../quality-gates/project.json) |
| Quais gates existem, padrões tecnológicos e autorizações | [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md) |
| Requisitos, decisões, backlog e invariantes do produto | Este repositório |
| Aceite físico, custos, captura, permissões, push e publicação | Uma pessoa |

## Ciclo por papéis

```sh
python3 scripts/run-flexus-tasks.py --harness claude-code --dry-run
python3 scripts/run-flexus-tasks.py --harness claude-code --tasks Txxx
python3 scripts/run-flexus-tasks.py status
python3 scripts/run-flexus-tasks.py pause
```

A entrada localiza o checkout `flexus` irmão, ou o de `FLEXUS_DIR`, e chama o runtime `flexus-runtime` ao lado dele com este projeto como alvo. Ela também coloca no `PATH` o Node de `.nvmrc` e `~/.local/bin` e define `NO_COLOR=1`, porque os códigos de cor do Vitest impedem o Flexus de reconhecer o RED. Aceita `run`, que é o padrão, `status`, `pause`, `cancel`, `tick` e `schedule`, com as opções do [guia de operação](../../../flexus-runtime/docs/DOGFOODING.md). Use `--harness codex` para o Codex. Cada papel é uma sessão com consumo próprio; `--recoveries N` autoriza sessões extras.

A execução exige árvore limpa e parte do commit atual, que precisa passar nos gates da etapa task antes da primeira sessão. Mudanças no catálogo ou nas regras locais entregues em um ciclo só valem no seguinte.

**Atualizar a versão.** O campo `runtime` precisa ser igual ao runtime ativo. Depois de uma promoção no Flexus, o ciclo recusa este projeto até alguém rodar os gates com a nova versão e atualizar o campo.

**Paralelismo dos gates.** `parallel: 2` limita a carga na máquina de trabalho, porque Vitest, typecheck e build Swift já usam vários núcleos.

## Escolher a tarefa

`IN_PROGRESS` ou `BLOCKED` sem espera humana interrompe a seleção, inclusive em dry-run. `DEFERRED` não é selecionável e não interrompe. Uma tarefa `TODO` com `[AGUARDA_HUMANO] ação` fica fora da seleção automática. Prefira `--tasks` quando o aceite depender de insumo, custo ou ambiente a confirmar.

## Contingência

`python3 scripts/run-codex-tasks.py` abre uma sessão `codex exec` por tarefa, sem papéis nem gates do Runner. Fica disponível até a conclusão do piloto do Flexus, para retorno e comparação. Não a use enquanto houver um ciclo do Flexus registrado como ativo ou pausado.

Nessa entrada, e em uma sessão manual, a própria sessão registra `IN_PROGRESS` e o plano, executa os gates, marca `DONE` com a evidência, faz o commit local com `Txxx` no título e deixa a árvore limpa. As regras de divisão com `[CONTINUA:Txxx]` e de espera humana são as do [workflow do runtime](../../../flexus-runtime/docs/WORKFLOW.md#espera-humana). Os estados com `ACEITE_PENDENTE` e `ACEITO` não são lidos por ela.
