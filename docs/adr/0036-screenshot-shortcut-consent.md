# ADR 0036 — Autorização de análise visual pelo atalho

2026-12-08 · T099 · Especificação para T028 e T029.

## Contexto

A revisão obrigatória de cada imagem exigia mudar o foco e abrir uma prévia durante o compartilhamento. O app já mantém consentimentos por modalidade em memória e registra atalhos globais no processo principal.

## Decisão

A preparação da reunião oferece uma autorização revogável para enviar a janela ativa à OpenAI quando a pessoa acionar o atalho de análise. Essa opção começa desligada. Um acionamento deliberado autoriza exatamente uma imagem. O main valida o gesto nativo, a janela externa em foco, a sessão e o orçamento. A autorização de texto governa qualquer trecho de conversa que acompanhe a imagem. Encerrar a sessão elimina a autorização.

## Alternativas e consequências

A revisão pelo painel atende quem precisa recortar ou ocultar conteúdo. Nesse fluxo, o botão **Analisar** autoriza o envio dos pixels revisados. No atalho direto, a janela ativa inteira pode conter dados sensíveis, o que deve estar explícito ao habilitá-lo. Com o painel oculto, respostas e falhas ficam disponíveis para consulta na sessão. Os ensaios de T028 e T029 verificam foco, visibilidade e quantidade de envios nos dois fluxos. [Critérios do produto](../PRD.md#45-assistência-a-partir-de-uma-captura).
