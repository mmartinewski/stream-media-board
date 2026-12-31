# AGENTS.md

## Contexto do projeto

Stream Media Board é uma aplicação local (backend Express + SQLite, frontend React/Vite/Tailwind) para clipes, GIFs, checklists, painéis de controle, alertas e overlays de transmissão. O backend serve o build do frontend em produção.

## Diretrizes para sessões de código

- Antes de alterar UI, leia [`docs/ui-patterns.md`](docs/ui-patterns.md) e [`docs/i18n.md`](docs/i18n.md).
- Itens adiados, ideias e decisões em aberto estão em [`docs/ui-review-backlog.md`](docs/ui-review-backlog.md). Eles **não** são regras nem decisões aprovadas: confirme com o usuário antes de puxar um item do backlog.
- Perguntas acumuladas para a revisão do usuário ficam em [`docs/ui-review-questions.md`](docs/ui-review-questions.md); adicione novas dúvidas ali em vez de bloqueá-las silenciosamente.
- A revisão de UX/UI é incremental: **uma tela por vez**, com commit separado por tela ou correção. Não fazer bump de versão nem release sem aprovação explícita.
- Preserve telas ainda não revisadas. Ao alterar componente compartilhado, verifique o efeito nas demais telas.
- Antes de criar componente, procure um equivalente existente. Reutilize, promova para compartilhado ou adapte; não crie uma segunda versão do mesmo padrão.
- Textos novos de UI devem ficar em inglês e usar i18next; não adicionar strings visíveis hardcoded em telas revisadas. Datas e números usam `Intl` no idioma ativo.
- Modais, notificações, ações de cartão, CRUD e duplicação devem seguir os padrões de `docs/ui-patterns.md`. Em telas revisadas, não usar `window.confirm`, `window.alert` ou `window.prompt`.
- Não introduzir paleta, sombras ou componente paralelo (outro toast, outro modal, outro botão primário) por tela; reuse ou estenda o que existe em `components/ui/`.
- Toda tela que carrega dados deve tratar carregando, vazio, sem resultados e erro. Não fazer atualização otimista; estado local só muda com a resposta do servidor. Mantenha modais abertos em caso de erro.
- Acessibilidade é requisito: ações só com ícone precisam de nome acessível, menus/modais seguem as regras de foco e teclado de `docs/ui-patterns.md`, e campos de formulário têm label/aria-label.
- Seletores que adicionam itens já existentes em uma tela de consulta (clipes, GIFs etc.) devem reutilizar a mesma consulta do servidor/helper dessa tela; não filtrar localmente apenas por título.
- Duplicação de entidades com filhos deve ser feita no backend em transação; não recriar os filhos no cliente.
- Ao introduzir um padrão reutilizável novo, atualize `docs/ui-patterns.md` no mesmo commit.
- Em testes que alterem dados locais, use registros temporários e remova-os ao final. Nunca trate dados de produção do usuário como descartáveis.
- Segurança local/LAN (bind loopback, proxy HTTPS, auth/sessão, CSRF, Host/Origin, segredos cifrados): consulte [`docs/security.md`](docs/security.md).

## Comandos úteis

- Typecheck frontend: `npm --workspace frontend run typecheck`
- Build frontend: `npm run build:frontend`
- Typecheck backend: `npm --workspace backend run typecheck`
- Build backend: `npm run build:backend`
- Dev (backend + frontend): `npm run dev`
