# Meeting Copilot — instruções do repositório

## Fontes por tarefa

Antes de executar, confira `git status` e os últimos commits. Leia somente a linha selecionada, dependências e aceite em [TASKS.md](docs/TASKS.md), o handoff em [PROGRESS.md](docs/PROGRESS.md) e o código relacionado. Consulte as seções necessárias de [PRD.md](docs/PRD.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md) e [ENGINEERING-STANDARDS.md](docs/ENGINEERING-STANDARDS.md). ADRs, evidências, `docs/history/progress/` e o arquivo antigo [PROGRESS-HISTORY.md](docs/PROGRESS-HISTORY.md) entram apenas quando a tarefa exigir. Não releia arquivos já presentes no contexto.

O backlog é executado pelo ciclo por papéis do Flexus, na versão fixada em [flexus.yaml](flexus.yaml), pela entrada [run-flexus-tasks.py](scripts/run-flexus-tasks.py). O Flexus fornece os papéis, o workflow, a [metodologia](../../flexus-runtime/methodology/ENGINEERING-STANDARDS.md) e a execução dos gates declarados em [quality-gates/project.json](quality-gates/project.json). As regras de produto, tecnologia e autorização deste repositório continuam em vigor. A operação local e a entrada de contingência estão em [WORKFLOW.md](docs/WORKFLOW.md).

Sessões de **discussão** analisam opções sem alterar o backlog; **especificação** atualiza requisitos/decisões autorizados; **planejamento** prepara escopo e aceite; **execução** trabalha uma única tarefa elegível. No ciclo por papéis, cada sessão de execução faz somente o seu papel, e só o reviewer marca `DONE`. Em sessão manual ou de contingência, a mesma sessão registra plano e estado antes da implementação, valida, atualiza o handoff e encerra após commit local com `Txxx`. Não inicie tarefa com pré-requisito pendente. Não execute tarefas `DEFERRED`.

## Invariantes do produto

- O STT local do MVP macOS é implementado pelo projeto em Swift com APIs Apple; não executar nem empacotar ferramentas externas de transcrição.
- Áudio local permanece no Mac. Texto/imagens só podem ser enviados à OpenAI com autorização explícita; fallback remoto de áudio é opt-in. Demo é offline e identificada.
- Segredos ficam no processo principal/cofre do SO, nunca no renderer, localStorage, IPC genérico, Git ou logs.
- Preservar as fronteiras de segurança Electron (`contextIsolation`, `nodeIntegration` desativado, IPC validado e `webSecurity` ativo); não prometer ocultação universal do overlay.
- Não autorizar custos, permissões privilegiadas, instalação de drivers, remoção do Gatekeeper, push ou deploy sem consentimento humano.

Estado e critérios atuais: [TASKS.md](docs/TASKS.md). Requisitos: [PRD.md](docs/PRD.md). Decisões: [DECISIONS.md](docs/DECISIONS.md) e ADRs. Gates: [ENGINEERING-STANDARDS.md](docs/ENGINEERING-STANDARDS.md).
