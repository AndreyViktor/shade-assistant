# Fluxo de trabalho Git e sessões Codex — Meeting Copilot V0.7

## Objetivo
Rastreabilidade sem Git Flow sofisticado e **contexto novo por tarefa**. O estado durável fica no repositório (código, testes, `docs/TASKS.md`, `docs/PROGRESS.md`, ADRs e Git), não no histórico de chat. **Uma tarefa = uma execução do Codex = pelo menos um commit local quando `DONE`.** O objetivo é preferencialmente um commit atômico por tarefa; commits adicionais só quando houver divisão técnica justificada.

## 1. Git local simples
- Usar uma única branch `main` durante o MVP. Não criar develop/release/feature branches ou pull requests por obrigação. Não há remoto obrigatório; **nunca executar `git push` sem autorização**.
- Antes de T001, se o diretório ainda não for repositório, executar **uma vez**:

```bash
git init -b main
git add .
git commit -m "chore: initialize meeting copilot planning"
```

- **Não reinicializar** um repositório existente; conferir `git status`, `git branch --show-current` e `git log -3 --oneline`. Em caso de conflito/alterações prévias, interromper e pedir decisão. Não apagar mudanças do usuário, não usar `git reset --hard`, `git clean -fd`, `--force` ou `--amend` sobre commits existentes sem autorização.
- Mensagens de commits de tarefas: `feat(T001): scaffold Electron and React`, `test(T006): verify Swift audio sources`, `fix(T014): handle native process exit`, ou `chore(T002): configure quality gates`. **Cada commit que conclui uma tarefa deve mencionar `Txxx` no título.**
- O commit de conclusão inclui implementação, testes, atualizações de `docs/TASKS.md` e `docs/PROGRESS.md`; não incluir segredos, gravações de reuniões, logs sensíveis, caches, binários de build, dados pessoais ou `.env`.
- **Não marcar DONE** se gate aplicável falhar, testes relevantes não forem executados ou evidências exigidas estiverem ausentes. Registrar `BLOCKED` com motivo verificável, deixando o código em estado conhecido. Um commit `docs(Txxx): record blocker` é permitido para registrar bloqueios, mas **não conta como conclusão**.

## 2. Uma tarefa por sessão, sem acúmulo de histórico
- Cada execução começa como uma **nova sessão `codex exec`** (não `codex resume` nem `codex exec resume`) e trabalha **somente em uma tarefa**, mesmo que sobre tempo ou tokens.
- No início da sessão, siga o roteiro seletivo de `AGENTS.md`: confira estado Git, a tarefa/dependências em `TASKS.md`, o snapshot em `PROGRESS.md` e código relacionado. Abra somente seções/documentos necessários para aquela tarefa; não leia todos os documentos nem o arquivo histórico por padrão.
- Marcar `IN_PROGRESS` ao iniciar. Implementar, validar, registrar evidências e limitações, marcar `DONE` **somente após aceitação real**, criar commit local e **encerrar a sessão**. Não começar tarefa seguinte na mesma sessão.
- **Planejar sempre antes de implementar:** após a inspeção, elaborar um plano específico com objetivo/aceite, etapas, arquivos ou módulos, testes/gates e bloqueios possíveis. Marcar `IN_PROGRESS` em `TASKS.md` e registrar em `PROGRESS.md` um resumo curto do plano antes de alterar código ou testes; detalhe adicional só quando necessário para execução/handoff. Atualizar se o escopo mudar. Trabalho já autorizado não exige aprovação adicional do plano. O prompt do runner e o modelo manual exigem essa sequência; o runner não verifica automaticamente se o agente cumpriu o planejamento.
- `docs/PROGRESS.md` deve manter somente o snapshot atual, próximo passo e bloqueios relevantes. O estado/aceite fica em `TASKS.md`; evidências detalhadas ficam em documentos ligados pela tarefa; histórico antigo fica em `PROGRESS-HISTORY.md`. Não copie resultados entre essas fontes.
- Nova sessão ≠ contexto zero absoluto: consulte instruções e fontes relevantes do repositório, não o histórico de conversa nem documentos sem relação. Isso reduz deriva e uso desnecessário da janela, sem substituir revisão de código e testes.
- Uma sessão interativa `codex` não pode garantir que ela própria abra um novo processo independente a cada tarefa. Para execução automática real, **a troca de sessão precisa ser feita externamente** (script mínimo abaixo ou operador humano). Compaction pode ajudar dentro de uma tarefa longa, mas **não substitui a fronteira entre tarefas**.

## 3. Executor leve (opcional)
- `python3 scripts/run-codex-tasks.py --dry-run` mostra a primeira tarefa `TODO` cujas dependências estão `DONE` e que não está marcada `[AGUARDA_HUMANO]`, sem iniciar Codex. Execução e simulação param em `IN_PROGRESS` ou `BLOCKED` sem marcador de espera humana; bloqueio humano registrado não impede tarefa independente. Uma continuação `TODO` marcada pode ser selecionada explicitamente depois que a pessoa estiver pronta.
- `python3 scripts/run-codex-tasks.py` inicia uma sessão nova `codex exec --approve-for-me -` para uma tarefa e termina.
- `python3 scripts/run-codex-tasks.py --max-tasks 3` pode executar **até 3 tarefas em sequência**, iniciando um processo **novo** por tarefa. É apenas um loop limitado, não uma plataforma de agentes.
- `python3 scripts/run-codex-tasks.py --tasks T040 T041 T042 T043 --dry-run` pré-valida a lista na ordem indicada sem executar tarefas. Sem `--dry-run`, executa apenas os IDs indicados, em sessões separadas; por padrão, tenta a lista inteira. `--max-tasks 1` limita a execução ao primeiro item, embora a lista inteira seja validada antes de iniciar.
- Antes de iniciar lista explícita, IDs devem existir, ser únicos e estar `TODO`; cada dependência precisa estar `DONE` ou aparecer antes na lista. A cada sessão, estados reais, dependências, árvore limpa, aprovação e commit são novamente verificados. Se uma dependência não concluir ou for substituída por continuação, o item dependente é informado e pulado; outras tarefas independentes seguem. Uma dependência não é marcada DONE pelo dry-run nem iniciada automaticamente se não estiver na lista. `DEFERRED` não pode ser selecionada.
- Antes de executar, o runner confirma em `codex exec --help` o suporte a `--approve-for-me`. Se ausente, encerra sem iniciar tarefa ou alterar permissões. Validado com Codex CLI 0.166.0.
- `workspace-write` protege `.git`; o agente deve solicitar escalada para o commit local pelo mecanismo normal de aprovação. `--approve-for-me` encaminha pedidos elegíveis à revisão automática. A revisão pode negar; nesse caso, registrar `BLOCKED` e parar, sem fallback para full access, alteração global de configuração ou execução de Git fora do fluxo de aprovação.
- Em cada passagem, o script exige árvore Git limpa e seleciona uma `TODO` elegível em sessão separada. Ao retornar, verifica saída zero, commit com ID e árvore limpa; aceita `DONE` ou `BLOCKED` com `[AGUARDA_HUMANO]` na própria linha e motivo concreto. Tarefas dependentes não avançam. Esperas humanas ou itens pulados são relatados e retornam código 2; erro técnico ou estado inconsistente retorna erro e interrompe. Não forçar reset nem contornar recusa de aprovação.
- CLI precisa estar instalada e autenticada e Git com autor configurado. O runner **não** autoriza pagamentos, instala drivers, acessa credenciais, executa push/deploy ou contorna sandbox. Exigir confirmação humana para ações sensíveis. `workspace-write` é capacidade de editar o repositório, não acesso irrestrito ao sistema.
- **Controle de custos/limites:** preferir `--max-tasks 1` inicialmente, revisar commits e resultados, ampliar para três ou mais somente após comprovar estabilidade; cada sessão do Codex consome sua cota conforme o plano.

### Piloto Flexus

- `python3 scripts/run-flexus-tasks.py --dry-run` usa o backlog do Meeting Copilot. Por padrão, o wrapper procura o Runner em `../flexus` e depois em `../../flexus`, a partir da raiz do checkout consumidor. Neste layout, `../../flexus` aponta para o projeto independente `side-prj/flexus`. `FLEXUS_DIR` define um caminho explícito para o checkout versionado. O wrapper exige o artefato de paridade e repassa os argumentos e o código de saída.
- A T038 interrompe a seleção pelo mesmo critério do runner local. Use `python3 scripts/run-codex-tasks.py --dry-run` para a entrada original. O gate `npm run verify` e as autorizações do projeto também se aplicam no piloto. [Evidências do piloto](evidence/tasks/T105.md).

## 4. Quando uma tarefa falha
- Execução interrompida, sem commit, `IN_PROGRESS` remanescente, arquivo sujo, bloqueio técnico ou `DONE` sem teste/commit → **parar**. Examinar `git diff`/`git status` e retomar com sessão nova direcionada à tarefa após corrigir o problema.
- Se faltar uma ação humana, concluir primeiro o trabalho independente autorizado. Havendo entrega verificável separável, concluir apenas essa entrega, criar nova tarefa `TODO` com todo o escopo e aceite restantes e `[AGUARDA_HUMANO]` seguido da ação necessária, indicar `[CONTINUA:Txxx]` na linha original, e redirecionar dependências existentes que requerem o resultado completo para o novo ID. A continuação depende da entrega original; atualizar evidências, roadmap e handoff. O runner valida o novo ID, estado, marcador, dependência e redirecionamento conservador de todas as tarefas não concluídas que dependiam da original. A avaliação do mérito da divisão e das evidências continua sendo responsabilidade do agente e de revisão humana.
- Se não houver parte separável, registrar `BLOCKED` com `[AGUARDA_HUMANO]` e ação necessária na linha do backlog e em handoff, fazer commit local com o ID e encerrar a sessão. Não atribuir esse marcador a falhas de teste, erros de execução, recusas de aprovação ou falhas de segurança; esses casos param o ciclo. O runner nunca concede permissões ou autoriza custos.
- Código de um task não deve incluir refatorações amplas fora do escopo. Se descobrir necessidade arquitetural, escrever ADR curto e registrar tarefa específica.

## 5. Critério de aceite para o fluxo (não para o app)
- O **script** só pode declarar tarefa concluída após verificar `DONE` + título de commit com ID + árvore limpa + saída zero. Aceita espera humana explicitamente marcada sem declará-la concluída. Isso não prova, por si, a qualidade dos testes: o Codex precisa fornecer evidências nos arquivos.
- `npm run test:runner` usa unittest/Python stdlib, Git real em repositórios temporários e Codex simulado para testar aprovações, recusas, bloqueios, commits, árvore suja e sessões separadas. Esses testes não provam aprovação do serviço: registre execução real na tarefa ou evidência especializada; o `PROGRESS.md` recebe somente o handoff.
- O suporte da flag no CLI não comprova disponibilidade de auto-review na conta ou permissão organizacional; eventual recusa/indisponibilidade encerra a execução, preservando as alterações.

Referências: https://learn.chatgpt.com/docs/developer-commands (CLI `codex exec`) e https://learn.chatgpt.com/docs/non-interactive-mode.

Referências da correção do runner: [modo não interativo](https://learn.chatgpt.com/docs/non-interactive-mode), [proteção de `.git`](https://learn.chatgpt.com/docs/agent-approvals-security) e [auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review).
