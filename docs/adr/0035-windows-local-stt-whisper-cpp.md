# ADR 0035 — Direção de STT local para Windows: whisper.cpp

Data: 2026-12-08. D023.

## Contexto

O MVP permanece macOS, com captura e STT locais implementados pelo projeto em Swift usando APIs Apple. Windows é uma fase futura. O projeto precisa de uma direção para o STT local que possa ser integrada ao Electron sem enviar áudio a um serviço remoto.

`whisper.cpp` é uma implementação C/C++ do Whisper com suporte declarado a Windows, CPU e quantização. Handy é um aplicativo desktop que usa motores como Whisper e Parakeet; não é uma biblioteca de integração. A API Windows `SpeechRecognition` mais antiga tem requisitos de identidade MSIX e sua gramática padrão de ditado usa serviço remoto. A API Windows AI Speech Recognition mais recente oferece reconhecimento local, mas a documentação consultada a identifica como experimental e não suportada para produção.

Fontes primárias:

- [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
- [OpenAI Whisper](https://github.com/openai/whisper)
- [Handy](https://github.com/cjpais/Handy)
- [Windows AI Speech Recognition](https://learn.microsoft.com/en-us/windows/ai/apis/speech-recognition)
- [Speech recognition in Windows apps](https://learn.microsoft.com/en-us/windows/apps/develop/input/speech-recognition)

## Decisão

Usar `whisper.cpp` como direção técnica para o futuro STT local de Windows, integrado por código/helper nativo mantido pelo projeto. Não empacotar nem executar o aplicativo Handy. Manter o áudio local; texto enviado posteriormente para sugestões continua sujeito ao consentimento e às regras existentes. Qualquer download de modelos deve ser informado e autorizado pela pessoa.

Esta decisão não seleciona um modelo/tamanho, API de captura, estratégia de streaming, formato final de distribuição ou configuração de aceleração. A compatibilidade das duas fontes de áudio, a qualidade em `pt-BR`/`en-US`, latência, CPU/memória, permissões e licenças dos assets precisam ser validadas nas tarefas Windows. A alegação de licença upstream não substitui a revisão das licenças transitivas e dos assets no empacotamento.

## Alternativas e consequências

- **APIs Windows nativas:** potencial alternativa futura; a API mais recente é experimental e a API WinRT antiga não fornece uma base simples e uniformemente local para ditado livre em app desktop.
- **Handy:** referência útil de produto e candidato para comparar modelos, mas seu fluxo de aplicativo não é uma biblioteca embutível no Meeting Copilot.
- **faster-whisper:** implementação eficiente do Whisper, mas adiciona runtime Python e pode exigir dependências adicionais para aceleração GPU.
- **sherpa-onnx / Vosk:** alternativas locais relevantes, em especial para cenários de streaming ou footprint menor; exigiriam seleção e validação de modelos próprios.

`whisper.cpp` oferece uma base nativa e offline com modelos Whisper multilíngues, mas não garante por si só transcrição contínua com parciais estáveis nem captura do áudio do sistema. Chunking, reconciliação, captura e experiência ao vivo continuam trabalho do projeto. Nenhuma medição real em Windows foi realizada por esta decisão.

Atualização de 2026-12-10: por decisão do usuário, a pesquisa T036 pode ocorrer em paralelo à T035 e está `TODO`; T037–T039 permanecem `DEFERRED`. A liberação da pesquisa não autoriza iniciar POC, instalar dependências, baixar modelos ou alterar o MVP macOS. Ver [TASKS.md](../TASKS.md) e [ROADMAP.md](../ROADMAP.md).
