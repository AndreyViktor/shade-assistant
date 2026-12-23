# Roadmap por áreas — Meeting Copilot

**Atualizado:** 2026-12-22. **Fonte de verdade:** [TASKS.md](TASKS.md).

O produto evolui de uma base local e segura para transcrição confiável, assistência avaliada, resultados estruturados, fluxos de reunião reutilizáveis e distribuição macOS endurecida. Marcos e percentuais representam escopo verificável, não estimativas de data.

**Decisões preservadas:** o MVP macOS usa captura/transcrição Swift própria com APIs Apple; áudio local permanece no Mac; texto e imagens só saem com autorização explícita; screenshot nunca é automática.

## Como o progresso é calculado

- A tarefa é atômica: `DONE` vale 100%; `TODO`, `IN_PROGRESS` e `BLOCKED` ainda valem 0% até cumprir todo o aceite. Isso evita inventar avanço parcial sem evidência.
- **Escopo ativo** inclui toda tarefa comprometida na fase atual: `DONE`, `TODO`, `IN_PROGRESS` ou `BLOCKED`. É mais amplo que o estado `IN_PROGRESS`, que identifica somente uma tarefa em execução agora.
- **Ativas não concluídas** soma `TODO` + `IN_PROGRESS` + `BLOCKED`. As tarefas `DONE` aparecem separadamente, mas continuam no denominador do progresso ativo.
- Progresso da funcionalidade/área = tarefas `DONE` ÷ escopo ativo, arredondado ao inteiro mais próximo.
- `DEFERRED` permanece visível, mas é excluído do denominador porque não está comprometido na fase atual.
- Alterar o estado em [TASKS.md](TASKS.md) exige atualizar os percentuais afetados aqui. Critérios e dependências sempre prevalecem sobre a porcentagem resumida.

## Painel geral

| Área evolutiva | Progresso ativo | DONE | Ativas não concluídas | DEFERRED |
| --- | ---: | ---: | ---: | ---: |
| Fundação e arquitetura | **100%** | 6 | 0 | 0 |
| Ferramentas e documentação | **100%** | 17 | 0 | 0 |
| Transcrição e áudio | **83%** | 15 | 3 | 2 |
| Sugestões de IA e qualidade | **91%** | 20 | 2 | 1 |
| UI/UX e overlay | **100%** | 14 | 0 | 4 |
| Resultados e fluxo da reunião | **100%** | 6 | 0 | 0 |
| Segurança, privacidade e distribuição | **58%** | 7 | 5 | 2 |
| Windows futuro | **27%** | 3 | 8 | 0 |
| **Total ativo** | **83%** | **88** | **18** | **9** |

## Fase atual e sequência protegida

A T030 sobre visibilidade do painel no compartilhamento está concluída. A T028 tem a captura integrada, mas seu aceite manual foi adiado pelo usuário para permitir o avanço de T084 e T034 em sessões separadas. A T029, análise da imagem e resposta com código quando pertinente, continua aguardando a conclusão de T028. A avaliação retrospectiva com Opik aguarda reuniões reais.

A sequência T058 → T056 → T057 → T027 → T060 → T061 foi concluída. Também estão concluídas a reformulação de Preferências, a escolha de foco por sessão, a simplificação do overlay e os atalhos globais (T074–T077 e T068). A T065 foi aceita para uso local. Os ensaios de prontidão em Mac limpo e após mudança de assinatura seguem em T102. Os critérios e limites de cada entrega estão em [TASKS.md](TASKS.md).

## 1. Fundação e arquitetura — 100%

| Funcionalidade | Tarefas | Estado | Progresso | Entrega/limite |
| --- | --- | --- | ---: | --- |
| Electron/React modular e fronteiras seguras | T001, T003, T004 | DONE | 100% | Main/preload/renderer/core/infrastructure separados; segredo fora do renderer. |
| DEMO e integração verificável | T009, T011 | DONE | 100% | Jornada offline determinística e smoke do Electron. |
| Protocolo Swift↔Electron | T012 | DONE | 100% | JSONL próprio, versionado, limitado e validado. |

Próxima evolução arquitetural ocorre apenas quando uma tarefa concreta exigir contrato/ADR; não criar camadas vazias.

## 2. Ferramentas, evidência e documentação — 100%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Gates locais e CI básico | T002 | DONE | 100% | Manter lint, formato, tipos, testes e build. |
| Runner com tarefas/sessões isoladas | T044, T101 | DONE | 100% | Uma tarefa por sessão; divisão rastreável e continuidade de tarefas independentes após espera humana registrada. |
| Piloto Flexus | T105 | DONE | 100% | Wrapper opt-in para o Runner compartilhado. Paridade verificada e entrada legada disponível. [Evidências](evidence/tasks/T105.md). |
| Consolidação documental pós-Flexus | T106 | DONE | 100% | Fontes canônicas alinhadas ao Flexus v0.1.0; regras locais preservadas até haver substitutos operacionais. [Evidências](evidence/tasks/T106.md). |
| Ciclo por papéis do Flexus | T107 | DONE | 100% | Runtime fixado, gates do produto no Runner e regras locais sem duplicidade. Falta o primeiro ciclo com modelo real, no piloto do Flexus. [Evidências](evidence/T107.md). |
| Etapa task fora do macOS | T109 | DONE | 100% | Gate Swift condicional por tarefa; verificação completa mantida em feature e release. Primeiro ciclo no WSL2 feito na T110. [Evidências](evidence/T109.md). |
| Roadmap e evidências rastreáveis | T059, T062, T063, T073 | DONE | 100% | Manter áreas, definições e percentuais derivados do backlog em cada mudança de estado/escopo. |
| Plano de qualidade da reunião | T081 | DONE | 100% | Pesquisa e critérios de aceite para salvamento, áudio e entrevista. [Plano e fontes](evidence/tasks/T081.md). |
| Plano de avaliação com Opik | T093 | DONE | 100% | Inventário do que pode ser reaproveitado, protocolo e aceite da POC textual. [Plano e fontes](evidence/tasks/T093.md). |
| Higiene documental | T098 | DONE | 100% | Fontes alinhadas, detalhes operacionais consolidados e evidências históricas preservadas. |
| Especificação da assistência visual | T099 | DONE | 100% | Jornada de captura e critérios para explicação e código em [Assistência a partir de uma captura](PRD.md#45-assistência-a-partir-de-uma-captura). |
| Pesquisa Windows em paralelo | T103, T104 | DONE | 100% | Sequência T036–T039 liberada independentemente da distribuição macOS. |

## 3. Transcrição e áudio — 83%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Viabilidade Apple e captura mic/system | T005, T006 | DONE | 100% | Evidência real já registrada; hardware/rota continuam variáveis. |
| Helper Swift, provider e ciclo local | T013–T015, T017–T019 | DONE | 100% | Captura/transcrição local integrada ao Electron e exibida ao vivo. |
| Remover eco/duplicação | T056 | DONE | 100% | Supressão textual validada no cenário registrado, sem alegar cancelamento acústico universal. |
| Avaliar e melhorar STT | T057 | DONE | 100% | Avaliação offline e ensaio físico registrados, com limites do corpus. |
| Corpus multivoz e medição do STT | T082 | DONE | 100% | 12 casos sintéticos. Duas execuções produziram as mesmas contagens por fonte e condição. [Evidências](evidence/tasks/T082.md). |
| Comparação com Perssua e ajuste do STT | T083, T091 | TODO/DONE | 50% | Filtro para silêncio digital validado na T091; falta comparar os mesmos trechos com Perssua na T083. |
| Eco com alto-falantes | T084, T100, T085 | DONE / TODO / TODO | 33% | Instrumentação experimental preparada; T100 compara as rotas físicas e T085 oferece controle somente nas rotas aprovadas. [Evidências](evidence/tasks/T084.md). |
| Distinguir vozes do sistema | T086 | DONE | 100% | Ensaio concluiu que a configuração avaliada não atende às metas; [resultados e limites](evidence/tasks/T086.md). |
| Rótulos de orador na DEMO | T087 | DONE | 100% | DEMO offline validada com nomes por sessão, troca, sobreposição, fallback e reinício limpo. Gates npm/Swift e três smokes Electron aprovados na retomada. Uso real depende de qualidade, desempenho e distribuição validados. [Aceite e limites](evidence/tasks/T087.md). |
| STT remoto e troca de idiomas | T016, T026 | DEFERRED | — | Só reativar com decisão de produto, custo e consentimento. |

## 4. Sugestões de IA e qualidade — 91%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Contexto, provider, gatilhos e scheduler | T020–T024 | DONE | 100% | Núcleo fala→contexto→OpenAI→cartões integrado. |
| Retenção, contexto opcional e ruído de ASR | T040, T052–T055 | DONE | 100% | Cartões mantidos, contexto opcional consentido e proteção contra ruído de ASR. |
| Prontidão de contexto e agendamento | T058 | DONE | 100% | Gatilhos locais e debounce compartilhado, com pedido manual preservado. |
| Orçamento por modalidade | T025 | TODO | 0% | Estimar e limitar custo de texto, imagem e áudio remoto. A execução depende da T016, que está adiada. |
| Avaliação de qualidade e uso | T027 | DONE | 100% | Protocolo offline e comparação real limitada registrados. |
| Entrevista de TI simulada | T089, T090 | DONE | 100% | Replay de referência e Apple STT, com avaliação cega de utilidade e abstenção. [Resultados da T090](evidence/tasks/T090.md). |
| Feedback local dos cartões | T064 | DONE | 100% | Classificações e métricas locais sem persistir conteúdo sensível. |
| Verificação factual de vídeos | T078 | DONE | 100% | Correção verificada na fonte do cartão e abstenção nas frases verdadeira e ambígua do ensaio sintético. [Evidências da T078](evidence/tasks/T078.md). |
| Falhas nas sugestões | T079 | DONE | 100% | O painel exibe o motivo da falha; T033 acrescentou recuperação manual limitada de erro de rede. [Evidências da T079](evidence/tasks/T079.md). |
| Verificação conservadora e feedback textual | T092 | DONE | 100% | Exige contexto factual suficiente e aceita comentários locais. Inclui salvamento local da conversa e dos cartões. [Evidências da T092](evidence/tasks/T092.md). |
| POC textual com Opik local | T094 | DONE | 100% | Gravação local, feedback sintético e comparação com o otimizador verificados. [Resultados e limites](evidence/tasks/T094.md). |
| Dados para replay por tentativa | T095 | DONE | 100% | Cópia opcional em JSON privado com fala, pedidos, resultados, cartões e feedback. [Evidências](evidence/tasks/T095.md). |
| Ciclo de melhoria dos prompts | T096 | DEFERRED | — | Fluxo sintético no Opik verificado. Falta aplicar o protocolo e a revisão humana cega a reuniões exportadas pela T095. [Roteiro e evidências](evidence/tasks/T096.md). |
| Pesquisa de integração com Codex | T097 | TODO | 0% | Após validar o ciclo, investigar interfaces oficiais, uso permitido da assinatura e um adaptador independente do código do Opik. |

## 5. UI/UX e overlay — 100%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Painel, cartões, preferências e layout compacto | T007, T010, T041–T043, T046–T048 | DONE | 100% | Base acessível, redimensionável e utilizável durante sessão. |
| Visualizações do overlay | T067, T077 | DONE | 100% | Completa, somente transcrição e somente assistência, com seletor acessível e layout responsivo. [Evidências da T077](evidence/tasks/T077.md). |
| Atalhos globais configuráveis | T068 | DONE | 100% | Mostrar ou ocultar a janela, pausar ou retomar, parar e pedir ajuda. Configuração com confirmação, detecção de conflitos e suspensão durante edição no painel. [Evidências e limites](evidence/tasks/T068.md). |
| Design e reformulação de preferências | T074, T076 | DONE | 100% | Áreas com resumo dos valores salvos, confirmação de descarte e prontidão local preservada. [Evidências da T076](evidence/tasks/T076.md). |
| Redesign da experiência de reunião | T080 | DONE | 100% | Sessão, consentimento e Preferências redesenhados e verificados no Electron em janela normal, compacta e com zoom de 200%. [Comparação visual](evidence/tasks/T080.md). |
| Múltiplos monitores, histórico, troca de fonte e controles separados | T045, T049–T051 | DEFERRED | — | Retomar somente após evidência de prioridade de uso. |

## 6. Resultados e fluxo da reunião — 100%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Live Meeting Brief com evidências | T060 | DONE | 100% | Tópico, decisões, ações, perguntas e riscos ligados à fala/horário. |
| Perfis de reunião | T061 | DONE | 100% | Descoberta, status, entrevista, negociação e revisão técnica; modo sem perfil preservado. |
| Escolha do assistente por sessão | T075 | DONE | 100% | Cada sessão começa em **Sem perfil**. O usuário escolhe o foco ao habilitar sugestões, com consentimento separado. [Evidências da T075](evidence/tasks/T075.md). |
| Ações/decisões revisáveis | T066 | DONE | 100% | Confirmar, corrigir ou descartar itens ligados às evidências. |
| Salvar conversa e sugestões | T088 | DONE | 100% | Prévia e arquivo Markdown após escolha da pessoa, com conteúdo mantido em memória até salvar ou descartar. [Evidências](evidence/tasks/T088.md). |
| Ampliar a exportação | T069 | DONE | 100% | Prévia com resultados revisados e exportação também em texto e JSON. |

A T092 grava transcrição final e cartões localmente ao parar uma sessão Apple Local com a cópia habilitada. A opção vem marcada e pode ser desativada por sessão. A avaliação tem finalidade e autorização próprias.

## 7. Segurança, privacidade e distribuição — 58%

| Funcionalidade | Tarefas | Estado | Progresso | Próximo resultado |
| --- | --- | --- | ---: | --- |
| Consentimento reversível por sessão | T008 | DONE | 100% | Preservar captura/envio separados e cleanup no stop/revogação. |
| Baseline Electron + helper | T032 | DONE | 100% | Auditoria e evidências do baseline registradas; distribuição endurecida segue T072. |
| Prontidão e permissões | T065 | DONE | 100% | Aceita para uso local; ensaios em Mac limpo e após mudança de assinatura permanecem em T102. |
| Regressão prolongada | T033 | DONE | 100% | Soaks mock e Apple local aprovados; recuperação manual de rede comprovada sinteticamente, sem ensaio de rede real. [Evidências](evidence/tasks/T033.md). |
| Pacote macOS | T034, T102 | DONE / TODO | 50% | Pacote local verificado; assinatura de distribuição, Mac limpo e mudança de identidade/TCC aguardam recursos humanos em T102. [Evidências](evidence/tasks/T034.md). |
| Diagnóstico privado | T070 | DONE | 100% | Prévia e exportação local sanitizadas, com validação no processo principal. [Evidências e limites](evidence/tasks/T070.md). |
| Hardening do artefato | T072 | TODO | 0% | Fuses restritos, ASAR íntegro/exclusivo, DevTools/protocolo limitados, nested code assinado e notarização verificada. |
| Revisão de distribuição | T035 | TODO | 0% | Aceite macOS baseado no pacote endurecido, com evidências da assistência visual registradas em T028 e T029. |
| Atualizações seguras | T071 | TODO | 0% | Atualização assinada, adiável e compatível com reunião/TCC; hospedagem é decisão separada. |
| Captura manual e análise de tela | T028, T029 | DEFERRED / TODO | — | Captura integrada e testes offline preservados; faltam ensaios físicos, confirmação da janela e visão de participante. T029 depende da conclusão de T028. [Evidências](evidence/tasks/T028.md). |
| Proteção do overlay | T030 | DONE | 100% | Proteção ativa no painel macOS e orientação de compartilhamento seletivo. [Ensaio e limites](evidence/tasks/T030.md). |
| Matriz de compartilhamento | T031 | DEFERRED | — | Ensaios de compartilhamento por tela e por janela em Meet, Teams e Zoom. |

A antiga dependência de T032 em fallback remoto e screenshot foi removida: o baseline local agora pode ser auditado antes desses recursos. T035 também não depende mais de uma matriz visual adiada; ela permanece uma fase separada e não será declarada validada.

## 8. Windows futuro — 27%

| Funcionalidade | Tarefas | Estado | Progresso | Condição de retomada |
| --- | --- | --- | ---: | --- |
| Pesquisa, arquitetura, POC e distribuição Windows | T036–T039, T108, T110–T115 | DONE / TODO | 27% | Pesquisa, desenho e gate `verify-windows` (T110) concluídos. T038 reativada pelo usuário. A sonda offline está pronta; faltam o helper com ciclo de sessão (T111), a transcrição contínua (T112), o provider (T113), a jornada no app (T114) e os gates gerais no Windows (T115). Depois, o ensaio com duas fontes físicas independentes (T108 e T038). T039 depende da POC real. [Fontes](evidence/tasks/T036.md), [desenho](evidence/tasks/T037.md) e [sonda e retomada](evidence/tasks/T038.md). |

## Guardrails de produto

- Descartar áudio bruto. Manter a opção de desativar a cópia local da transcrição e dos cartões por sessão.
- Não adicionar câmera, Bluetooth, Accessibility ou Apple Events sem funcionalidade e aceite específicos.
- Não enviar feedback, diagnóstico, screenshot ou exportação automaticamente.
- Não prometer diarização, precisão perfeita, overlay universalmente invisível ou ausência total de custo.
- Não usar integrações/telemetria para ultrapassar consentimento, fronteiras IPC ou segredo no main/cofre do SO.
- Usar [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md) para gates, [WORKFLOW.md](WORKFLOW.md) para sessão/commit e [PROGRESS.md](PROGRESS.md) para o handoff curto.

Referências técnicas: [Apple SpeechAnalyzer](https://developer.apple.com/documentation/speech/speechanalyzer), [SpeechTranscriber](https://developer.apple.com/documentation/speech/speechtranscriber), [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit/capturing-screen-content-in-macos) e [referência exploratória](REFERENCIA-STT-APPLE.md).
