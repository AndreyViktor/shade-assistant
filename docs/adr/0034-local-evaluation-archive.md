# ADR 0034 — Arquivo local para avaliação de sugestões

Data: 2026-12-08. T095.

## Contexto

Os arquivos da cópia comum guardam transcrição e cartões. O exportador de métricas guarda contagens. O replay precisa da entrada efetiva enviada em cada tentativa, da saída validada e dos votos associados aos cartões exibidos.

## Decisão

Uma opção explícita por sessão, desligada por padrão, autoriza a cópia para avaliação quando a gravação local da conversa e as sugestões também estão habilitadas. O main retém em memória limitada os corpos efetivamente despachados pelo provider, os resultados validados e os IDs dos cartões. Guarda o voto vigente por cartão ao encerrar. A escolha de avaliação não concede permissões de rede.

Ao parar explicitamente e com sucesso, a cópia de avaliação grava um único `sessao.json` privado e versionado na pasta da sessão. Inclui as falas finais, tentativas com resultados vazios ou falhas, cartões e feedback por ID. A versão do prompt usa o hash das instruções efetivas. Um pedido que não chegou a ser despachado tem entrada ausente. A revisão do Electron apresenta conversa e cartões como na cópia existente. Os corpos acumulados, a associação e os comentários do arquivo seguem pelo main até o disco.

Revogar sugestões descarta a coleta de avaliação. Desativar e apagar a cópia descarta toda a sessão em preparação. Limpar feedback remove os votos da próxima gravação e descartar um cartão remove o cartão e o seu voto. Pedidos efetivamente enviados continuam representando o contexto daquele momento enquanto a avaliação estiver autorizada. Os arquivos persistidos ficam sob controle da pessoa no Mac.

## Alternativas e consequências

O envio direto ao Opik criaria dependência durante a sessão. Reconstruir a entrada após a reunião perderia o recorte e as opções efetivamente enviados. O arquivo mantém o replay independente do aplicativo. A cópia padrão continua usando os dois JSON da T092. Arquivos anteriores continuam como registros parciais para revisão e não ganham metadados por inferência. O replay está sujeito à versão do modelo e à variação de ferramentas externas. Os arquivos estão em texto claro com acesso limitado pelo sistema de arquivos.
