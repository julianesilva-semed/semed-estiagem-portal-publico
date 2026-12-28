(() => {
  'use strict';

  const dataElement = document.getElementById('map-data');
  const mapElement = document.getElementById('schools-map');
  const listElement = document.getElementById('map-school-list');
  const detailElement = document.getElementById('school-detail');
  const layoutElement = document.getElementById('map-layout');
  const photoPane = document.getElementById('photo-pane');
  const mapBack = document.getElementById('map-back');
  const layerToggle = document.getElementById('map-layer-toggle');
  const countElement = document.getElementById('map-result-count');
  const searchElement = document.getElementById('map-search');
  const filterElement = document.getElementById('map-filter');
  const baseElement = document.getElementById('map-base');
  const allElement = document.getElementById('map-all');
  const fallbackElement = document.getElementById('map-fallback');
  const folderLink = document.getElementById('folder-link');
  const mapView = document.getElementById('mapa');
  const reportViews = [...document.querySelectorAll('.env-report')];
  const mapNav = document.getElementById('nav-map');
  const reportsNav = document.getElementById('nav-reports');
  const schools = JSON.parse(dataElement.textContent);
  const byId = new Map(schools.map(school => [school.id, school]));
  const fotosSobreira = byId.get('escola_rural_36')?.photos;
  if (fotosSobreira?.[2]?.href.endsWith('em_jose_sobreira_DJI_0921.JPG')) {
    [fotosSobreira[0], fotosSobreira[2]] = [fotosSobreira[2], fotosSobreira[0]];
  }
  const fotosSalvador = byId.get('escola_rural_44')?.photos;
  if (fotosSalvador?.[1]?.href.endsWith('em_sao_salvador_DJI_0991.JPG')) {
    [fotosSalvador[0], fotosSalvador[1]] = [fotosSalvador[1], fotosSalvador[0]];
  }
  const fotosCastelo = byId.get('escola_rural_48')?.photos;
  if (fotosCastelo?.[1]?.href.endsWith('em_luis_alberto_castelo_DJI_0978.JPG')) {
    [fotosCastelo[0], fotosCastelo[1]] = [fotosCastelo[1], fotosCastelo[0]];
  }
  const elizabeth = byId.get('escola_rural_11');
  if (elizabeth) {
    elizabeth.photos = elizabeth.photos.filter(photo => !/DJI_04(27|29)\.JPG$/i.test(photo.href));
  }
  const total = schools.reduce((sum, school) => sum + school.photos.length, 0);
  const resumo = document.querySelector('#resumo p');
  if (resumo) resumo.textContent = resumo.textContent.replace(/\d+ fotos 360°/, total + ' fotos 360°');
  const schoolRoutes = window.schoolRoutes || {};
  const routeIds = new Map(Object.entries(schoolRoutes).map(([id, slug]) => [slug, id]));
  const portalUrl = new URL('./', document.baseURI);
  const schoolsPath = new URL('escolas/', portalUrl).pathname;

  function schoolIdFromUrl() {
    const path = location.pathname;
    if (path.startsWith(schoolsPath)) {
      const slug = path.slice(schoolsPath.length).replace(/\/?(?:index\.html)?$/, '');
      return routeIds.get(slug) || null;
    }
    const legacyId = new URLSearchParams(location.search).get('school');
    return byId.has(legacyId) ? legacyId : null;
  }

  function setSchoolUrl(id) {
    const url = id ? new URL('escolas/' + schoolRoutes[id] + '/', portalUrl) : new URL(portalUrl);
    if (!id) url.hash = location.hash;
    if (url.href !== location.href) history.pushState({ school: id }, '', url);
  }
  // Abrir a Francisco Coelho no panorama com o marcador da escola.
  const fotosCoelho = byId.get('escola_rural_3')?.photos || [];
  const primeira = fotosCoelho.findIndex(foto => /\/dji_0118\.jpg$/i.test(foto.href));
  const segunda = fotosCoelho.findIndex(foto => /\/dji_0123\.jpg$/i.test(foto.href));
  if (primeira >= 0 && segunda > primeira) {
    [fotosCoelho[primeira], fotosCoelho[segunda]] = [fotosCoelho[segunda], fotosCoelho[primeira]];
  }
  // A DJI_0935 mostra a comunidade Ebenezer mais perto do ponto cadastral.
  const fotosEbenezer = byId.get('escola_rural_1')?.photos || [];
  const indiceEbenezer = fotosEbenezer.findIndex(photo => /\/em_ebenezer_DJI_0935\.JPG$/i.test(photo.href));
  if (indiceEbenezer > 0) {
    [fotosEbenezer[0], fotosEbenezer[indiceEbenezer]] = [fotosEbenezer[indiceEbenezer], fotosEbenezer[0]];
  }
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  let selected = null;
  let viewer = null;
  let activeMedia = 0;
  let map = null;
  let markers = new Map();
  let satellite = null;
  let streets = null;
  let mapInsetOpen = false;
  let directionMarker = null;
  let directionLabel = null;
  let directionFrame = 0;

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function filteredSchools() {
    const query = normalize(searchElement.value.trim());
    const filter = filterElement.value;
    return schools.filter(school =>
      (!query || normalize(school.name).includes(query)) &&
      (filter === 'all' || (filter === 'photos' ? school.photos.length > 0 : filter === 'videos' ? school.videos.length > 0 : school.photos.length === 0))
    );
  }

  function updateMarkers(visible) {
    if (!map) return;
    const visibleIds = new Set(visible.map(school => school.id));
    for (const school of schools) {
      const marker = markers.get(school.id);
      if (visibleIds.has(school.id)) {
        if (!map.hasLayer(marker)) marker.addTo(map);
      } else if (map.hasLayer(marker)) {
        map.removeLayer(marker);
      }
      marker.setStyle({
        radius: selected === school.id ? 11 : 7,
        weight: selected === school.id ? 3 : 2,
        fillOpacity: .9
      });
    }
  }

  function renderList() {
    const visible = filteredSchools();
    countElement.textContent = visible.length + ' de ' + schools.length + ' unidades';
    listElement.replaceChildren();
    for (const school of visible) {
      const button = make('button', 'map-school-item');
      button.type = 'button';
      button.setAttribute('aria-pressed', selected === school.id ? 'true' : 'false');
      const title = make('span', 'map-school-name', school.name);
      const counts = [];
      if (school.photos.length) counts.push(school.photos.length + (school.photos.length === 1 ? ' foto' : ' fotos'));
      if (school.videos.length) counts.push(school.videos.length + (school.videos.length === 1 ? ' vídeo' : ' vídeos'));
      const meta = make('span', 'map-school-status', counts.join(' · ') || 'Sem fotos 360°');
      meta.classList.add(counts.length ? 'has' : 'missing');
      button.append(title, meta);
      button.addEventListener('click', () => selectSchool(school.id, true));
      listElement.append(button);
    }
    if (!visible.length) listElement.append(make('p', 'map-empty', 'Nenhuma unidade corresponde à busca.'));
    updateMarkers(visible);
  }

  let cameraHeading;
  function clearViewer() {
    cameraHeading = undefined;
    if (directionFrame) cancelAnimationFrame(directionFrame);
    directionFrame = 0;
    if (directionLabel && map) map.removeLayer(directionLabel);
    directionLabel = null;
    if (directionMarker && map) map.removeLayer(directionMarker);
    directionMarker = null;
    if (viewer) {
      try { viewer.destroy(); } catch (_) {}
      viewer = null;
    }
  }

  function focusInsetMap() {
    if (!map) return;
    const school = byId.get(selected);
    if (!school) return;
    if (directionMarker) {
      map.fitBounds(L.latLngBounds([directionMarker.getLatLng(), [school.lat, school.lon]]), {
        padding: [44, 44], maxZoom: 15
      });
    } else {
      map.setView([school.lat, school.lon], Math.max(map.getZoom(), 13));
    }
  }

  function followPanoramaDirection(photo) {
    if (!map || !Number.isFinite(photo.lat) || !Number.isFinite(photo.lon)) return;
    cameraHeading = photo.heading;
    const hasHeading = Number.isFinite(photo.heading);
    const fileName = decodeURIComponent(new URL(photo.href, portalUrl).pathname.split('/').pop());
    const icon = L.divIcon({
      className: 'photo-direction-icon' + (hasHeading ? '' : ' photo-direction-unknown'),
      iconSize: [48, 48],
      iconAnchor: [24, 24],
      html: hasHeading
        ? `<span class="photo-direction-disc"><svg class="photo-direction-arrow" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M14 9 39 21q3 2 0 5L14 39q-3 1-2-3l8-11q1-1 0-2l-8-11q-1-4 2-3Z"/></svg></span>`
        : '<span class="photo-direction-disc" aria-label="Orientação indisponível">?</span>'
    });
    directionMarker = L.marker([photo.lat, photo.lon], {
      icon, title: 'Mostrar nome da foto', keyboard: true, zIndexOffset: 1000
    }).addTo(map);
    directionLabel = L.tooltip({
      direction: 'auto',
      offset: [24, 0],
      className: 'photo-filename-tooltip'
    }).setLatLng([photo.lat, photo.lon]).setContent(make('span', 'photo-file-name', fileName));
    const markerElement = directionMarker.getElement();
    markerElement.setAttribute('role', 'button');
    markerElement.setAttribute('aria-label', 'Mostrar nome da foto');
    markerElement.setAttribute('aria-expanded', 'false');
    let labelVisible = false;
    directionMarker.on('click', () => {
      labelVisible = !labelVisible;
      if (!labelVisible) map.removeLayer(directionLabel);
      else directionLabel.addTo(map);
      const action = labelVisible ? 'Ocultar' : 'Mostrar';
      markerElement.setAttribute('aria-expanded', String(labelVisible));
      markerElement.setAttribute('aria-label', action + ' nome da foto');
      markerElement.setAttribute('title', action + ' nome da foto');
    });
    if (selected) requestAnimationFrame(() => {
      map.invalidateSize();
      focusInsetMap();
    });
    if (!hasHeading) return;
    const arrow = directionMarker.getElement().querySelector('.photo-direction-arrow');
    let lastYaw = NaN;
    const update = () => {
      if (!viewer || !directionMarker) return;
      const yaw = viewer.getYaw();
      if (yaw !== lastYaw) {
        arrow.style.transform = `rotate(${photo.heading + yaw - 90}deg)`;
        lastYaw = yaw;
      }
      directionFrame = requestAnimationFrame(update);
    };
    update();
  }

  function mediaFor(school) {
    return [...school.photos.map(photo => ({ kind: 'photo', data: photo })),
      ...school.videos.map(video => ({ kind: 'video', data: video }))];
  }

  function locationCard(school) {
    const info = window.schoolMetadata2022?.[school.id];
    const lat = info?.lat ?? school.lat;
    const lon = info?.lon ?? school.lon;
    const card = make('div', 'location-card');
    card.id = 'location-card';
    card.hidden = true;
    card.append(make('strong', '', info?.name || school.name));
    card.append(make('p', 'location-source', school.id === 'escola_rural_35' ? '24/07/2025' : info ? 'Cadastro municipal · base de 2022' : 'Cadastro do portal'));
    const fotoFicha = {
      escola_rural_35: { arquivo: 'perspectiva-13031392.jpg', alt: 'Vista aérea da E.M. São José do Tarumã na comunidade Nossa Senhora do Livramento' },
      escola_rural_11: { arquivo: 'perspectiva-13028910.jpg', alt: 'Vista aérea da escola E.M. Professora Elizabeth Siqueíra Ferreira em 2025' },
      escola_rural_15: { arquivo: 'perspectiva-13029592.jpg', alt: 'Vista aérea da escola E.M. Santa Luzia em 2025' },
      escola_rural_20: { arquivo: 'perspectiva-13029380.jpg', alt: 'Vista aérea da escola E.M. São Jorge em 2025' },
      escola_rural_22: { arquivo: 'perspectiva-13029436.jpg', alt: 'Vista aérea da escola E.M. São Luís de Gonzaga em 2025' },
      escola_rural_23: { arquivo: 'perspectiva-13029533.jpg', alt: 'Vista aérea da escola E.M. São Sebastião II em 2025' },
      escola_rural_28: { arquivo: 'perspectiva-13028391.jpg', alt: 'Vista aérea da escola E.M. Manoel Chagas em 2025' },
      escola_rural_29: { arquivo: 'perspectiva-13029398.jpg', alt: 'Vista aérea da escola E.M. São José II em 2025' },
      escola_rural_30: { arquivo: 'perspectiva-13031406.jpg', alt: 'Vista aérea da escola E.M. São Lázaro em 2025' },
      escola_rural_31: { arquivo: 'perspectiva-13029495.jpg', alt: 'Vista aérea da escola E.M. São Pedro em 2025' },
      escola_rural_32: { arquivo: 'perspectiva-13028413.jpg', alt: 'Vista aérea da escola E.M. Canaã II em 2025' },
      escola_rural_36: { arquivo: 'perspectiva-13029657.jpg', alt: 'Vista aérea da escola E.M. José Sobreira do Nascimento em 2025' },
      escola_rural_38: { arquivo: 'perspectiva-13029886.jpg', alt: 'Vista aérea da escola E.M. São Sebastião I em 2023' },
      escola_rural_44: { arquivo: 'perspectiva-13076949.jpg', alt: 'Vista aérea da escola E.M. São Salvador em 2025' },
      escola_rural_46: { arquivo: 'perspectiva-13089307.jpg', alt: 'Vista aérea da escola E.M. Nossa Sra. de Nazaré em 2025' },
      escola_rural_48: { arquivo: 'perspectiva-13093606.jpg', alt: 'Vista aérea da escola E.M. Luís Alberto Castelo em 2025' },
      escola_rural_49: { arquivo: 'perspectiva-13093657.jpg', alt: 'Vista aérea da escola E.Indígena M. Kanata T-Ykua em 2025' },
      escola_rural_50: { arquivo: 'perspectiva-13093673.jpg', alt: 'Vista aérea da escola E.Indígena M. Puranga Pisasú em 2025' },
      escola_rural_54: { arquivo: 'perspectiva-13093622.jpg', alt: 'Vista aérea da escola E.M. Figueiredo Pimentel em 2025' },
      escola_rural_56: { arquivo: 'perspectiva-13160206.jpg', alt: 'Vista aérea da escola E.M. Raimunda Brasil em 2025' },
      escola_rural_59: { arquivo: 'perspectiva-13098560.jpg', alt: 'Vista aérea da escola E.M. Profª Dian Kelly do Nascimento Mota em 2025' },
      escola_rural_62: { arquivo: 'perspectiva-13071637.jpg', alt: 'Vista aérea da escola E.M. Rui Barbosa em 2025' },
      escola_rural_66: { arquivo: 'perspectiva-13028383.jpg', alt: 'Vista aérea da escola E.M. Bom Jesus em 2025' },
      escola_rural_81: { arquivo: 'perspectiva-13067214.jpg', alt: 'Vista aérea da escola E.M. Paulo Freire em 2025' },
      escola_rural_1: { arquivo: 'ebenezer-DJI_0475.jpg', alt: 'Vista aérea da fachada da E.M. Ebenézer em 2025' },
      escola_rural_2: { arquivo: 'estrela-da-manha.jpg', alt: 'Vista aérea da E.M. Estrela da Manhã e do acesso pelo rio' },
      escola_rural_3: { arquivo: 'francisco-coelho.jpg', alt: 'Fachada da E.M. Francisco Coelho' }
    }[school.id];
    if (fotoFicha) {
      const link = make('a', 'school-photo');
      link.href = new URL('./portal_assets/' + fotoFicha.arquivo, portalUrl).href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = 'Abrir foto em tamanho original';
      const image = make('img', '');
      image.alt = fotoFicha.alt;
      image.loading = 'lazy';
      image.src = link.href;
      image.style.cssText = 'display:block;width:100%;height:auto;border-radius:9px;margin:12px 0';
      link.append(image);
      card.append(link);
      card.style.overflowY = 'auto';
    }
    const details = make('dl', 'location-details');
    const field = (label, value) => {
      if (!value) return;
      details.append(make('dt', '', label), make('dd', '', value));
    };
    field('Endereço', info?.address || school.address || 'Não informado');
    if (info) {
      field('Bairro / região', [info.neighborhood, info.region].filter(Boolean).join(' · '));
      field('Distrito', info.district);
      field('Modalidade', info.modality);
      field('Situação em 2022', info.status);
      field('SIGEAM / INEP', [info.sigeam, info.inep].filter(Boolean).join(' / '));
    }
    field('Coordenadas', lat.toFixed(6) + ', ' + lon.toFixed(6));
    card.append(details);
    const relative = make('p', 'location-relative');
    relative.id = 'location-relative';
    card.append(relative);
    if (info) card.append(make('p', 'location-caveat', 'O prédio não foi identificado visualmente nesta imagem. A direção usa o ponto cadastral e o GPS da foto.'));
    const mapsLink = make('a', '', 'Ver ponto cadastral no mapa ↗');
    mapsLink.href = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(lat + ',' + lon);
    mapsLink.target = '_blank';
    mapsLink.rel = 'noopener';
    card.append(mapsLink);
    return card;
  }

  function photoRelation(school, photo) {
    const info = window.schoolMetadata2022?.[school.id];
    if (!info || !Number.isFinite(photo.lat) || !Number.isFinite(photo.lon)) return '';
    const radians = Math.PI / 180;
    const north = (info.lat - photo.lat) * radians * 6371000;
    const east = (info.lon - photo.lon) * radians * 6371000 *
      Math.cos((info.lat + photo.lat) * radians / 2);
    const meters = Math.round(Math.hypot(north, east));
    if (meters < 30) return 'Ponto cadastral a menos de 30 m do GPS da foto.';
    const bearing = (Math.atan2(east, north) / radians + 360) % 360;
    const directions = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    const direction = directions[Math.round(bearing / 45) % 8];
    return 'Do GPS da foto ao ponto cadastral: cerca de ' + meters.toLocaleString('pt-BR') +
      ' m, direção ' + direction + ' (' + Math.round(bearing) + '°).';
  }

  function showMedia(school, index) {
    const media = mediaFor(school);
    activeMedia = index;
    clearViewer();
    const { kind, data } = media[index];
    const mediaUrl = new URL(data.href, portalUrl).href;
    const holder = document.getElementById('photo-viewer');
    const caption = document.getElementById('photo-caption');
    const detailTitle = document.getElementById('detail-title');
    const original = document.getElementById('photo-original');
    const photoButtons = document.querySelectorAll('.photo-choice');
    holder.replaceChildren();
    const locationButton = document.getElementById('location-button');
    const card = document.getElementById('location-card');
    // Posição dos marcadores nos panoramas, em graus.
    const pontos = {
      // Sem confirmação visual, usamos rumo e altitude do voo em relação ao cadastro.
      escola_rural_15: { arquivo: 'e_m_santa_luzia_dji_0107.jpg', yaw: 36.59, pitch: -13.17, aproximado: true },
      escola_rural_20: { arquivo: 'em_sao_jorge_dji_0997.jpg', yaw: 16.99, pitch: -7.35, aproximado: true },
      escola_rural_28: { arquivo: 'em_manoel_chagas_dji_0965.jpg', yaw: 0.53, pitch: -24.61 },
      escola_rural_29: { arquivo: 'em_sao_jose_dji_0023.jpg', yaw: -5.36, pitch: -24.96 },
      escola_rural_30: { arquivo: 'em_sao_lazaro_dji_0425.jpg', yaw: -11.02, pitch: -12.90, aproximado: true },
      escola_rural_31: { arquivo: 'em_sao_pedro_dji_0029.jpg', yaw: 1.49, pitch: -27.25 },
      escola_rural_35: { arquivo: 'em_sao_jose_do_taruma_dji_0040.jpg', yaw: 28.97, pitch: -19.49, aproximado: true },
      escola_rural_36: { arquivo: 'em_jose_sobreira_dji_0921.jpg', yaw: -4.05, pitch: -16.5 },
      escola_rural_38: { arquivo: 'e_m_sao_sebastiao_i_dji_0181.jpg', yaw: -2.99, pitch: -22.06 },
      escola_rural_44: { arquivo: 'em_sao_salvador_dji_0991.jpg', yaw: 0.27, pitch: -18.45 },
      escola_rural_46: { arquivo: 'em_nossa_senhora_de_nazare_dji_0448.jpg', yaw: 0.26, pitch: -47.11 },
      escola_rural_48: { arquivo: 'em_luis_alberto_castelo_dji_0978.jpg', yaw: 1.8, pitch: -18.7 },
      escola_rural_49: { arquivo: 'e_m_indigena_kanata_t-yuna_dji_0192.jpg', yaw: 5.01, pitch: -13.01 },
      escola_rural_50: { arquivo: 'e_m_indigena_puranga_pisasu_dji_0168.jpg', yaw: -2.64, pitch: -24.79 },
      escola_rural_54: { arquivo: 'em_figueiredo_pimentel_dji_0909.jpg', yaw: -11.24, pitch: -9.74, aproximado: true },
      escola_rural_56: { arquivo: 'em_raimunda_brasil_dji_0891.jpg', yaw: 0.83, pitch: -47.11, aproximado: true },
      escola_rural_59: { arquivo: 'em_profª_dian_kelly_do_nascimento_mota_dji_0050.jpg', yaw: -1.14, pitch: -23.12 },
      escola_rural_62: { arquivo: 'e_m_rui_barbosa_dji_0151.jpg', yaw: -11.07, pitch: -16.44 },
      escola_rural_66: { arquivo: 'em_bom_jesus_dji_0909.jpg', yaw: 48.34, pitch: -8.69, aproximado: true },
      escola_rural_81: { arquivo: 'em_paulo_freire_dji_0953.jpg', yaw: -23.44, pitch: -18.10, aproximado: true },
      // Projeção aproximada do cadastro sobre a margem do igarapé.
      escola_rural_22: {
        arquivo: 'e_m_sao_luiz_gonzaga_dji_0134.jpg',
        yaw: -7.65, pitch: -11.3, aproximado: true,
        vistaInicial: { hfov: 90, yaw: -8, pitch: -9 }
      },
      escola_rural_23: {
        arquivo: 'em_sao_sebastiao_ii_dji_0947.jpg',
        yaw: 8.35, pitch: -41.22,
        vistaInicial: { hfov: 90, yaw: 8, pitch: -32 }
      },
      escola_rural_11: {
        arquivo: 'em_profª_elizabeth_siqueira_ferreira_dji_0413.jpg',
        yaw: -23.12, pitch: -11.43,
        vistaInicial: { hfov: 90, yaw: -23, pitch: -6 }
      },
      escola_rural_1: {
        arquivo: 'em_ebenezer_dji_0935.jpg', yaw: -77.96, pitch: -31.64,
        vistaInicial: { hfov: 90, yaw: -84, pitch: -13 }, aproximado: true
      },
      escola_rural_2: {
        arquivo: 'em_estrela_da_manha_dji_0900.jpg', yaw: -134.65, pitch: -31.82,
        vistaInicial: { hfov: 105, yaw: -112, pitch: -16 }
      },
      escola_rural_3: {
        arquivo: 'dji_0123.jpg', yaw: -12.13, pitch: -21.0,
        vistaInicial: { hfov: 105, yaw: 10, pitch: -12 }
      }
    };
    const ponto = kind === 'photo' && data.type === '360' && pontos[school.id];
    const marcado = ponto && decodeURI(data.href).toLowerCase().endsWith('/' + ponto.arquivo);
    if (locationButton) locationButton.style.display = ponto && !marcado ? 'none' : '';
    const caveat = card?.querySelector('.location-caveat');
    if (caveat) caveat.textContent = marcado
      ? (ponto.aproximado
        ? 'O marcador indica a posição aproximada do ponto cadastral na foto; o prédio da escola não foi confirmado visualmente.'
        : 'O marcador indica o prédio na foto. As coordenadas são do cadastro municipal.')
      : 'O prédio não foi identificado visualmente nesta imagem. A direção usa o ponto cadastral e o GPS da foto.';
    const relative = document.getElementById('location-relative');
    if (card) card.hidden = true;
    if (locationButton) locationButton.setAttribute('aria-expanded', 'false');
    if (relative) relative.textContent = kind === 'photo' ? photoRelation(school, data) : '';
    detailElement.classList.toggle('is-video', kind === 'video');
    detailTitle.textContent = school.name;
    original.href = mediaUrl;
    original.textContent = kind === 'video' ? 'Abrir vídeo original' : 'Abrir foto 360°';
    photoButtons.forEach((button, i) => button.setAttribute('aria-pressed', i === index ? 'true' : 'false'));
    if (kind === 'video') {
      const video = make('video', 'school-video');
      video.controls = true;
      video.preload = 'metadata';
      video.playsInline = true;
      video.src = mediaUrl;
      video.setAttribute('aria-label', data.title);
      holder.append(video);
      const videoIndex = index - school.photos.length + 1;
      const slideDate = data.slideDate.slice(8, 10) + '/' + data.slideDate.slice(5, 7) + '/' + data.slideDate.slice(0, 4);
      caption.replaceChildren(
        make('span', 'photo-kind', 'Vídeo ' + videoIndex + ' de ' + school.videos.length +
          ' · Duração: ' + Math.round(data.duration) + ' s · Página ' + data.page),
        make('span', 'photo-location', 'Data informada no slide: ' + slideDate +
          ' · Coordenadas de referência da escola (lat, lon): ' + data.lat.toFixed(6) + ', ' + data.lon.toFixed(6))
      );
      return;
    }
    const photo = data;
    const photoKind = 'Foto ' + (index + 1) + ' de ' + school.photos.length + ' · ' + (photo.type === '360' ? 'Panorama 360°' : 'Imagem plana');
    const photoLocation = 'Data: ' + photo.date.split('-').reverse().join('/') + ' · Coordenadas da foto (lat, lon): ' +
      photo.lat.toFixed(6) + ', ' + photo.lon.toFixed(6);
    caption.replaceChildren(make('span', 'photo-kind', photoKind), make('span', 'photo-location', photoLocation));
    if (photo.type === '360' && location.protocol === 'file:') {
      caption.append(make('span', 'photo-hint', 'Use o iniciador local para explorar em 360°'));
    }
    if (photo.type === '360' && !Number.isFinite(photo.heading)) {
      caption.append(make('span', 'photo-hint', 'Orientação indisponível nesta foto'));
    }
    if (photo.type === '360' && location.protocol !== 'file:' && window.pannellum) {
      try {

        viewer = window.pannellum.viewer(holder, {
          type: 'equirectangular',
          panorama: mediaUrl,
          autoLoad: true,
          showZoomCtrl: true,
          showFullscreenCtrl: true,
          compass: Number.isFinite(photo.heading),
          northOffset: Number.isFinite(photo.heading) ? photo.heading : 0,
          hfov: 90,
          ...(marcado && locationButton ? {
            ...(ponto.vistaInicial || { yaw: ponto.yaw, pitch: Math.min(0, ponto.pitch + 7), hfov: 90 }),
            hotSpots: [{
              yaw: ponto.yaw,
              pitch: ponto.pitch,
              cssClass: 'school-pin',
              createTooltipFunc(anchor) {
                const pin = locationButton.cloneNode(false);
                pin.removeAttribute('id');
                if (ponto.aproximado) {
                  pin.title = 'Posição aproximada da ' + school.name;
                  pin.setAttribute('aria-label', pin.title);
                }
                pin.style.cssText = 'position:static;margin:0;padding:0;width:48px;height:54px;border:0;background:transparent;box-shadow:none;translate:0 calc(-50% - 15px);transform-origin:bottom center';
                if (ponto.aproximado) pin.style.translate = '0 -50%';
                pin.innerHTML = `<svg viewBox="0 0 40 52" aria-hidden="true" focusable="false"
                    style="width:40px;height:52px;filter:drop-shadow(0 2px 3px #0009)">
                  <path d="M20 50C17 46 2 30 2 20a18 18 0 1 1 36 0c0 10-15 26-18 30Z"
                    fill="#e33128" stroke="white" stroke-width="2" stroke-linejoin="round"/>
                  <circle cx="20" cy="20" r="7" fill="white"/>
                </svg>`;
                pin.addEventListener('click', event => {
                  event.stopPropagation();
                  locationButton.click();
                });
                anchor.append(pin);
                queueMicrotask(() => {
                  if (holder.contains(pin)) locationButton.style.display = 'none';
                });
              }
            }]
          } : {}),
          minHfov: 45,
          maxHfov: 120
        });
        followPanoramaDirection(photo);
        return;
      } catch (error) {
        clearViewer();
        holder.replaceChildren();
      }
    }
    const image = make('img', 'flat-photo');
    image.src = mediaUrl;
    image.alt = photo.title;
    holder.append(image);
  }

  function renderDetail(school) {
    clearViewer();
    detailElement.replaceChildren();
    const media = mediaFor(school);
    detailElement.classList.toggle('no-photo', media.length === 0);
    const top = make('div', 'detail-heading');
    const title = make('h3', '', school.name);
    title.id = 'detail-title';
    const labels = [];
    if (school.photos.length) labels.push(school.photos.length + (school.photos.length === 1 ? ' foto' : ' fotos'));
    if (school.videos.length) labels.push(school.videos.length + (school.videos.length === 1 ? ' vídeo' : ' vídeos'));
    const status = make('span', 'detail-status', labels.join(' · ') || 'Sem fotos 360° vinculadas');
    status.classList.add(media.length ? 'has' : 'missing');
    const close = make('button', 'detail-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar visualização da escola');
    close.addEventListener('click', closeSelection);
    top.append(title, status, close);
    detailElement.append(top);
    const locationButton = make('button', 'location-button');
    locationButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 22s7-6.2 7-13a7 7 0 1 0-14 0c0 6.8 7 13 7 13Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="9" r="2.5" fill="currentColor"/></svg>';
    locationButton.id = 'location-button';
    locationButton.type = 'button';
    locationButton.title = 'Localização e informações da escola';
    locationButton.setAttribute('aria-label', 'Mostrar localização e informações da escola');
    locationButton.setAttribute('aria-controls', 'location-card');
    locationButton.setAttribute('aria-expanded', 'false');
    const card = locationCard(school);
    locationButton.addEventListener('click', () => {
      card.hidden = !card.hidden;
      locationButton.setAttribute('aria-expanded', String(!card.hidden));
      detailElement.querySelector('.school-pin button')?.setAttribute('aria-expanded', String(!card.hidden));
    });
    detailElement.append(locationButton, card);
    if (school.address && !media.length) detailElement.append(make('p', 'detail-address', school.address));
    if (!media.length) {
      detailElement.append(make('p', 'detail-empty', 'Esta unidade não possui foto 360° nesta publicação.'));
      return;
    }
    const holder = make('div', 'photo-viewer');
    holder.id = 'photo-viewer';
    holder.setAttribute('aria-label', 'Visualizador de fotos 360°');
    detailElement.append(holder);
    const controls = make('div', 'photo-controls');
    const previous = make('button', 'photo-nav', 'Anterior');
    previous.type = 'button';
    previous.addEventListener('click', () => showMedia(school, (activeMedia + media.length - 1) % media.length));
    const caption = make('span', 'photo-caption');
    caption.id = 'photo-caption';
    const next = make('button', 'photo-nav', 'Próxima');
    next.type = 'button';
    next.addEventListener('click', () => showMedia(school, (activeMedia + 1) % media.length));
    controls.append(previous, caption, next);
    detailElement.append(controls);
    const choices = make('div', 'photo-choices');
    media.forEach((item, index) => {
      const number = item.kind === 'photo' ? index + 1 : index - school.photos.length + 1;
      const label = (item.kind === 'photo' ? 'Foto ' : 'Vídeo ') + number;
      const button = make('button', 'photo-choice', label);
      button.type = 'button';
      button.setAttribute('aria-label', 'Mostrar ' + label.toLowerCase() + ': ' + item.data.title);
      button.addEventListener('click', () => showMedia(school, index));
      choices.append(button);
    });
    detailElement.append(choices);
    const original = make('a', 'photo-original', 'Abrir arquivo original');
    original.id = 'photo-original';
    original.target = '_blank';
    original.rel = 'noopener';
    detailElement.append(original);
    const firstPanorama = school.photos.findIndex(photo => photo.type === '360');
    showMedia(school, firstPanorama >= 0 ? firstPanorama : 0);
  }

  function closeSelection(updateUrl = true) {
    if (!selected) return;
    if (updateUrl) setSchoolUrl(null);
    clearViewer();
    selected = null;
    photoPane.hidden = true;
    mapBack.hidden = true;
    layerToggle.hidden = true;
    mapInsetOpen = false;
    mapInsetButton.textContent = 'Ampliar mapa';
    mapInsetButton.setAttribute('aria-expanded', 'false');
    layoutElement.classList.remove('map-inset-open');
    setMiniVisible(false);
    layoutElement.classList.remove('is-split');
    document.body.classList.remove('photo-open');
    detailElement.replaceChildren();
    renderList();
    if (map) {
      map.closePopup();
      requestAnimationFrame(() => map.invalidateSize());
    }
  }

  function selectSchool(id, moveMap, updateUrl = true) {
    const school = byId.get(id);
    if (!school) return;
    if (updateUrl) setSchoolUrl(id);
    selected = id;
    layoutElement.classList.add('is-split');
    document.body.classList.add('photo-open');
    photoPane.hidden = false;
    mapBack.hidden = false;
    layerToggle.hidden = false;
    mapInsetOpen = false;
    mapInsetButton.textContent = 'Ampliar mapa';
    mapInsetButton.setAttribute('aria-expanded', 'false');
    layoutElement.classList.remove('map-inset-open');
    setMiniVisible(false);
    renderList();
    renderDetail(school);
    if (map) {
      requestAnimationFrame(() => {
        map.invalidateSize();
        const schoolMarker = markers.get(id);
        if (map.hasLayer(schoolMarker)) schoolMarker.bringToFront();
        focusInsetMap();
      });
    }
  }

  function initializeMap() {
    if (!window.L) {
      mapElement.hidden = true;
      fallbackElement.hidden = false;
      return;
    }
    map = L.map(mapElement, {
      zoomControl: false,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      touchZoom: true,
      dragging: true,
      boxZoom: true,
      keyboard: true,
      preferCanvas: true
    });
    satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Imagens © Esri',
      maxZoom: 19
    });
    streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19
    });
    satellite.addTo(map);
    L.control.zoom({ position: 'topright' }).addTo(map);
    // Aponta a câmera para a direção geográfica escolhida no mapa.
    map.on('click', event => {
      if (selected && !mapInsetOpen && event.sourceTarget === map) {
        mapInsetButton.click();
        return;
      }
      if (!mapInsetOpen || !viewer || !directionMarker || !Number.isFinite(cameraHeading) || event.sourceTarget !== map) return;
      const from = directionMarker.getLatLng();
      const to = event.latlng;
      if (from.distanceTo(to) < 1) return;
      const rad = Math.PI / 180;
      const delta = (to.lng - from.lng) * rad;
      const y = Math.sin(delta) * Math.cos(to.lat * rad);
      const x = Math.cos(from.lat * rad) * Math.sin(to.lat * rad)
        - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(delta);
      const yaw = Math.atan2(y, x) / rad - cameraHeading;
      viewer.setYaw(((yaw + 540) % 360 + 360) % 360 - 180, 450);
    });
    new ResizeObserver(() => {
      if (viewer && layoutElement.classList.contains('is-split')) viewer.resize();
      if (selected) map.invalidateSize({ animate: false });
    }).observe(layoutElement.querySelector('.photo-pane'));
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    for (const school of schools) {
      const hasPhotos = school.photos.length > 0;
      const hasVideos = school.videos.length > 0;
      const marker = L.circleMarker([school.lat, school.lon], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: hasPhotos ? '#087b78' : hasVideos ? '#8b65d8' : '#d08225',
        fillOpacity: .9
      });
      const mediaText = [hasPhotos ? school.photos.length + ' fotos' : '', hasVideos ? school.videos.length + ' vídeos' : ''].filter(Boolean).join(' · ') || 'sem fotos 360°';
      marker.bindTooltip(school.name + ' · ' + mediaText);
      const popup = make('div', 'school-popup');
      popup.append(make('strong', '', school.name));
      popup.append(make('p', '', mediaText));
      if (hasPhotos && school.photos[0].date) {
        popup.append(make('p', '', 'Data da foto: ' + school.photos[0].date));
      }
      const mapsLink = make('a', '', 'Abrir no Google Maps');
      mapsLink.href = 'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(school.lat + ',' + school.lon);
      mapsLink.target = '_blank';
      mapsLink.rel = 'noopener';
      popup.append(mapsLink);
      marker.bindPopup(popup, { maxWidth: 280 });
      marker.on('click', () => selectSchool(school.id, true));
      markers.set(school.id, marker);
    }
    const bounds = L.latLngBounds(schools.map(school => [school.lat, school.lon]));
    map.fitBounds(bounds.pad(.08));
  }

  function showEnvironment() {
    const reportHashes = new Set(['#relatorios', '#resumo', '#com-fotos', '#com-videos', '#sem-fotos', '#fontes']);
    const reportsOpen = reportHashes.has(location.hash);
    if (reportsOpen && selected) closeSelection();
    mapView.hidden = reportsOpen;
    reportViews.forEach(section => { section.hidden = !reportsOpen; });
    mapNav.setAttribute('aria-current', reportsOpen ? 'false' : 'page');
    reportsNav.setAttribute('aria-current', reportsOpen ? 'page' : 'false');
    if (!reportsOpen) {
      setTimeout(() => {
        if (map) map.invalidateSize();
        if (viewer && viewer.resize) viewer.resize();
      }, 0);
    }
    if (location.hash === '#relatorios' || location.hash === '#mapa') window.scrollTo(0, 0);
  }

  searchElement.addEventListener('input', renderList);
  filterElement.addEventListener('change', renderList);
  mapBack.addEventListener('click', closeSelection);
  mapBack.textContent = '← Todas as escolas';
  layoutElement.append(mapBack);
  const miniToggle = make('button', 'mini-toggle', 'Abrir mapa');
  miniToggle.type = 'button';
  miniToggle.setAttribute('aria-controls', 'schools-map');
  function setMiniVisible(visible) {
    layoutElement.classList.toggle('mini-visible', visible);
    miniToggle.setAttribute('aria-expanded', String(visible));
    miniToggle.setAttribute('aria-label', visible ? 'Fechar mapa' : 'Abrir mapa');
    miniToggle.textContent = visible ? '×' : 'Abrir mapa';
    if (visible && map) requestAnimationFrame(() => {
      map.invalidateSize({ animate: false });
      focusInsetMap();
    });
  }
  miniToggle.addEventListener('click', () => {
    setMiniVisible(!layoutElement.classList.contains('mini-visible'));
  });
  layoutElement.append(miniToggle);

  const mapInsetButton = make('button', 'map-inset-button', 'Ampliar mapa');
  mapInsetButton.type = 'button';
  mapInsetButton.setAttribute('aria-expanded', 'false');
  mapInsetButton.addEventListener('click', () => {
    mapInsetOpen = !mapInsetOpen;
    layoutElement.classList.toggle('map-inset-open', mapInsetOpen);
    mapInsetButton.setAttribute('aria-expanded', String(mapInsetOpen));
    mapInsetButton.textContent = mapInsetOpen ? '× Reduzir mapa' : 'Ampliar mapa';
    if (map) requestAnimationFrame(() => {
      map.invalidateSize();
      focusInsetMap();
    });
  });
  layoutElement.append(mapInsetButton);
  layerToggle.addEventListener('click', () => {
    baseElement.value = baseElement.value === 'satellite' ? 'streets' : 'satellite';
    baseElement.dispatchEvent(new Event('change'));
  });
  baseElement.addEventListener('change', () => {
    layerToggle.textContent = baseElement.value === 'satellite' ? 'Ruas' : 'Satélite';
    if (!map) return;
    map.removeLayer(baseElement.value === 'satellite' ? streets : satellite);
    (baseElement.value === 'satellite' ? satellite : streets).addTo(map);
  });
  allElement.addEventListener('click', () => {
    searchElement.value = '';
    filterElement.value = 'all';
    renderList();
    if (map) map.fitBounds(L.latLngBounds(schools.map(school => [school.lat, school.lon])).pad(.08));
  });
  window.addEventListener('hashchange', showEnvironment);
  window.addEventListener('popstate', () => {
    const id = schoolIdFromUrl();
    if (id) selectSchool(id, true, false);
    else closeSelection(false);
    showEnvironment();
  });
  window.addEventListener('resize', () => {
    requestAnimationFrame(() => {
      if (map && !mapView.hidden) map.invalidateSize();
      if (viewer && viewer.resize && !mapView.hidden) viewer.resize();
    });
  });

  initializeMap();
  renderList();
  if (location.protocol === 'file:') {
    document.getElementById('launch-note').hidden = false;
  } else {
    folderLink.hidden = true;
  }
  const initialId = schoolIdFromUrl();
  if (initialId && new URLSearchParams(location.search).has('school') && !location.pathname.startsWith(schoolsPath)) {
    history.replaceState({ school: initialId }, '', new URL('escolas/' + schoolRoutes[initialId] + '/', portalUrl));
  }
  if (initialId) selectSchool(initialId, true, false);
  showEnvironment();
})();
