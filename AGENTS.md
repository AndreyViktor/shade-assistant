# Meeting Copilot — instruções do repositório

## Fontes por tarefa

Antes de executar, confira `git status` e os últimos commits. Leia somente a linha selecionada, dependências e aceite em [TASKS.md](docs/TASKS.md), o handoff em [PROGRESS.md](docs/PROGRESS.md) e o código relacionado. Consulte as seções necessárias de [PRD.md](docs/PRD.md), [DECISIONS.md](docs/DECISIONS.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md) e [ENGINEERING-STANDARDS.md](docs/ENGINEERING-STANDARDS.md). ADRs, evidências e [PROGRESS-HISTORY.md](docs/PROGRESS-HISTORY.md) entram apenas quando a tarefa exigir. Não releia arquivos já presentes no contexto.

Use a [metodologia compartilhada do Flexus](../../flexus/methodology/ENGINEERING-STANDARDS.md) quando o checkout adotado estiver acessível. A entrada opt-in do [Runner Flexus](scripts/run-flexus-tasks.py) e a entrada local preservada estão em [WORKFLOW.md](docs/WORKFLOW.md). O Flexus v0.1.0 ainda não fornece perfis tecnológicos operacionais nem os gates do produto; as regras locais continuam em vigor.

Sessões de **discussão** analisam opções sem alterar o backlog; **especificação** atualiza requisitos/decisões autorizados; **planejamento** prepara escopo e aceite; **execução** trabalha uma única tarefa elegível do backlog, registra plano e estado antes da implementação, valida, atualiza o handoff e encerra após commit local com `Txxx`. Não inicie tarefa com pré-requisito pendente. Não execute tarefas `DEFERRED`. O Runner controla seleção e sessões automáticas; [WORKFLOW.md](docs/WORKFLOW.md) cobre os procedimentos locais e a compatibilidade.

## Invariantes do produto

- O STT local do MVP macOS é implementado pelo projeto em Swift com APIs Apple; não executar nem empacotar ferramentas externas de transcrição.
- Áudio local permanece no Mac. Texto/imagens só podem ser enviados à OpenAI com autorização explícita; fallback remoto de áudio é opt-in. Demo é offline e identificada.
- Segredos ficam no processo principal/cofre do SO, nunca no renderer, localStorage, IPC genérico, Git ou logs.
- Preservar as fronteiras de segurança Electron (`contextIsolation`, `nodeIntegration` desativado, IPC validado e `webSecurity` ativo); não prometer ocultação universal do overlay.
- Não autorizar custos, permissões privilegiadas, instalação de drivers, remoção do Gatekeeper, push ou deploy sem consentimento humano.

Estado e critérios atuais: [TASKS.md](docs/TASKS.md). Requisitos: [PRD.md](docs/PRD.md). Decisões: [DECISIONS.md](docs/DECISIONS.md) e ADRs. Gates: [ENGINEERING-STANDARDS.md](docs/ENGINEERING-STANDARDS.md).
