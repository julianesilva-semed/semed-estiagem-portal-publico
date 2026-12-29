# Portal 360 SEMED Estiagem

Versão pública estática do mapa de 85 unidades educacionais, com 56 fotos panorâmicas em 26 unidades. As fichas da E.M. Estrela da Manhã e da E.M. Francisco Coelho incluem uma foto adicional cada. A terceira panorâmica da E.M. Francisco Coelho é a versão original em alta resolução da mesma cena da Foto 2. Outras fotos planas, vídeos, banco de dados e arquivos de edição não fazem parte deste repositório.

As panorâmicas são, em geral, cópias reduzidas para navegação na web; os originais permanecem no acervo da SEMED. A Foto 3 da E.M. Francisco Coelho usa o original de 8192 × 4096 pixels.

Para visualizar as fotos 360° no computador, dê dois cliques em `abrir_portal_360.bat`. O navegador abrirá o portal em um endereço local. Abrir `index.html` diretamente não carrega as panorâmicas. Mantenha a janela do servidor aberta durante a visita e pressione Ctrl+C para encerrá-la.

Cada escola tem um endereço próprio em `escolas/<nome-da-escola>/`. O portal atualiza o endereço ao selecionar um ponto no mapa ou uma escola na lista; links diretos abrem a mesma visita 360° (ou o aviso de acervo pendente).

A bússola e a seta do ponto da foto no mapa usam a orientação DJI registrada em `portal_assets/panorama_headings.json`. Clique na seta para mostrar o nome exato do arquivo JPG do panorama aberto; clique novamente para ocultá-lo. O arquivo de orientação reúne 55 dos 56 panoramas; a foto sem metadado de direção mostra `?` no ponto e um aviso no visualizador. `gerar_rotas_escolas.mjs` aplica esses valores ao gerar as páginas individuais.

Após alterar `index.html` ou o cadastro de escolas, execute `node gerar_rotas_escolas.mjs` para atualizar as 85 páginas e `portal_assets/escolas_rotas.js`. A publicação continua manual; este comando modifica somente os arquivos locais.
