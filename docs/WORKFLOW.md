# Execução de tarefas no Meeting Copilot

A [metodologia compartilhada](../../../flexus/methodology/ENGINEERING-STANDARDS.md) e o [contrato do Runner Flexus](../../../flexus/docs/WORKFLOW.md) descrevem as práticas gerais. Este arquivo cobre a entrada adotada pelo Meeting Copilot e a compatibilidade enquanto a migração não estiver completa. A fonte de estados, dependências e aceite é [TASKS.md](TASKS.md); [PROGRESS.md](PROGRESS.md) é apenas o handoff atual.

## Entradas disponíveis

- `python3 scripts/run-flexus-tasks.py --dry-run` usa o Runner Flexus v0.1.0 do checkout irmão (`../../flexus` neste layout) ou de `FLEXUS_DIR`. O wrapper verifica o hash do Runner de paridade antes de executá-lo; alterações no checkout Flexus exigem nova validação e atualização consciente do pin. Os argumentos e o código de saída são repassados. A [T105](evidence/tasks/T105.md) registra a paridade.
- `python3 scripts/run-codex-tasks.py --dry-run` mantém a entrada legada e seus testes. Sem `--dry-run`, cada tarefa executada inicia um `codex exec` independente; `--tasks Txxx ...` seleciona IDs explícitos e `--max-tasks N` limita o ciclo. A CLI exige `codex exec --approve-for-me`, Git limpo e commit local com o ID para concluir. O Runner não substitui os [gates do produto](ENGINEERING-STANDARDS.md#5-critério-de-conclusão).
- Ambas as entradas usam o mesmo backlog. `IN_PROGRESS` ou `BLOCKED` sem espera humana interrompe a seleção, inclusive em dry-run. No estado atual, T038 bloqueia o avanço automático; consulte sua [linha](TASKS.md) e [evidência](evidence/tasks/T038.md) antes de retomar. `DEFERRED` não é selecionável.

O Flexus v0.1.0 não executa os gates do consumidor nem fornece perfis tecnológicos operacionais. Mantenha os comandos e aceites de [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md) e [DEVELOPMENT.md](DEVELOPMENT.md). Melhorias previstas no roadmap do Flexus não constituem substitutos instalados. Não crie um mecanismo paralelo de gerenciamento de contexto: a navegação seletiva está em [AGENTS.md](../AGENTS.md), e seleção de trechos por papel/tarefa depende de evolução do Flexus.

## Compatibilidade de estado e espera humana

O parser da fase A reconhece linhas `| Txxx | ESTADO | dependências | ... |` com estados `TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE` e `DEFERRED`. Preserve esse formato. Antes de implementar, registre `IN_PROGRESS` e um plano curto em `PROGRESS.md`. Conclua apenas com aceite e gates demonstrados; a linha de `TASKS.md` liga a evidência especializada. Ao final, faça commit local com `Txxx` no título e deixe a árvore limpa. Não faça push sem autorização.

Se faltar uma ação humana, complete primeiro a parte independente autorizada. Uma entrega separável e comprovada pode ser `DONE` com `[CONTINUA:Txxx]`; a continuação `TODO` depende dela, conserva **todo** o aceite restante e contém `[AGUARDA_HUMANO]` com a ação concreta. Redirecione dependentes que precisem do resultado integral. Se a entrega for indivisível, use `BLOCKED` com o marcador e a ação. Falha técnica, gate reprovado, recusa de aprovação ou problema Git não são espera humana. O Runner valida a estrutura da divisão; a suficiência da evidência requer revisão.

O Runner não concede permissões, paga APIs, instala drivers, desativa proteções nem autoriza captura ou publicação. O fluxo Windows T036–T039 foi liberado pelo usuário, mas T038 requer correção dos gates e ensaio/modelo autorizados; T039 depende de seu aceite. A distribuição macOS segue T102/T072/T035.
