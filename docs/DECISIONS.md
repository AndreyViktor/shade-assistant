# Decisões e questões abertas — Meeting Copilot

Decisões confirmadas pelo usuário prevalecem sobre propostas e hipóteses antigas. Padrões e gates de código ficam em [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md); o escopo do produto, em [PRD.md](PRD.md).

## Decisões confirmadas

- **D001–D006:** app desktop Electron + React + TypeScript; execução local como prioridade; assistência durante reuniões autorizadas; proteção do overlay desejada sem prometer invisibilidade; Codex como ferramenta de desenvolvimento; OpenAI API preferida para sugestões e visão.
- **D007–D009:** transcrição Apple local prioritária no Mac; macOS primeiro; o MVP implementará seu próprio módulo de transcrição em Swift usando APIs Apple. STT remoto OpenAI é fallback consentido; ferramentas externas de STT não serão dependências do MVP macOS.
- **D010–D011:** oferecer pt-BR e avaliar pt-BR+en-US somente após validação; o MVP atual é macOS.
- **D012:** priorizar código organizado, testável e fácil de manter; seguir os padrões de engenharia do projeto.
- **D013–D015:** Git local simples, ao menos um commit por tarefa concluída e sem push automático; uma sessão Codex nova por tarefa; executor Python opcional e limitado para abrir `codex exec` independente por tarefa. A sessão por tarefa vale só para a contingência desde D026.

- **D016 (2026-11-06):** após informar funcionamento no app e conhecer as pendências, o usuário determinou considerar T018 validada. Aceitar a entrega temporal/eco textual atual, os gates e o retorno qualitativo como conclusão da tarefa; medições de p95/sobreposição reais e implementação/validação simultânea pt-BR+en-US permanecem questões abertas O002/O003, sem bloquear T018 ou o avanço T020/T021. Esta decisão não afirma que essas medições ocorreram nem habilita suporte bilíngue.

- **D017 (2026-11-06):** o usuário esclareceu que T016 não é dependência real de T019. Remover essa dependência; T019 trata exclusivamente da robustez/validação do ciclo Apple Local já implementado, reaproveitando os testes e aceites anteriores. Iniciar/pausar/retomar/parar já existem; a tarefa deve verificar lacunas de concorrência, falhas e encerramento do app/helper, corrigindo somente o necessário. Fallback remoto continua DEFERRED.

- **D018 (2026-11-11):** o usuário informou que T019 está validada e autorizou avançar se concluída. Registrar a confirmação como aceite manual da entrega Apple Local existente, junto dos gates automatizados e evidências anteriores. A confirmação não detalha cenários de quit/reload, medições ou inspeção de processos; não afirmar que esses ensaios específicos ocorreram nem que o risco estático foi corrigido. Manter esse risco em O008 para revisão na integração/auditoria.

- **D019 (2026-11-12):** após relatar a geração real de dois cartões, o usuário confirmou todos os pontos solicitados para T024: funcionamento sem sugestões, pausa/retomada, revogação com transcrição preservada e parada/fechamento/reabertura sem captura ou helper residuais nos cenários apresentados. Registrar como aceite manual informado pelo usuário; não inventar dados do ensaio nem alegar verificação de falhas de SO ou medição. A usabilidade permanece em T040–T043.

- **D020 (2026-11-13):** usuário confirmou validação do painel em um monitor, incluindo Spaces, tela cheia, interação e arraste/redimensionamento, e decidiu concluir T041 deixando o ensaio de dois monitores para T045. Isso não comprova comportamento com múltiplos monitores nem elimina a possibilidade de falha intermitente de foco.

- **D021 (2026-11-15):** a pedido do usuário, remover a retenção de apenas dois cartões reais. Mostrar todos os cards recebidos até descarte/limpeza, numa lista rolável com os mais recentes primeiro. O contrato limita cada resposta a oito cards e mantém o teto atual de 100 pedidos por sessão; o protocolo comporta até 800 e não descarta itens dentro desse orçamento. A DEMO continua com dois cards e expiração de 30 s. Ver [ADR 0026](adr/0026-all-live-suggestion-cards.md).

- **D022 (2026-11-24):** para o uso local privado, o usuário aceitou os gates e evidências existentes de T065 e transferiu para T034 os ensaios de prontidão em Mac limpo e após mudança real da identidade/assinatura. Esses ensaios devem ocorrer antes da entrega do pacote a desenvolvedores confiáveis. A decisão não declara que eles ocorreram nem altera os requisitos de assinatura/notarização de distribuição.

- **D023 (2026-12-08; atualizado em 2026-12-10):** `whisper.cpp` é a direção selecionada para STT local no Windows. Por decisão do usuário, T036–T039 podem ocorrer em paralelo à T035, observadas suas dependências e autorizações aplicáveis. Racional e limites em [ADR 0035](adr/0035-windows-local-stt-whisper-cpp.md).

- **D024 (2026-12-08).** Na primeira versão da assistência visual, o atalho captura a janela ativa. Todos os perfis analisam a imagem de acordo com seu objetivo. Um exercício sem indicação de linguagem no enunciado, editor ou conversa recebe solução em TypeScript. [Jornada e exemplos de aceite](PRD.md#45-assistência-a-partir-de-uma-captura).

- **D025 (2026-12-09):** RF13 permite recuperação limitada na mesma sessão por gesto manual após falha de transporte, sujeita a consentimento e orçamento, sem retry automático; demais falhas permanecem suspensas. [ADR 0038](adr/0038-manual-network-recovery.md).

- **D026 (2026-12-22):** adotar o ciclo por papéis do Flexus como entrada de execução do backlog, com runtime fixado, gates do produto executados pelo Runner e commits locais assinados autorizados. O harness é escolhido a cada execução. A entrada `run-codex-tasks.py` permanece como contingência até o fim do piloto. Por decisão do usuário, T038 fica adiada por enquanto, sem alterar seu aceite. [Operação](WORKFLOW.md).

- **D027 (2026-12-22):** permitir o ciclo por papéis fora do macOS, com uso previsto no WSL2, em tarefas que não alterem Swift. O gate da etapa task dispensa a verificação Swift só quando nada mudou em relação a `origin/main` e informa a dispensa; feature e release continuam exigindo o Mac. Uma quebra indireta do Swift pode aparecer só nessa verificação. [Evidências](evidence/T109.md).

- **D028 (2026-12-23):** verificar `native/windows` com o gate `verify-windows`, que compila com o `csc.exe` do Windows, com avisos como erros, e executa o autoteste a partir do WSL2 com interop ou do Git for Windows. Na etapa task, sem acesso ao Windows, o gate dispensa só quando `native/windows` e os scripts do gate não mudaram desde `origin/main` e informa a dispensa; feature e release sempre exigem o Windows. Como `verify-swift` exige o Mac, nenhum host único aprova hoje essas etapas; como executá-las fica para a pessoa responsável. [Evidências](evidence/T110.md).

- **D029 (2026-12-23):** por decisão do usuário, reativar a T038 e avançar as tarefas próprias de Windows no ambiente atual. A implementação sem hardware foi separada em T111–T115; o ensaio físico permanece em T108 e T038, com o mesmo aceite. Substitui o adiamento registrado em D026.

## Propostas técnicas reversíveis

Defaults sujeitos a validação de implementação; detalhes do fluxo e fronteiras estão em [ARCHITECTURE.md](ARCHITECTURE.md).

- **P001:** helper Swift próprio `MeetingCopilotTranscriber`, protocolo JSONL versionado do projeto, `spawn` sem shell e IPC restrito.
- **P002–P003:** Responses API para sugestões e visão, com modelos configuráveis e verificados quanto à disponibilidade, custo, latência e qualidade antes da integração.
- **P004–P006:** quantidade variável de sugestões úteis, sem preencher uma cota (até oito por resposta); gatilhos relevantes e silêncio deliberado; janela curta de contexto e cooldown inicial; DEMO offline com expiração e dados em memória por padrão. Cards reais não expiram nem são substituídos por contagem; descarte e limpeza do ciclo permanecem conforme [ADR 0026](adr/0026-all-live-suggestion-cards.md).
- **P007–P008:** chave do usuário protegida pelo cofre do sistema; limites de custo; providers selecionáveis. Áudio só sai do Mac no fallback remoto opt-in.
- **P009:** usar os padrões de engenharia existentes, com boundaries testados, testes e gates reproduzíveis; evitar camadas ou frameworks sem necessidade demonstrada.
- **P010:** feedback de cartões é temporário e local por sessão; diagnóstico e exportação explícita recebem somente totais anônimos, sem conteúdo da reunião ou envio automático. Ciclo, anonimização e IPC v11 em [ADR 0030](adr/0030-local-suggestion-feedback.md).

- **P011.** Para atender ao uso com o painel oculto, oferecer envio da janela ativa com um gesto após autorização por sessão. Manter a revisão com recorte como caminho opcional. [Autorização do envio por atalho](adr/0036-screenshot-shortcut-consent.md).

## Custos e privacidade

O uso da API é faturado separadamente da assinatura ChatGPT/Codex. Antes de qualquer teste pago, verificar preços, disponibilidade e saldo atuais; não habilitar faturamento, comprar créditos nem criar credenciais sem autorização. Na transcrição Apple local, áudio permanece no dispositivo, mas texto enviado para sugestões e imagens confirmadas podem ser enviados à OpenAI. Fallback remoto de STT envia áudio após consentimento específico.

## Questões abertas

Não bloqueiam tarefas independentes; atualize esta lista quando houver decisão do usuário.

- **O001:** estilo, frequência e nível de intervenção das sugestões.
- **O002:** validar o Swift próprio, integração Swift→Electron e qualidade real do modo bilíngue; resultados exploratórios não comprovam a implementação.
- **O003:** medir qualidade, latência, recursos e custos em uso representativo.
- **O004:** requisitos de consentimento e privacidade nos diferentes contextos de reunião.
- **O005:** macOS/hardware mínimos, disponibilidade de idiomas/assets, permissões TCC, assinatura/notarização e experiência em máquinas novas.
- **O006:** política para retenção opcional de histórico e perfis de reunião; o padrão atual é temporário/em memória.
- **O007:** necessidade de consultar documentos ou materiais do usuário durante a reunião; fora do escopo atual.

- **O008:** T024 acrescentou bloqueio de start durante inicialização/parada e coordenação de cleanup no quit, com regressões automatizadas para reload/restart e criação tardia do provider (ADR 0019). O usuário confirmou encerramento normal de captura/helper ao parar, fechar e reabrir (D019). Falhas de SO e cenários excepcionais permanecem sem ensaio específico, para T032; não há reprodução confirmada de helper órfão.

## Como aplicar

Defaults reversíveis podem mudar com justificativa e testes. Alterações de fronteira, contrato, tecnologia fundamental ou segurança exigem ADR. Não conceder permissões administrativas, instalar drivers, remover proteções do sistema, publicar, fazer push ou autorizar custos sem consentimento humano.
