# Meeting Copilot

A real time desktop meeting assistant for macOS, built with Electron, React and TypeScript. Transcription runs locally with Apple speech recognition implemented in Swift, and AI suggestions are optional and consent based. An overlay shows recent speech, results and cards during the call.

This project was built with Flexus, my autonomous software factory, as its first real consumer.

Built by Andrey Viktor Kandauroff, Senior Mobile Engineer (Android/Kotlin, React Native), Curitiba, Brazil, remote. Profile: https://github.com/AndreyViktor

---

Detailed working documentation below is in Portuguese.

Assistente desktop de reuniões em tempo real, feito com Electron, React e TypeScript. O objetivo do MVP é executar localmente no macOS, com transcrição Apple implementada pelo projeto em Swift e sugestões de IA opcionais e autorizadas.

## Status

O app macOS tem demonstração offline, transcrição Apple Local e sugestões de IA opcionais. O overlay mostra falas recentes, resultados e cartões, com visualizações configuráveis e atalhos globais. O empacotamento para distribuição segue em [T102](docs/TASKS.md#m23--continuação-do-pacote-macos). O fallback OpenAI STT (T016) está adiado; a pesquisa Windows está concluída, mas a POC permanece bloqueada até corrigir os gates e obter autorizações aplicáveis.

## Executar

Requer Node.js **26.0.0** (`.nvmrc`) e npm. Com `nvm` instalado:

```bash
nvm use
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run dev
```

No macOS, `npm run dev` também compila o helper Swift dentro de um app nativo com descrições de uso do microfone e do áudio do sistema. A aplicação abre sem captura ativa, com Apple Local como ação principal e a DEMO offline em **Preferências → Diagnóstico**. Apple Local só solicita permissões após seleção do modo, consentimento explícito e início da sessão. A primeira autorização de gravação de tela/áudio pode exigir aprovação em Ajustes do Sistema e reabertura do Meeting Copilot. Para compilar e abrir o build:

```bash
npm run build
npm start
```

Instruções adicionais de instalação, testes e gates Swift estão em [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). O roteiro de demonstração está em [docs/DEMO.md](docs/DEMO.md). O ensaio real da transcrição no overlay está em [docs/evidence/tasks/T017.md](docs/evidence/tasks/T017.md).

## Preferências e início da sessão

Em **Preferências → Áudio e transcrição**, escolha a fonte, o idioma e o fornecedor. Em **Sugestões de IA**, escolha o fornecedor e o modelo e importe ou remova a chave OpenAI pelo fluxo seguro do Mac. Use **Salvar preferências** para aplicar essas escolhas à próxima sessão. Voltar com alterações pendentes pede confirmação para descartá-las. Em **Permissões e prontidão**, confira o estado antes de iniciar a captura.

Para iniciar, confirme a captura. Se habilitar **Adicionar sugestões de IA**, você pode escolher o **Foco do assistente**, que começa em **Sem perfil** a cada sessão. Revise o limite de pedidos e confirme o envio de texto e o custo da API para aquela reunião.

Ao iniciar a transcrição local, **Salvar transcrição e cartões automaticamente ao parar** vem marcado, inclusive com a IA desativada. A parada explícita grava `transcricao.json` e `cartoes.json` em `conversas/<id-da-sessão>/` na raiz do projeto (na versão instalada, na pasta de dados do app). São arquivos locais em texto claro, com acesso restrito à conta. Desmarque antes de iniciar ou desative a cópia durante a sessão para evitar a gravação. Para apagar os arquivos já salvos, remova a pasta da sessão no Finder. Ao parar, escolha Markdown, texto ou JSON e marque o conteúdo que deseja salvar. A prévia pode incluir conversa, sugestões, decisões, ações, perguntas, riscos e evidências. Resultados corrigidos identificam a correção e a proposta original. Confira a prévia e escolha o destino no diálogo do Mac. Cancelar mantém a prévia disponível. Descartar a cópia, iniciar outra sessão ou fechar a janela apaga o conteúdo em memória.

Para preparar uma sessão para avaliação, habilite sugestões e marque também **Salvar um arquivo para avaliar sugestões** antes de iniciar. Ao parar, essa opção grava a cópia automática como um único `sessao.json` com a transcrição, os pedidos efetivos, os resultados e o feedback por cartão. A avaliação pode usar esse arquivo depois da reunião. Se você revogar sugestões durante a reunião, o app descarta os dados adicionais de avaliação e volta à cópia comum.

Preferências antigas válidas são migradas automaticamente. A opção bilíngue legada passa a pt-BR, e o perfil padrão legado é removido. Arquivos inválidos são preservados.

## Visualizações e atalhos do overlay

O painel **Sessão local** mostra o estado, a fonte de áudio e o idioma junto dos controles de início, pausa e parada. Na barra logo abaixo, escolha **Completa**, **Transcrição** ou **Assistência**, ou abra **Preferências**. A troca de visualização preserva a sessão em andamento.

Quando você autoriza sugestões, a assistência mostra primeiro os cartões mais recentes. Os resultados com suas falas de suporte ficam abaixo da lista. O rodapé indica o estado da captura e se o envio de texto à OpenAI está autorizado.

Em **Preferências → Atalhos globais**, configure ou restaure as combinações do macOS. Todos os atalhos padrão usam **⌘ + ⌥ + ⇧** com **F9** para mostrar ou ocultar a janela, **F10** para pausar ou retomar, **F11** para parar e **F12** para pedir ajuda. Confirme para aplicar a alteração. Os atalhos são suspensos enquanto um campo editável do painel está em foco, e o pedido manual respeita o consentimento e o limite da sessão.

## Chave OpenAI no desenvolvimento

Configuração e precedência da chave de desenvolvimento estão em [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#chave-openai-em-desenvolvimento). A transcrição local não precisa de chave.

## Diagnosticar sugestões

Durante a transcrição local, abra **Preferências → Diagnóstico → Diagnóstico OpenAI** para ver o modelo, a classificação local, as tentativas, o status HTTP e a duração da última chamada. **Ver corpo da última requisição** mostra o texto, o resumo, as instruções e o formato enviados. Abrir o diagnóstico não faz chamadas.

Para testar o fluxo, inicie uma sessão com **Adicionar sugestões de IA**, autorize o envio e diga em Português (Brasil): “Qual é o prazo do projeto fictício Aurora?”. Aguarde a fala final. O painel diferencia espera por fala final, chamada em andamento, resposta vazia e falhas. Trechos finais são agrupados para avaliação, com intervalo mínimo de 10 segundos. O limite inicial é de 10 tentativas, inclusive falhas; após esgotá-lo, pare e inicie outra sessão autorizada. A API tem cobrança separada do ChatGPT Plus.

O diagnóstico fica em memória e só guarda a última tentativa. Pausar limpa o corpo; parar ou desativar sugestões limpa tudo. Uma chamada cancelada pode já ter sido enviada. Dados sintéticos dos testes automatizados não comprovam a conexão real da sua conta.

## Documentação

- [PRD](docs/PRD.md) — escopo e comportamento esperado.
- [Roadmap](docs/ROADMAP.md) e [tarefas](docs/TASKS.md) — marcos, dependências e aceite.
- [Progresso](docs/PROGRESS.md) — estado vigente e tarefas em andamento; histórico até a T106 em [PROGRESS-HISTORY](docs/PROGRESS-HISTORY.md).
- [Decisões](docs/DECISIONS.md) — decisões confirmadas e questões abertas.
- [Arquitetura](docs/ARCHITECTURE.md) — desenho técnico vigente, limites e evoluções planejadas.
- [Padrões de engenharia](docs/ENGINEERING-STANDARDS.md) e [fluxo de trabalho](docs/WORKFLOW.md) — contribuições e validação.

`docs/TASKS.md` é a fonte de estado e aceite; `docs/PROGRESS.md` é o handoff atual. Evidências detalhadas ficam nos documentos especializados ligados por tarefa.

## Pacote local de teste no macOS

No Mac com Xcode 26 e Node 26, `npm run package:macos:local` compila o helper e o app e imprime o caminho de um novo `Meeting Copilot.app` em `.release/`. Para verificar o pacote criado neste Mac, execute `MEETING_COPILOT_LOCAL_PACKAGE="/caminho/Meeting Copilot.app" npx playwright test tests/e2e/packaged-local.spec.ts`. O teste abre o app com perfil temporário e consulta prontidão sem iniciar captura.

Este artefato é somente para desenvolvimento local: assinaturas ad hoc não estabelecem identidade estável, o código está fora de ASAR e o pacote não foi notarizado nem validado em Mac limpo. Não distribuir: os ensaios e a assinatura de distribuição continuam em T102 e o hardening em T072. O helper usa as descrições de microfone, áudio do sistema/tela e Speech em seu `Info.plist`, hardened runtime e nenhum entitlement; o host também declara as descrições de uso. As permissões dependem da atribuição TCC observada no Mac e não são concedidas pela assinatura. O pacote não inclui transcritor externo; a disponibilidade de recursos Apple depende do sistema.
