## Stream Media Board v0.37.1

### Correções

- **Thumbnails de macros:** ao alterar o enquadramento de uma macro já cadastrada, o thumbnail agora é atualizado imediatamente, sem ficar preso à imagem anterior em cache.
- **Cards do painel de controle:** macros, clipes e GIFs passam a exibir a imagem inteira, sem cortes adicionais nem distorção, respeitando o enquadramento configurado.

### Melhorias

- **Layout adaptativo dos widgets:** cards largos e baixos usam layout horizontal (miniatura à esquerda e texto à direita); cards quadrados ou verticais mantêm imagem em cima e rodapé embaixo.
- **Fundo desfocado:** as áreas livres ao redor da imagem são preenchidas com uma versão desfocada do próprio thumbnail, mantendo o contraste do texto e do ícone de play.
- **Estabilidade:** ajustes de tipagem das rotas do painel de controle e de compatibilidade do build do frontend.

### Upgrade from v0.37.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). Não há migração de banco de dados. Se um painel de controle já estiver aberto, atualize a página para carregar o novo layout dos cards.
