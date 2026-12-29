(() => {
  'use strict';
  const setupPanel = document.getElementById('setup-panel');
  const loginPanel = document.getElementById('login-panel');
  const dashboard = document.getElementById('dashboard');
  const message = document.getElementById('message');
  const uploadsElement = document.getElementById('uploads');
  const filterElement = document.getElementById('status-filter');
  const countElement = document.getElementById('upload-count');
  let uploads = [];

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  async function api(path, options = {}) {
    const response = await fetch('../api/admin/' + path, { cache: 'no-store', ...options });
    const result = await response.json().catch(() => null);
    if (!result) throw new Error('Esta aba não está conectada ao servidor de envio. Abra a prévia pelo arquivo abrir_previa_upload.bat.');
    if (!response.ok) {
      const error = new Error(result.error || 'Falha na comunicação com o servidor.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function expiredSession(error) {
    if (error.status !== 401 || dashboard.hidden) return false;
    uploads = [];
    show('login');
    message.textContent = 'Sua sessão administrativa terminou. Entre novamente para aprovar ou rejeitar fotos.';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  }

  function show(mode, username = '') {
    setupPanel.hidden = mode !== 'setup';
    loginPanel.hidden = mode !== 'login';
    dashboard.hidden = mode !== 'dashboard';
    if (mode === 'dashboard') document.getElementById('session-label').textContent = 'Conectada como ' + username + ' · sessão local';
  }

  function render() {
    uploadsElement.replaceChildren();
    const selected = filterElement.value === 'all' ? uploads : uploads.filter(item => item.status === filterElement.value);
    countElement.textContent = selected.length + (selected.length === 1 ? ' foto' : ' fotos') + ' nesta lista.';
    if (!selected.length) { uploadsElement.append(make('p', '', 'Não há fotos neste estado.')); return; }
    for (const upload of selected) {
      const card = make('article', 'upload-card');
      const link = make('a');
      link.href = '../' + upload.previewUrl.replace(/^\//, '');
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', 'Abrir ' + upload.originalName);
      const image = make('img');
      image.src = link.href;
      image.alt = upload.originalName;
      image.loading = 'lazy';
      link.append(image);
      const info = make('div');
      info.append(make('h3', '', upload.originalName));
      info.append(make('p', '', upload.schoolName));
      const badge = make('span', 'badge ' + upload.status, upload.status === 'pendente' ? 'Pendente' : upload.status === 'aprovado' ? 'Aprovada nesta prévia' : 'Rejeitada');
      info.append(badge);
      info.append(make('p', '', 'Recebida em ' + new Date(upload.receivedAt).toLocaleString('pt-BR')));
      const resolution = make('p', 'card-note');
      const updateResolution = () => {
        if (!image.naturalWidth) return;
        const lowResolution = type.value === '360' && (image.naturalWidth < 4096 || image.naturalHeight < 2048);
        resolution.textContent = 'Arquivo recebido: ' + image.naturalWidth + ' × ' + image.naturalHeight + ' pixels.' +
          (lowResolution ? ' Este panorama tem menos resolução que as fotos 360° do acervo; confira se há um original maior.' : '');
        resolution.classList.toggle('low-resolution', lowResolution);
      };
      image.addEventListener('load', updateResolution);
      info.append(resolution);
      if (upload.notes) info.append(make('p', '', 'Observações do envio: ' + upload.notes));
      if (upload.reviewedAt) info.append(make('p', 'card-note', 'Última decisão: ' + new Date(upload.reviewedAt).toLocaleString('pt-BR') + ' por ' + upload.reviewedBy));

      const fields = make('div', 'review-fields');
      const typeLabel = make('label', '', 'Tipo confirmado');
      const type = make('select');
      for (const [value, label] of [['', 'Selecione o tipo'], ['normal', 'Foto comum'], ['360', 'Panorama 360°']]) {
        const option = make('option', '', label);
        option.value = value;
        type.append(option);
      }
      type.value = upload.mediaType || '';
      type.addEventListener('change', updateResolution);
      typeLabel.append(type);
      fields.append(typeLabel);
      const latLabel = make('label', '', 'Latitude da foto');
      const lat = make('input');
      lat.type = 'number'; lat.step = 'any'; lat.min = '-90'; lat.max = '90'; lat.placeholder = 'Ex.: -3.000000';
      lat.value = upload.latitude ?? '';
      latLabel.append(lat);
      const lonLabel = make('label', '', 'Longitude da foto');
      const lon = make('input');
      lon.type = 'number'; lon.step = 'any'; lon.min = '-180'; lon.max = '180'; lon.placeholder = 'Ex.: -60.000000';
      lon.value = upload.longitude ?? '';
      lonLabel.append(lon);
      fields.append(latLabel, lonLabel);
      info.append(fields);
      if (upload.gpsStatus === 'encontrado') {
        const gpsInfo = make('p', 'card-note', 'GPS encontrado no arquivo: ' +
          upload.gpsLatitude.toFixed(6) + ', ' + upload.gpsLongitude.toFixed(6) + '. Os campos foram preenchidos automaticamente.');
        info.append(gpsInfo);
        const useGps = make('button', 'secondary', 'Usar GPS da foto');
        useGps.type = 'button';
        useGps.addEventListener('click', () => { lat.value = String(upload.gpsLatitude); lon.value = String(upload.gpsLongitude); });
        info.append(useGps);
      } else {
        info.append(make('p', 'card-note', 'GPS ausente neste arquivo. Envie o original com metadados ou informe as coordenadas manualmente. Não use a posição da escola como se fosse a da foto.'));
      }
      info.append(make('p', 'card-note', 'Panoramas sem coordenadas podem ser aceitos na ficha, mas não criam ponto no mapa.'));

      const actions = make('div', 'card-actions');
      const approve = make('button', '', 'Aprovar');
      const reject = make('button', 'reject', 'Rejeitar');
      actions.append(approve, reject);
      const cardMessage = make('p', 'card-feedback');
      cardMessage.setAttribute('role', 'status');
      cardMessage.setAttribute('aria-live', 'polite');
      for (const [button, decision] of [[approve, 'aprovar'], [reject, 'rejeitar']]) {
        button.type = 'button';
        button.addEventListener('click', async () => {
          if (!type.value) { cardMessage.textContent = 'Confirme o tipo da foto antes da decisão.'; type.focus(); return; }
          if ((lat.value === '') !== (lon.value === '')) { cardMessage.textContent = 'Informe as duas coordenadas ou deixe ambas vazias.'; return; }
          approve.disabled = reject.disabled = true;
          cardMessage.textContent = 'Registrando decisão…';
          try {
            const result = await api('uploads/' + upload.id + '/decision', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ decision, mediaType: type.value, latitude: lat.value, longitude: lon.value })
            });
            message.textContent = result.status === 'aprovado'
              ? 'Foto aprovada nesta prévia local. A ficha da escola mostrará o novo estado ao atualizar.'
              : 'Foto rejeitada nesta prévia local. Ela deixou de aparecer na ficha da escola.';
            filterElement.value = 'all';
            await loadUploads();
            const updated = uploadsElement.querySelector(`[data-upload-id="${upload.id}"] .card-feedback`);
            if (updated) updated.textContent = result.status === 'aprovado' ? 'Foto aprovada.' : 'Foto rejeitada.';
          } catch (error) {
            if (expiredSession(error)) return;
            cardMessage.textContent = error.message;
            approve.disabled = reject.disabled = false;
          }
        });
      }
      info.append(actions, cardMessage);
      card.append(link, info);
      card.dataset.uploadId = upload.id;
      uploadsElement.append(card);
    }
  }

  async function loadUploads() {
    const result = await api('uploads');
    uploads = result.uploads;
    render();
  }

  document.getElementById('setup-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get('password') !== data.get('confirm')) { message.textContent = 'As senhas não coincidem.'; return; }
    try {
      const result = await api('setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: data.get('username'), password: data.get('password') }) });
      form.reset();
      message.textContent = 'Acesso criado. Você já está conectada nesta prévia local.';
      show('dashboard', result.username);
      await loadUploads();
    } catch (error) { message.textContent = error.message; }
  });

  document.getElementById('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const result = await api('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: data.get('username'), password: data.get('password') }) });
      form.reset();
      message.textContent = '';
      show('dashboard', result.username);
      await loadUploads();
    } catch (error) { message.textContent = error.message; }
  });

  document.getElementById('logout').addEventListener('click', async () => {
    await api('logout', { method: 'POST' });
    uploads = [];
    message.textContent = 'Sessão encerrada.';
    show('login');
  });
  document.getElementById('refresh').addEventListener('click', () => loadUploads().catch(error => { if (!expiredSession(error)) message.textContent = error.message; }));
  filterElement.addEventListener('change', render);

  api('session').then(async result => {
    if (result.setupRequired) show('setup');
    else if (result.authenticated) { show('dashboard', result.username); await loadUploads(); }
    else show('login');
  }).catch(error => {
    document.getElementById('setup-panel').hidden = true;
    document.getElementById('login-panel').hidden = true;
    document.getElementById('dashboard').hidden = true;
    message.textContent = error.message + ' O recebimento e a administração dependem de um servidor conectado ao portal.';
  });
})();
