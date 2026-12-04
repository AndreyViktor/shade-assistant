# ADR 0033 — Cópia opcional da sessão local

26 de novembro de 2026 · T088, ampliada em 27 de novembro pela T069

## Contexto

A pessoa pode querer levar a conversa e as sugestões para um arquivo ao final da reunião. O painel mostra até 12 segmentos. O contexto de IA resume falas antigas após quatro minutos. Ambos perdem detalhes necessários para uma cópia fiel. O diagnóstico de feedback tem outra finalidade e continua contendo somente contagens anônimas. [Proposta da T081](../evidence/tasks/T081.md) · [ADR 0030](0030-local-suggestion-feedback.md)

## Decisão

A cada início de sessão Apple Local, a pessoa pode escolher preparar uma cópia. A opção começa desligada e independe do consentimento para sugestões. O processo principal reúne em memória falas finais reconciliadas, fonte, tempos e cartões aceitos para exibição. A reconciliação de eco e o descarte de cartões atualizam a cópia. Pausar suspende a coleta e preserva o conteúdo já reunido. Revogar sugestões encerra novos envios e permite excluir cartões da cópia. Desativar a cópia elimina o conteúdo reunido.

O limite é de 1.000 falas finais e 1.000.000 de unidades UTF-16 no texto dessas falas. Quando um desses limites impedir a inclusão de uma fala, a coleta de novas falas termina e a pessoa vê um aviso de incompletude com o intervalo coberto. A cópia comporta até 800 cartões, em linha com o orçamento máximo de sugestões da sessão. [ADR 0026](0026-all-live-suggestion-cards.md)

Encerrar interrompe a captura e os pedidos antes da revisão. A pessoa escolhe conversa, sugestões ou ambas e confere a prévia do Markdown. O IPC v13 valida a ação, o identificador da cópia e a seleção. O main gera o documento a partir do próprio estado. Falas e textos de cartões ficam em blocos de código indentados no Markdown. A prévia os exibe como texto, inclusive quando contêm HTML ou sintaxe de imagens.

Salvar abre um diálogo nativo. O destino escolhido recebe um arquivo temporário privado, substituído no destino por renomeação atômica. Cancelar a escolha preserva a prévia. Uma falha de escrita permite tentar novamente e mantém o arquivo anterior. Descartar, iniciar outra sessão ou fechar/recarregar a janela elimina a cópia em memória, inclusive enquanto o diálogo aguarda uma escolha.

## Alternativas e consequências

Usar o histórico visível do painel ou o contexto da IA perderia as primeiras falas de reuniões longas. Gravar durante a captura criaria um arquivo antes da escolha de conteúdo e destino. A separação em memória permite revisar a seleção e limita a quantidade de conteúdo que pode sobreviver até o encerramento. Um arquivo salvo permanece sob controle de quem escolheu o destino.

## Evolução T069 — formatos e resultados revisados

Com a cópia habilitada, a parada explícita recolhe os resultados vigentes antes de limpar o painel. A prévia fica disponível quando o provedor confirma o encerramento. Decisões, ações, perguntas e riscos preservam o estado de revisão, a versão e a origem. Uma correção identifica o texto vigente e a proposta original. Descartar o resultado ou revogar as sugestões antes de parar também o remove da futura exportação. [Revisão e evidências da T066](0027-live-structured-results.md)

O IPC de sessão v15 transporta uma cópia estruturada com os limites da coleta. A pessoa escolhe o formato e as seções. Pode exportar apenas as evidências ou incluí-las com os tipos de resultado e cartões escolhidos. O documento JSON usa coleções, com os tempos de fala em milissegundos. A prévia e o main aplicam o mesmo serializador em Markdown, texto e JSON. Cada formato oferece sua extensão no diálogo de destino.

O pedido de salvamento contém identificador, formato e seleção. Após a escolha do destino, o main verifica a validade da cópia e gera o conteúdo para a escrita privada. A exportação funciona localmente e independe de qualquer serviço de rede.

## Evolução T092 — gravação automática ao parar

A opção começa marcada na confirmação de cada reunião local. Desmarcá-la ou desativar a cópia durante a reunião impede a gravação. A parada explícita bem-sucedida cria uma pasta exclusiva por sessão em `conversas/` na raiz do projeto. A distribuição instalada usa a pasta de dados locais do aplicativo porque o pacote é somente leitura. Cada pasta recebe `transcricao.json` e `cartoes.json`, inclusive quando uma lista está vazia. A escrita cria arquivos com modo 0600 e diretório de sessão com modo 0700. Uma colisão preserva a sessão anterior. Uma falha de gravação mantém a prévia para exportação manual.

Os arquivos contêm texto claro e permanecem no disco até remoção pela pessoa. A cópia automática inclui as citações dos cartões e a indicação de incompletude. Resultados estruturados ficam disponíveis para exportação seletiva. O aplicativo continua sem gravar áudio e a opção funciona sem IA. Fechar a janela, recarregar ou falhar durante a captura descarta a coleta em memória. O Git e a formatação do projeto ignoram a pasta de conversas.
