## Stream Media Board v0.42.0

### Destaques

- **Categorias de palco para Chroma Key:** crie palcos independentes em **Settings → Layout areas**, cada um com URL própria do OBS (`?mode=stage&category=...`), áreas de layout, margens, mapeamentos landscape/portrait e identidade visual próprios. Um palco green screen pode ter Chroma Key aplicado no OBS sem afetar os clipes do palco padrão.
- **Roteamento exclusivo por categoria:** clipes de vídeo pertencem a uma categoria de palco e tocam somente nas fontes daquela categoria. Categorias são independentes: iniciar ou parar um clipe em uma não interrompe as outras. Se não houver fonte conectada, o app avisa e nunca faz fallback para o palco padrão.
- **Categoria no cadastro e edição do clipe:** o campo **Stage category** está disponível no editor completo e no modal de metadata. O **Play in…** lista somente as áreas da categoria do clipe.
- **Fade configurável por categoria:** fade in e fade out em milissegundos, com opção **No fade (Chroma Key)**. Em `0 ms` o clipe entra e sai por corte real, sem antecipar o final nem aplicar opacidade parcial que prejudique o keying. A URL aceita override opcional com `fade_in_ms` e `fade_out_ms`.
- **Mirror horizontal no playback:** cada clipe de vídeo pode ser espelhado horizontalmente durante a reprodução e na prévia do editor, sem alterar o arquivo MP4. A captura **Use current video frame** gera a thumbnail já espelhada quando a opção está ativa.
- **Thumbnails sempre atualizadas:** as URLs de thumbnail agora carregam uma versão baseada no arquivo, e as respostas de API não são mais cacheadas pelo navegador. Alterações de imagem, crop e frame capturado aparecem na listagem e na edição sem precisar limpar cache.

### Correções

- **Play in… na listagem por categoria:** a rota `/api/categories/:id/clips` agora inclui a categoria de palco, o mirror e o crop do clipe, evitando que o menu use áreas do palco padrão.
- **Play principal com dados atuais:** o play automático deixou de enviar uma área fixa da dashboard; o backend resolve a categoria e a área com os dados atuais do clipe, evitando rejeições após mudanças de categoria ou layout.
- **Miniaturas em cache:** corrigido o cache duplo (imagem e JSON da listagem) que mantinha thumbnails antigas após salvar um clipe.

### Upgrade from v0.41.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). A migração é automática: áreas, mapeamentos e clipes existentes são vinculados à categoria **Default**, e a URL atual `?mode=stage` continua funcionando sem alterações no OBS.
