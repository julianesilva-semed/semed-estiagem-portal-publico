# Prévia local do envio de fotos

Abra `abrir_previa_upload.bat` e acesse o endereço mostrado na janela. Na página, o botão **Enviar fotos** abre um formulário para escolher a escola e até 8 imagens JPG, PNG ou WebP. O recebimento funciona apenas no computador local.

Antes de enviar, as imagens selecionadas aparecem com miniaturas. O botão **Remover** em cada miniatura retira apenas aquela imagem da seleção. Se todas forem removidas, o botão de envio fica desativado.

Para cada imagem, selecione **Foto comum** ou **Panorama 360°**. O envio só fica disponível depois que todas estiverem classificadas. A escolha é registrada no campo `mediaType` da ficha JSON (`normal` ou `360`) e deve ser confirmada na revisão; selecionar “Panorama 360°” não transforma uma foto comum em panorama.

Os arquivos e fichas de recebimento são guardados em `../tmp/uploads-pendentes-portal-publico/`, fora da pasta servida pelo portal. Cada ficha JSON contém o vínculo com a escola, o nome original, as observações e a data do envio. Nada é publicado automaticamente nem adicionado ao mapa antes de revisão.

## Onde ficam as imagens

- **Enviadas nesta prévia:** `../tmp/uploads-pendentes-portal-publico/`, em pares `<id>.<extensão>` e `<id>.json`. Essa pasta fica fora do portal público e não é enviada ao GitHub.
- **Já publicadas:** as cópias web dos panoramas 360° estão em `Imagens em alta resolução/<escola>/` e são referenciadas no catálogo embutido em `index.html`. As fotos comuns das fichas estão em `portal_assets/` e são referenciadas pelo código da ficha em `portal_assets/app.js`.
- **Após revisão de novos envios:** a proposta é guardar cópias web em `portal_assets/fotos/escolas/<id-da-escola>/comuns/` ou `portal_assets/fotos/escolas/<id-da-escola>/360/`, conforme o tipo. O catálogo da escola precisará registrar tipo, título, caminho e, para pontos 360° no mapa, coordenadas conferidas. Os originais devem continuar no acervo interno da SEMED. Esse passo de aprovação e publicação ainda não está automatizado.

Depois do envio, a janela mostra uma confirmação e as miniaturas recebidas para a escola selecionada. Elas continuam visíveis ao reabrir o formulário na prévia local. Fotos sem localização verificada não criam pontos no mapa.

Na prévia local, as fotos recebidas também aparecem automaticamente na página da escola, inclusive quando ela não tem panorama publicado. O botão **Retirar da prévia** oculta a imagem da página e do formulário e elimina o arquivo local, mantendo a ficha JSON com estado `retirado` para registro. Esta retirada é uma função de teste do servidor em `127.0.0.1`; ele ainda não tem contas nem identifica o autor. Antes de disponibilizar o envio ao público, é necessário autenticar usuários e restringir a retirada aos próprios envios.

## Área administrativa local

Abra `/admin/` no mesmo endereço da prévia, ou use o link **Administração de fotos** no rodapé. Na primeira visita, escolha um login e uma senha de 4 a 8 caracteres. O servidor guarda apenas o hash da senha em `../tmp/portal-admin-auth.json`, fora da pasta pública. A sessão usa cookie restrito ao serviço local e expira após 8 horas ou ao clicar em **Sair**.

Depois de entrar, filtre os envios, confira a imagem, confirme o tipo e use **Aprovar** ou **Rejeitar**. A decisão e seu histórico ficam na ficha JSON do envio. Uma foto aprovada entra na sequência de fotos da escola nesta prévia (por exemplo, **Foto 3** após duas fotos publicadas); uma rejeitada deixa de aparecer. Uma foto aprovada sem GPS pode ser vista na página da escola, mas não cria ponto no mapa. Um panorama 360° aprovado só ganha ponto na camada **Pontos das fotos** quando latitude e longitude forem informadas. A aprovação não altera o repositório publicado no GitHub.

Ao receber uma imagem, o servidor lê as coordenadas GPS EXIF de JPG, PNG (eXIf) ou WebP (EXIF), quando presentes, e preenche a latitude e a longitude da foto na ficha de revisão. A área administrativa informa a origem do GPS e permite restaurar os valores do arquivo caso os campos sejam alterados. Envios anteriores são conferidos ao abrir a lista administrativa. O revisor pode corrigir as coordenadas antes de aprovar; o ponto usa os valores aprovados.

O formulário de envio e a lista administrativa exibem as dimensões da imagem e avisam quando um panorama tem menos de 4096 × 2048 pixels. O portal guarda os bytes recebidos sem reduzir a imagem. Na E.M. Francisco Coelho, o envio `pagina_160_MAFxoSEA7xs.jpg` tinha 2400 × 1200 pixels e era uma cópia reduzida da foto já mostrada como **Foto 2**. A **Foto 3** usa agora a versão original `dji_0118_foto_3_original.jpg` de 8192 × 4096 pixels, com GPS EXIF, incluída no catálogo estático do portal; a cópia de 2400 × 1200 ficou em `../tmp/portal-photo-backups/` para recuperação. A Foto 2 e a Foto 3 mostram a mesma cena e permanecem separadas conforme solicitado. A prévia local evita mostrar duas vezes o envio aprovado que já está no catálogo estático.

Quando o arquivo não contém GPS, a área administrativa indica **GPS ausente** e deixa os campos vazios para preenchimento manual. A posição da escola não é usada como posição da foto. O arquivo `pagina_126_MAFxogwQGAs.jpg`, já enviado para a E.M. Abílio Alencar, não contém coordenadas GPS nos metadados salvos; para criar seu ponto, envie a imagem original com GPS ou informe a localização real da foto na revisão.

Esta administração é uma prova de funcionamento restrita a `127.0.0.1`. Ela não implementa autenticação de remetentes nem restringe **Retirar da prévia** ao autor. Para colocar o fluxo na internet, será preciso hospedar o serviço com HTTPS, contas individuais, armazenamento apropriado e controle de permissões. Se esquecer a senha local, a configuração terá de ser redefinida fora do portal; os arquivos de fotos não precisam ser apagados para isso.

O GitHub Pages não recebe uploads. Para uso público, o botão precisa apontar para um serviço autenticado de recebimento, com análise de conteúdo, conferência da escola e do GPS, tratamento das panorâmicas e aprovação antes da publicação.
