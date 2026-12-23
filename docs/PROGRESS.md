# Estado atual e handoff

Este arquivo guarda somente o estado vigente e uma seção por tarefa em andamento. Estados, dependências e aceite ficam em [TASKS.md](TASKS.md).

O backlog usa o [ciclo por papéis do Flexus](WORKFLOW.md) desde a [T107](evidence/T107.md). T110 está em andamento.

**Aguardando pessoa:** T102 requer Mac limpo e identidade Developer ID; T072 e T035 dependem dela. T100 requer autorização de captura e equipamento de áudio.

**Adiada por enquanto:** T038, por decisão do usuário. T039 depende dela. A implementação offline está concluída; a retomada requer T108, com duas fontes físicas independentes, e T110, o gate `verify-windows`. [Evidências](evidence/tasks/T038.md).

**Próximo passo:** concluir a T110 pelo ciclo por papéis. Depois, a seleção automática aponta T083, que precisa das saídas autorizadas do Perssua para concluir o aceite.

## T110 — Gate `verify-windows`

**Estado:** `IN_PROGRESS`, plano do technical planner registrado em [docs/handoffs/T110/2-technical_planner.json](handoffs/T110/2-technical_planner.json).

**Objetivo:** compilar `native/windows` com o `csc.exe` do Windows, com avisos como erros, e executar `--self-test` em diretório temporário no disco do Windows, a partir do WSL2 e do Windows nativo, sem abrir áudio, rede ou modelo.

**Plano:**

1. `scripts/verify-windows.sh`: detecta WSL2 com interop ou Windows nativo com o `sh` do Git for Windows, copia os `.cs` para um diretório temporário no disco do Windows, compila conforme a receita da [T038](evidence/tasks/T038.md#reprodução-offline), executa somente `--self-test` e remove o diretório. Sem acesso ao Windows, reprova.
2. `scripts/verify-windows-task.sh`: com acesso ao Windows, executa a verificação completa. Sem acesso, dispensa só quando `native/windows` e `scripts/*windows*` não mudaram desde o ancestral comum de `origin/main`, informando a dispensa; nos demais casos, reprova. Segue o padrão de `scripts/verify-swift-task.sh`.
3. Catálogo: `verify-windows-task` na etapa task e `verify-windows` em feature e release, sem perfil; scripts npm `verify:windows` e `verify:windows:task`.
4. Testes Vitest com executáveis falsos no `PATH`, no padrão de `tests/tooling/verifySwiftTask.test.ts`.
5. Documentar em `DEVELOPMENT.md` e `ENGINEERING-STANDARDS.md` o gate e como Vitest, build e smoke rodam no Windows em checkout e `node_modules` próprios. Registrar D028.
6. Evidência em `docs/evidence/T110.md`: execuções reais no WSL2 e no Windows nativo, uma reprovação por erro de compilação, outra por falha do autoteste, a execução pelo Runner e o comportamento da sandbox.

**Gates:** os da etapa task do runtime, mais o novo `verify-windows-task`.

**Bloqueios possíveis:** na sandbox do planner, o interop do WSL falhou (`UtilBindVsockAnyPort ... socket failed 1`), então as execuções reais exigem escalada ou o Runner. Com o gate no catálogo, as etapas feature e release passam a exigir Mac e Windows, e nenhum host único aprova as duas; a decisão sobre como executá-las cabe à pessoa responsável.

**Teste RED (tester):** [tests/tooling/verifyWindows.test.ts](../tests/tooling/verifyWindows.test.ts) cobre C1 a C6 com executáveis falsos. O gate `test` reprova só esse arquivo, com 19 falhas `AssertionError` (script ausente, em que o `sh` sai com 2, e catálogo sem as entradas). Handoff em [docs/handoffs/T110/4-tester.json](handoffs/T110/4-tester.json), que substitui o [3-tester.json](handoffs/T110/3-tester.json) da sessão recusada. A validação com implementação de referência descartável relatada na sessão recusada não foi repetida; as mutações citadas ficam para o developer e o reviewer. Copiar outros arquivos além de `.cs` para o temporário não é reprovado, e isso fica registrado como limite.

**Implementação (developer):** scripts `verify-windows.sh` e `verify-windows-task.sh`, catálogo, scripts npm, DEVELOPMENT, ENGINEERING-STANDARDS e D028. Os 19 testes do RED passam. Execuções reais no WSL2 e no Git for Windows aprovaram; reprovações reais por erro de compilação, por aviso e por falha do autoteste registradas. A sandbox dos agentes bloqueia o interop. [Evidências](evidence/T110.md) e handoff em [docs/handoffs/T110/5-developer.json](handoffs/T110/5-developer.json).

**Próximo passo:** revisão. Conferir se o Runner executou `verify-windows-task` no WSL2; caso não, registrar a execução seguinte do Runner sobre o catálogo atualizado.
