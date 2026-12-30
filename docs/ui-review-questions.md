# Perguntas para a revisão da UI — v0.45.0

Este arquivo reúne decisões tomadas sem aprovação prévia durante o avanço autônomo da revisão. Nada aqui bloqueia o uso da versão; são pontos para confirmar quando você revisar cada tela.

Decisões estruturais já registradas: [`docs/ui-review-backlog.md`](ui-review-backlog.md) (itens D1–D4).

## Panels

1. O menu **⋯** do cartão tem **Edit layout**, **Duplicate**, **Rename** e **Delete**; **Open** fica visível. **Duplicate** abre a cópia direto em modo de edição. Confirmar se o fluxo está bom.
2. Continuam adiados: mini-preview do grid, fixar no topo, descrição/ícone/cor e templates.

## Checklists

3. **Resolvido na revisão:** **Show on overlay / Hide overlay** fica visível no cartão; **Edit** e **Delete** ficam no menu **⋯**.
4. Excluir um checklist que está no ar é permitido: a exclusão remove o item e limpa o estado “on air”. Confirmar se essa regra está correta.
5. Não foram implementados progresso de itens, duplicação de checklist nem criação a partir de modelo — continuam no backlog.

## OBS macros

6. Clicar no cartão dispara a macro; o lápis no canto abre a edição. A busca filtra localmente por nome e `event_message` (não existe tela de consulta separada de macros).
7. Excluir uma macro agora abre um `ConfirmDialog` compartilhado sobre o modal de edição, em vez de `window.confirm`.
8. O modal de edição foi traduzido para inglês e ganhou foco preso/Escape; o botão de remover imagem foi padronizado como **Remove image**.

## Streamer.bot events

9. As linhas da tabela não abrem mais o detalhe por clique em qualquer lugar: há um botão explícito **View** em cada linha, com foco devolvido ao fechar o modal. Confirmar se prefere manter a linha inteira clicável também.
10. Os filtros continuam aplicando automaticamente ao mudar data/tipo e o botão **Apply filters** força a recarga. Confirmar se o comportamento auto-aplicar deve permanecer ou se os filtros devem aplicar somente no botão.
11. O intervalo inicial continua sendo “hoje até hoje”; eventos antigos aparecem ajustando as datas.
12. O detalhe do evento virou um modal com cabeçalho, status, payload JSON e alerta gerado; o JSON longo rola dentro do modal.

## Cue sound

13. A tela foi traduzida e reorganizada em dois cartões (OBS Browser Source e Sound and volume). O volume continua com salvamento automático com debounce, sem botão Save; o texto explica isso.
14. **Test sound here** passou a ser a ação primária do cartão de som; **Send test ding to OBS** é secundária no cartão de OBS.
15. A URL copiada usa a origem atual da janela (`window.location.origin`), então em dev aponta para `localhost:5173` e em produção para a porta configurada.

## Componentes e escopo

16. `ConfirmDialog`, `CardActionMenu` e `PlusIcon` foram extraídos para `components/ui/` e Panels foi refatorada para usá-los. `RenamePanelDialog` ainda é local a Panels. Quando outra tela precisar de modal de formulário curto, devemos extrair um componente compartilhado? (Sugestão: sim.)
17. A versão **0.45.0** cobre: shell/navegação/i18n, **Panels**, **Checklists**, **OBS macros**, **Streamer.bot events** e **Cue sound**. Ainda não foram revisadas individualmente:
    - GIFs
    - Alert triggers
    - Twitch presets
    - Layout areas
    - Checklist editor
    - Painel — tela de detalhe/edição (`ControlPanelPage`)
    - Telas e formulários de clipes (Media Board, categorias, favoritos, editor de clipes)
    - Demais modais/editor de checklist e overlays
18. O bump usado foi **minor** (`0.44.0` → `0.45.0`) por incluir melhorias de UI e a funcionalidade de duplicar/renomear painéis. Confirmar se a cadência desejada é uma versão por bloco de telas ou uma versão por tela.

## Twitch presets

19. A lista virou uma rail compacta com **New preset**, busca, contagem e rolagem interna; clicar no nome do preset abre o editor. O botão **Apply** fica visível em cada linha e **Edit / Duplicate / Delete** ficam no menu **⋯** (`CardActionMenu`).
20. Excluir preset agora usa `ConfirmDialog`; a confirmação mostra o nome e devolve o foco ao gatilho ao cancelar.
21. O editor agrupa **Preset details** e **Stream settings**. Alterações não salvas mostram **Unsaved changes** e desabilitam **Apply to Twitch** até salvar, para evitar aplicar a versão antiga do preset.
22. Erros/sucesso usam o `TopCenterToast` compartilhado; a tela ganhou estados de carregamento, erro com retry, lista vazia e busca sem resultados.
23. A busca continua local por nome, título, categoria e tags. O indicador de último preset aplicado continua no backlog.

## Itens já no backlog (não bloqueiam esta versão)

- D1: erros da API continuam exibindo a mensagem crua do backend; transformar em códigos estáveis + tradução no frontend?
- D2: fallbacks antigos de nome no backend (`Painel`, `Novo painel`) continuam em português; normalizar?
- D3: testes automatizados de CRUD/modais ainda não existem; adicionar runner?
- D4: cadência de bump/release por tela ou por bloco.
- Barra de rolagem nativa ainda clara em parte do Windows/Chrome; avaliar `color-scheme: dark` no shell.
- Outros `window.confirm` e toasts legados continuam nas telas ainda não revisadas.
