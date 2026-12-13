import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SUPABASE_URL, SUPABASE_CHAVE, BASE_OFICIAL } from "./config.js";
import { CAMADAS, TEMAS, RESUMO, CAMPOS_POPUP, VALOR_POPUP, SITUACAO_CAR } from "./camadas.js";
import { exportarPDF } from "./pdf.js?v=20261213e";
import { prepararSimbologia, abrirSimbologia } from "./simbologia.js";
import { itensLegenda, amostraDe, misturarComBranco, comClassesPresentes } from "./legenda.js";
import {
  iniciarImovel, abrirImovel, fecharImovel, imovelAtual, camadasDoImovel, fontesDoImovel,
  IDS_IMOVEL, partesNoMapa, desligarNoImovel, notaDaImagem, chaveDoLimite,
} from "./imovel.js";
import {
  ID_BIVARIADO, PALETA_PADRAO, paletaPorId, fonteBivariado, eixoPorId, numero, tercis, classeDe,
  montarCamada, htmlGrade, htmlOpcoes, htmlOpcoesPaleta, htmlAmostra, resumoBivariado,
} from "./bivariado.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_CHAVE);
const URL_TILE = `${SUPABASE_URL}/rest/v1/rpc/tile`;
const FUNDO_MAPA = "https://tiles.openfreemap.org/styles/positron";
const SATELITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
// Recorte inicial ate a lista dos nucleos chegar do banco. Depois vale o retangulo dos seis.
let VISTA_INICIAL = [[-56.2, -20.4], [-44.5, -12.6]];

let token = null;
let mapa = null;
let fundo = "mapa";
let nucleoAtual = null;
let municipioAtual = null;
let municipios = [];
// Camadas com alguma feicao no nucleo ou municipio escolhido. null na vista dos seis nucleos.
let presentes = null;
const contornosMunicipios = new Map();
let nucleos = [];
let contornos = null;
let rotulosUF = [];
const catalogo = new Map();
const ligadas = new Set(CAMADAS.filter((c) => c.ligada).map((c) => c.id));
// Desligadas pela caixinha da legenda: continuam na legenda da tela, saem do mapa e do PDF.
const ocultas = new Set();
// Mapa de dois eixos, gerado no grupo Seleção de municípios. Null quando o usuário tira.
let bivariado = null;
let camadaBivariadoAtual = null;

const $ = (id) => document.getElementById(id);

prepararSimbologia(CAMADAS);

// Painel lateral ---------------------------------------------------------------
// Ate 767 px (celular) o painel nasce fechado e entra por cima do mapa, com um veu que fecha
// ao toque; a legenda nasce recolhida. No computador o painel nasce aberto e recolhe pela aba
// da borda, devolvendo a largura ao mapa. O padrao so e reaplicado quando a largura cruza o
// limite: girar o aparelho nao desfaz a escolha da pessoa.
const MOVEL = window.matchMedia("(max-width: 767px)");

function redesenharMapa() {
  // O mapa so assume a largura nova depois da animacao de 300 ms do painel.
  setTimeout(() => mapa?.resize(), 320);
}

function abrirPainel(abrir) {
  const tela = $("tela-mapa");
  if (MOVEL.matches) {
    tela.classList.toggle("painel-aberto", abrir);
    $("veu").hidden = !abrir;
    return;
  }
  tela.classList.toggle("painel-fechado", !abrir);
  const aba = $("alternar-painel");
  aba.textContent = abrir ? "‹" : "›";
  aba.title = abrir ? "Ocultar painel" : "Mostrar painel";
  aba.setAttribute("aria-label", aba.title);
  redesenharMapa();
}

function aplicarModo() {
  const tela = $("tela-mapa");
  tela.classList.remove("painel-aberto", "painel-fechado");
  $("veu").hidden = true;
  $("legenda").classList.toggle("recolhida", MOVEL.matches);
  abrirPainel(!MOVEL.matches);
}

aplicarModo();
MOVEL.addEventListener("change", aplicarModo);
$("tela-mapa").addEventListener("transitionend", (e) => {
  if (e.target.id === "tela-mapa") mapa?.resize();
});
$("alternar-painel").addEventListener("click", () => abrirPainel($("tela-mapa").classList.contains("painel-fechado")));
$("abrir-painel").addEventListener("click", () => abrirPainel(true));
$("fechar-painel").addEventListener("click", () => abrirPainel(false));
$("veu").addEventListener("click", () => abrirPainel(false));
// No celular, o titulo da legenda abre e fecha a lista.
$("legenda").addEventListener("click", (e) => {
  if (!MOVEL.matches || !e.target.closest("h2") || e.target.closest("button")) return;
  $("legenda").classList.toggle("recolhida");
});

// Login ----------------------------------------------------------------------

supabase.auth.onAuthStateChange((_evento, sessao) => {
  token = sessao?.access_token ?? null;
});

async function iniciar() {
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    token = data.session.access_token;
    await abrirMapa();
  } else {
    $("tela-login").hidden = false;
  }
}

$("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const botao = evento.submitter;
  botao.disabled = true;
  $("erro-login").hidden = true;
  const { data, error } = await supabase.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("senha").value,
  });
  botao.disabled = false;
  if (error) {
    $("erro-login").textContent = "E-mail ou senha não conferem.";
    $("erro-login").hidden = false;
    return;
  }
  token = data.session.access_token;
  $("senha").value = "";
  await abrirMapa();
});

$("sair").addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.reload();
});

// Regras de exibicao ---------------------------------------------------------

// Camadas pesadas (CAR, SIGEF, SNCI, PRODES anual, drenagem, ASV) tem zoom minimo no
// catalogo. Elas so aparecem com um nucleo escolhido, ja na escala do nucleo inteiro.
function precisaDeNucleo(camada) {
  return (catalogo.get(camada.id)?.zoom_minimo ?? 0) > 0;
}

function disponivel(camada) {
  return !precisaDeNucleo(camada) || nucleoAtual !== null;
}

// Camada sem nada no recorte escolhido nao aparece no painel. Bioma e limite estadual, de
// contexto, ficam sempre. Os criterios da selecao de municipios comparam municipios entre si
// e so valem para todos os nucleos ou para um nucleo inteiro.
function presente(camada) {
  if (camada.tema === "selecao" && municipioAtual) return false;
  return presentes === null || camada.contexto || presentes.has(camada.id);
}

function naLegenda(camada) {
  return ligadas.has(camada.id) && disponivel(camada) && presente(camada);
}

function visivel(camada) {
  return naLegenda(camada) && !ocultas.has(camada.id);
}

async function atualizarPresentes() {
  if (nucleoAtual === null) {
    presentes = null;
    return;
  }
  // Com um imovel aberto, so o que ha dentro dele (sql/27), calculado na hora.
  const imovel = imovelAtual();
  const recorte = () => `${nucleoAtual}|${municipioAtual?.cd_mun ?? ""}|${imovelAtual()?.id ?? ""}`;
  const pedido = recorte();
  const { data, error } = imovel
    ? await supabase.rpc("camadas_presentes_imovel", { imovel: imovel.id })
    : await supabase.rpc("camadas_presentes", { nucleo: nucleoAtual, municipio: municipioAtual?.cd_mun ?? null });
  // O recorte mudou enquanto o banco respondia: vale a resposta do pedido mais novo.
  if (recorte() !== pedido) return;
  if (error) {
    console.error(error);
    presentes = null;
    return;
  }
  presentes = new Set(data ?? []);
}

// Com um imovel aberto, os temas chegam recortados por ele (sql/21). A camada de escolha
// dos imoveis pede sem esse recorte, para dar para clicar em outro.
function urlTile(camada, { semImovel = false } = {}) {
  let url = `${URL_TILE}?camada=${camada.id}&z={z}&x={x}&y={y}`;
  if (camada.contexto || nucleoAtual === null) return url;
  url += `&nucleo=${nucleoAtual}`;
  if (municipioAtual) url += `&municipio=${municipioAtual.cd_mun}`;
  const imovel = semImovel ? null : imovelAtual();
  if (imovel) url += `&imovel=${imovel.id}`;
  if (detalhePDF) url += "&detalhe=true";
  return url;
}

// Durante a exportacao do PDF os tiles vem com detalhe (sql/24): menos feicao vira ponto.
let detalhePDF = false;

// Mapa -----------------------------------------------------------------------

async function abrirMapa() {
  $("tela-login").hidden = true;
  $("tela-mapa").hidden = false;

  const [cat, lug, cont, rot, mun] = await Promise.all([
    supabase.rpc("camadas_webmap"),
    supabase.rpc("lugares_webmap"),
    supabase.rpc("contornos_pdf"),
    supabase.rpc("rotulos_uf"),
    supabase.rpc("municipios_webmap"),
  ]);
  for (const r of [cat, cont, rot, mun]) if (r.error) console.error(r.error);
  municipios = mun.data ?? [];
  for (const ficha of cat.data ?? []) catalogo.set(ficha.camada, ficha);
  // A geometria de origem decide o simbolo da legenda: retangulo, traco ou ponto.
  for (const camada of CAMADAS) camada.geometria = catalogo.get(camada.id)?.geometria;
  contornos = cont.data ?? null;
  rotulosUF = rot.data ?? [];
  // Por ora o mapa trabalha so com os seis nucleos em execucao.
  nucleos = (lug.data ?? [])
    .filter((l) => l.tipo === "nucleo" && l.selecionado === "Sim")
    .sort((a, b) => a.nucleo - b.nucleo);
  if (nucleos.length) {
    VISTA_INICIAL = [
      [Math.min(...nucleos.map((n) => n.oeste)), Math.min(...nucleos.map((n) => n.sul))],
      [Math.max(...nucleos.map((n) => n.leste)), Math.max(...nucleos.map((n) => n.norte))],
    ];
  }

  montarSeletorDeNucleo();
  montarPainel();

  mapa = new maplibregl.Map({
    container: "mapa",
    style: FUNDO_MAPA,
    bounds: VISTA_INICIAL,
    attributionControl: { compact: true },
    preserveDrawingBuffer: true,
    transformRequest: (url) => {
      if (url.startsWith(URL_TILE)) {
        return {
          url,
          headers: {
            apikey: SUPABASE_CHAVE,
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.mapbox-vector-tile",
          },
        };
      }
      return { url };
    },
  });
  mapa.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
  prepararOndeEstou();
  mapa.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  window.mapaVertentes = mapa;
  // A atribuicao do fundo comeca fechada; o "i" abre.
  const fecharAtribuicao = () => {
    const atrib = document.querySelector(".maplibregl-ctrl-attrib");
    atrib?.classList.remove("maplibregl-compact-show");
    atrib?.removeAttribute("open");
  };
  mapa.once("idle", fecharAtribuicao);
  mapa.on("load", () => {
    fecharAtribuicao();
    adicionarSatelite();
    for (const camada of CAMADAS) {
      if (catalogo.has(camada.id)) adicionarCamada(camada);
    }
    // O preenchimento do nucleo vai para baixo de todas as camadas e o contorno fica em
    // cima: assim o tom do nucleo nao apaga o passivo, a UC e o resto.
    const primeira = CAMADAS.find((c) => mapa.getLayer(c.id));
    for (const camada of CAMADAS.filter((c) => c.preenchimentoEmbaixo && mapa.getLayer(c.id))) {
      if (camada !== primeira) mapa.moveLayer(camada.id, primeira.id);
    }
    // Nomes por cima de todas as camadas, na ordem do painel.
    for (const camada of CAMADAS) {
      if (mapa.getLayer(`${camada.id}__rotulo`)) mapa.moveLayer(`${camada.id}__rotulo`);
    }
    if (ordemMudou()) aplicarOrdem();
    adicionarRotulosUF();
    adicionarBivariado();
    atualizarVisibilidade();
    adicionarSelecaoCar();
    iniciarImovel({
      mapa, supabase, aoMudar: desenharLegenda,
      aoTrocar: async () => {
        for (const id of IDS_IMOVEL) ocultas.delete(id);
        recarregarTiles();
        aplicarOrdem();
        await atualizarPresentes();
        atualizarVisibilidade();
      },
    });
  });
  mapa.on("click", consultar);
  // As classes da legenda dependem do que esta desenhado: refaz quando o mapa assenta.
  mapa.on("idle", desenharLegenda);
  mapa.on("zoomend", atualizarPainel);
  mapa.on("error", async (e) => {
    if (e?.error?.status !== 401) return;
    const { data } = await supabase.auth.refreshSession();
    if (!data.session) {
      await supabase.auth.signOut();
      location.reload();
    }
  });
}

function adicionarSatelite() {
  mapa.addSource("satelite", {
    type: "raster", tiles: [SATELITE], tileSize: 256, maxzoom: 19,
    attribution: "Esri World Imagery",
  });
  mapa.addLayer({ id: "satelite", type: "raster", source: "satelite", layout: { visibility: "none" } });
}

// Sigla dos estados, sempre ligada e por cima de tudo, como nos mapas da colecao. O ponto
// de cada sigla vem do banco por recorte, para cair dentro da tela na vista escolhida.
function dadosRotulosUF() {
  return {
    type: "FeatureCollection",
    features: rotulosUF
      .filter((r) => (r.nucleo ?? null) === nucleoAtual)
      .map((r) => ({ type: "Feature", properties: { uf: r.uf }, geometry: { type: "Point", coordinates: [r.lon, r.lat] } })),
  };
}

function adicionarRotulosUF() {
  mapa.addSource("rotulos_uf", { type: "geojson", data: dadosRotulosUF() });
  mapa.addLayer({
    id: "rotulos_uf",
    type: "symbol",
    source: "rotulos_uf",
    layout: {
      "text-field": ["get", "uf"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 15,
      "text-letter-spacing": 0.08,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#9b917d", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
  });
}

function adicionarCamada(camada) {
  mapa.addSource(camada.id, { type: "vector", tiles: [urlTile(camada)], maxzoom: 15 });
  const comum = { source: camada.id, "source-layer": camada.id };
  if (camada.filtro) comum.filter = camada.filtro;
  // Camada muito densa (pastagem) so e desenhada, e so pede tile ao banco, a partir deste zoom.
  if (camada.zoomMinimo) comum.minzoom = camada.zoomMinimo;

  mapa.addLayer({ id: camada.id, type: camada.tipo, ...comum, layout: { visibility: "none" }, paint: camada.pintura });
  if (camada.contorno) {
    mapa.addLayer({ id: `${camada.id}__contorno`, type: "line", ...comum, layout: { visibility: "none" }, paint: camada.contorno });
  }
  // Feicao menor que dois pixels chega do banco como ponto. O circulo usa a cor da classe.
  if (camada.tipo === "fill" && catalogo.get(camada.id)?.vira_ponto) {
    const soPonto = ["==", ["geometry-type"], "Point"];
    mapa.addLayer({
      id: `${camada.id}__ponto`,
      type: "circle",
      ...comum,
      filter: camada.filtro ? ["all", soPonto, camada.filtro] : soPonto,
      layout: { visibility: "none" },
      paint: {
        "circle-color": camada.pintura["fill-color"],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 1, 10, 1.6, 14, 2.5],
        "circle-opacity": 0.9,
      },
    });
  }
  if (camada.rotulo && !camada.rotuloExterno) adicionarRotulo(camada, comum);
}

// Rotulos -----------------------------------------------------------------------
// O botao Aa do painel liga o nome da camada no mapa. Poligono recebe um ponto por feicao,
// calculado no banco para o recorte (rotulos_camada); linha e ponto rotulam pelo tile.

const CHAVE_ROTULOS = "vertentes_rotulos_v1";
const rotuladas = new Set(lerRotuladas());
const rotulosCarregados = new Map();

function lerRotuladas() {
  const padrao = ["sedes_municipais_bc250_2025", "limite_estadual_malha_2025"];
  try {
    const salvas = JSON.parse(localStorage.getItem(CHAVE_ROTULOS) || "null");
    const lista = Array.isArray(salvas) ? salvas : [...padrao];
    // A sigla da UF já aparecia sempre. O botão Aa passa a comandá-la, e na primeira
    // abertura depois da mudança ela continua ligada.
    if (!localStorage.getItem("vertentes_rotulos_uf_botao")) {
      if (!lista.includes("limite_estadual_malha_2025")) lista.push("limite_estadual_malha_2025");
      localStorage.setItem("vertentes_rotulos_uf_botao", "1");
      localStorage.setItem(CHAVE_ROTULOS, JSON.stringify(lista));
    }
    return lista;
  } catch { return padrao; }
}

function ehPoligono(camada) {
  return (catalogo.get(camada.id)?.geometria || "").toUpperCase().includes("POLYGON");
}

function adicionarRotulo(camada, comum) {
  const id = `${camada.id}__rotulo`;
  const texto = {
    visibility: "none",
    "text-font": [camada.rotuloNegrito ? "Noto Sans Bold" : "Noto Sans Regular"],
    "text-size": camada.rotuloTamanho || 11,
    "text-max-width": camada.rotuloSobrepor ? 12 : 9,
    "text-padding": 4,
  };
  if (camada.rotuloSobrepor) {
    texto["text-allow-overlap"] = true;
    texto["text-ignore-placement"] = true;
  }
  const pintura = {
    "text-color": camada.rotuloCor || "#2b2b2b",
    "text-halo-color": "#ffffff",
    "text-halo-width": 1.4,
  };
  if (ehPoligono(camada)) {
    mapa.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    mapa.addLayer({ id, type: "symbol", source: id, layout: { ...texto, "text-field": ["get", "nome"] }, paint: pintura });
  } else if (camada.tipo === "line") {
    mapa.addLayer({
      id, type: "symbol", ...comum,
      layout: { ...texto, "text-field": ["get", camada.rotulo], "symbol-placement": "line", "text-font": ["Noto Sans Italic"] },
      paint: { ...pintura, "text-color": "#2f5f80" },
    });
  } else {
    mapa.addLayer({
      id, type: "symbol", ...comum, minzoom: 8,
      layout: { ...texto, "text-field": ["get", camada.rotulo], "text-offset": [0, 0.9], "text-anchor": "top" },
      paint: pintura,
    });
  }
}

function rotuloVisivel(camada) {
  return Boolean(camada.rotulo) && rotuladas.has(camada.id) && visivel(camada);
}

async function carregarRotulos(camada) {
  const imovel = imovelAtual()?.id ?? null;
  const chave = `${nucleoAtual}|${municipioAtual?.cd_mun ?? ""}|${imovel ?? ""}`;
  if (!ehPoligono(camada) || rotulosCarregados.get(camada.id) === chave) return;
  rotulosCarregados.set(camada.id, chave);
  const { data, error } = await supabase.rpc("rotulos_camada", {
    camada: camada.id,
    campo: camada.rotulo,
    nucleo: nucleoAtual,
    municipio: municipioAtual?.cd_mun ?? null,
    imovel,
  });
  if (error) {
    console.error(camada.id, error);
    rotulosCarregados.delete(camada.id);
    return;
  }
  // O recorte pode ter mudado enquanto o banco respondia.
  if (rotulosCarregados.get(camada.id) === chave) mapa.getSource(`${camada.id}__rotulo`)?.setData(data);
}

function alternarRotulo(camada) {
  if (rotuladas.has(camada.id)) {
    rotuladas.delete(camada.id);
  } else {
    rotuladas.add(camada.id);
    if (!ligadas.has(camada.id)) {
      ligadas.add(camada.id);
      const caixa = document.querySelector(`.camada[data-camada="${camada.id}"] input`);
      if (caixa) caixa.checked = true;
    }
  }
  localStorage.setItem(CHAVE_ROTULOS, JSON.stringify([...rotuladas]));
  atualizarVisibilidade();
}

function atualizarVisibilidade() {
  if (!mapa) return;
  for (const camada of CAMADAS) {
    if (!mapa.getLayer(camada.id)) continue;
    const valor = visivel(camada) ? "visible" : "none";
    for (const sufixo of ["", "__contorno", "__ponto"]) {
      if (mapa.getLayer(camada.id + sufixo)) mapa.setLayoutProperty(camada.id + sufixo, "visibility", valor);
    }
    if (camada.rotuloExterno && mapa.getLayer(camada.rotuloExterno)) {
      mapa.setLayoutProperty(camada.rotuloExterno, "visibility", rotuloVisivel(camada) ? "visible" : "none");
    } else if (mapa.getLayer(`${camada.id}__rotulo`)) {
      const comNome = rotuloVisivel(camada);
      mapa.setLayoutProperty(`${camada.id}__rotulo`, "visibility", comNome ? "visible" : "none");
      if (comNome) carregarRotulos(camada);
    }
    const botao = document.querySelector(`[data-rotulo="${camada.id}"]`);
    if (botao) botao.setAttribute("aria-pressed", String(rotuladas.has(camada.id)));
  }
  atualizarPainel();
  desenharLegenda();
}

function alternar(id, ligar) {
  if (ligar) ligadas.add(id); else ligadas.delete(id);
  ocultas.delete(id);
  atualizarVisibilidade();
}

// Nucleo ---------------------------------------------------------------------

function montarSeletorDeNucleo() {
  const seletor = $("nucleo");
  for (const n of nucleos) {
    const opcao = document.createElement("option");
    opcao.value = n.nucleo;
    opcao.textContent = `${n.nucleo} · ${n.nome}`;
    seletor.appendChild(opcao);
  }
  seletor.addEventListener("change", (e) => escolherNucleo(e.target.value === "" ? null : Number(e.target.value)));
  $("municipio").addEventListener("change", (e) => escolherMunicipio(e.target.value || null));
}

function recarregarTiles() {
  for (const camada of CAMADAS) {
    const fonte = mapa.getSource(camada.id);
    if (fonte) fonte.setTiles([urlTile(camada)]);
  }
  const car = CAMADAS.find((c) => c.id === CAR_IMOVEL);
  mapa.getSource(SELECAO)?.setTiles([urlTile(car, { semImovel: true })]);
}

// Escolha do imovel ---------------------------------------------------------------
// Terceira selecao do painel: com um municipio escolhido, mostra os imoveis do CAR so pelo
// contorno amarelo, e o clique num deles abre o nivel do imovel. A camada tematica de
// imoveis do CAR, no grupo CAR e fundiario, continua independente.

const CAR_IMOVEL = "car_imovel_2026_10";
const SELECAO = "selecao_car";

// Os contornos da escolha entram na legenda e no PDF como "Limite do CAR", ao lado do
// "CAR selecionado" (o imovel aberto), com a mesma simbologia editavel.
const LIMITES_CAR = {
  id: SELECAO, titulo: "Limite do CAR", tipo: "line", geometria: "POLYGON",
  pintura: { "line-color": "#ffd21f", "line-width": 1.3 },
  legenda: [["Limite do CAR", "#ffd21f"]], fonte: "SICAR, imóveis do CAR, outubro de 2026",
};
prepararSimbologia([LIMITES_CAR]);

function selecaoVisivel() {
  return Boolean(municipioAtual) && $("selecao-car").checked;
}

function adicionarSelecaoCar() {
  const car = CAMADAS.find((c) => c.id === CAR_IMOVEL);
  if (!car || !catalogo.has(CAR_IMOVEL)) return;
  mapa.addSource(SELECAO, { type: "vector", tiles: [urlTile(car, { semImovel: true })], maxzoom: 15 });
  const comum = { source: SELECAO, "source-layer": CAR_IMOVEL, layout: { visibility: "none" } };
  const acima = mapa.getStyle().layers.find((l) => l.id.endsWith("__rotulo") || l.id === "rotulos_uf")?.id;
  mapa.addLayer({ id: `${SELECAO}__clique`, type: "fill", ...comum, paint: { "fill-color": "#ffd21f", "fill-opacity": 0 } }, acima);
  mapa.addLayer({ id: SELECAO, type: "line", ...comum, paint: { ...LIMITES_CAR.pintura } }, acima);
  aplicarOrdem();
}

function mostrarSelecaoCar(ligar) {
  ocultas.delete(SELECAO);
  for (const id of [SELECAO, `${SELECAO}__clique`]) {
    if (mapa.getLayer(id)) mapa.setLayoutProperty(id, "visibility", ligar ? "visible" : "none");
  }
  desenharLegenda();
}

// A escolha so vale com um municipio escolhido.
function atualizarSelecaoCar() {
  const caixa = $("selecao-car");
  caixa.disabled = !municipioAtual;
  caixa.closest("label").title = municipioAtual ? "" : "Escolha um município antes";
  if (!municipioAtual) caixa.checked = false;
  mostrarSelecaoCar(caixa.checked);
}

$("selecao-car").addEventListener("change", (e) => mostrarSelecaoCar(e.target.checked));

function montarSeletorDeMunicipio() {
  const seletor = $("municipio");
  seletor.innerHTML = "";
  if (nucleoAtual === null) {
    seletor.disabled = true;
    seletor.innerHTML = '<option value="">Escolha um núcleo antes</option>';
    return;
  }
  seletor.disabled = false;
  seletor.innerHTML = '<option value="">Todos os municípios do núcleo</option>'
    + municipios
      .filter((m) => m.nucleo === nucleoAtual)
      .map((m) => `<option value="${m.cd_mun}">${m.nm_mun} (${m.uf})</option>`)
      .join("");
}

async function carregarContornosMunicipios(numero) {
  if (numero === null || contornosMunicipios.has(numero)) return;
  const { data, error } = await supabase.rpc("contornos_municipios", { nucleo: numero });
  if (error) console.error(error);
  contornosMunicipios.set(numero, data ?? []);
}

async function escolherNucleo(numero) {
  fecharImovel();
  nucleoAtual = numero;
  municipioAtual = null;
  montarSeletorDeMunicipio();
  carregarContornosMunicipios(numero);
  recarregarTiles();
  destacarMunicipio();
  atualizarSelecaoCar();
  mapa.getSource("rotulos_uf")?.setData(dadosRotulosUF());
  await atualizarPresentes();
  atualizarVisibilidade();
  atualizarBivariado();
  const alvo = nucleos.find((n) => n.nucleo === numero);
  const limites = alvo ? [[alvo.oeste, alvo.sul], [alvo.leste, alvo.norte]] : VISTA_INICIAL;
  mapa.fitBounds(limites, { padding: 30, duration: 900 });
}

// Com um municipio escolhido, todas as camadas do nucleo chegam recortadas por ele e o mapa
// centraliza nele. Bioma e limite estadual seguem inteiros como contexto.
async function escolherMunicipio(codigo) {
  fecharImovel();
  municipioAtual = codigo
    ? municipios.find((m) => m.cd_mun === codigo && m.nucleo === nucleoAtual) ?? null
    : null;
  recarregarTiles();
  destacarMunicipio();
  atualizarSelecaoCar();
  await atualizarPresentes();
  atualizarVisibilidade();
  atualizarBivariado();
  const alvo = municipioAtual ?? nucleos.find((n) => n.nucleo === nucleoAtual);
  if (alvo) mapa.fitBounds([[alvo.oeste, alvo.sul], [alvo.leste, alvo.norte]], { padding: 40, duration: 900 });
}

// Painel ---------------------------------------------------------------------

// Retangulo para poligono (vazado quando so ha contorno), traco para linha, ponto para ponto.
function amostraHTML(amostra) {
  if (amostra.simbolo === "linha") {
    return `<span class="amostra linha" style="border-top-color:${amostra.cor}"></span>`;
  }
  if (amostra.simbolo === "ponto") {
    return `<span class="amostra ponto" style="background:${amostra.cor}"></span>`;
  }
  const fundo = amostra.preenchimento
    ? `rgb(${misturarComBranco(amostra.preenchimento, amostra.opacidade ?? 1).join(",")})`
    : "transparent";
  return `<span class="amostra" style="background:${fundo};border:1.5px solid ${amostra.borda}"></span>`;
}

function aoMudarSimbologia() {
  for (const camada of CAMADAS) {
    const amostra = document.querySelector(`[data-amostra="${camada.id}"]`);
    if (amostra) amostra.outerHTML = amostraComChave(camada);
  }
  desenharLegenda();
}

function amostraComChave(camada) {
  const amostra = amostraDe(camada, camada.legenda[0][1]);
  return amostraHTML(amostra).replace("<span ", `<span data-amostra="${camada.id}" `);
}

function montarPainel() {
  const lista = $("lista-camadas");
  lista.innerHTML = "";
  for (const [tema, nome] of TEMAS) {
    const doTema = CAMADAS.filter((c) => c.tema === tema && catalogo.has(c.id)).reverse();
    if (!doTema.length) continue;
    const grupo = document.createElement("details");
    grupo.className = "tema";
    // Todos os temas abrem fechados, para se ver de saida tudo o que ha disponivel.
    grupo.open = false;
    grupo.innerHTML = `<summary>${nome}</summary>`;
    for (const camada of doTema) {
      const linha = document.createElement("label");
      linha.className = "camada";
      linha.dataset.camada = camada.id;
      linha.title = "Botão direito: cor, transparência e espessura";
      linha.innerHTML = `<input type="checkbox" ${ligadas.has(camada.id) ? "checked" : ""}>`
        + amostraComChave(camada)
        + `<span>${camada.titulo}</span><small data-aviso="${camada.id}" hidden></small>`
        + (camada.rotulo
          ? `<button type="button" class="botao-rotulo" data-rotulo="${camada.id}" aria-pressed="${rotuladas.has(camada.id)}" title="Mostrar os nomes no mapa">Aa</button>`
          : "");
      linha.querySelector("input").addEventListener("change", (e) => alternar(camada.id, e.target.checked));
      linha.querySelector(".botao-rotulo")?.addEventListener("click", (e) => {
        e.preventDefault();
        alternarRotulo(camada);
      });
      linha.addEventListener("contextmenu", (e) => abrirSimbologia(e, camada, mapa, CAMADAS, aoMudarSimbologia));
      grupo.appendChild(linha);
    }
    if (tema === "selecao") grupo.querySelector("summary").after(blocoBivariado());
    lista.appendChild(grupo);
  }
}

function atualizarPainel() {
  for (const camada of CAMADAS) {
    const linha = document.querySelector(`.camada[data-camada="${camada.id}"]`);
    if (!linha) continue;
    linha.hidden = !presente(camada);
    const livre = disponivel(camada);
    linha.classList.toggle("indisponivel", !livre);
    linha.querySelector("input").disabled = !livre;
    const aviso = linha.querySelector("[data-aviso]");
    const longe = livre && ligadas.has(camada.id) && camada.zoomMinimo && mapa && mapa.getZoom() < camada.zoomMinimo;
    aviso.hidden = livre && !longe;
    aviso.textContent = !livre ? "Escolha um núcleo para ver esta camada."
      : longe ? "Aproxime o mapa para ver esta camada." : "";
  }
  // Tema sem nenhuma camada presente some do painel.
  for (const grupo of document.querySelectorAll("#lista-camadas details.tema")) {
    grupo.hidden = ![...grupo.querySelectorAll(".camada")].some((l) => !l.hidden);
  }
}

// Ordem de desenho -------------------------------------------------------------
// A ordem vem de CAMADAS e pode ser mudada arrastando a camada na legenda da direita. A
// lista guarda todas as camadas, de cima para baixo; a que for ligada depois entra na
// posicao padrao entre as outras. O painel da esquerda nao muda.

const CHAVE_ORDEM = "vertentes_ordem_v1";
// As camadas do imovel (limite e vegetacao) entram logo abaixo dos municipios.
const ORDEM_PADRAO = comImovel(CAMADAS.map((c) => c.id).reverse());
let ordemTopo = lerOrdem();
let arrastando = null;

// Camadas fora de CAMADAS que entram na ordem: as do imovel, os limites do CAR e o mapa
// de dois eixos da selecao de municipios.
function idsExtras() {
  return [...IDS_IMOVEL, SELECAO, ID_BIVARIADO];
}

function partesExtra(id) {
  if (id === SELECAO) return [`${SELECAO}__clique`, SELECAO];
  if (id === ID_BIVARIADO) return [ID_BIVARIADO, `${ID_BIVARIADO}__contorno`];
  return partesNoMapa(id);
}

function comImovel(lista) {
  const sem = lista.filter((id) => !idsExtras().includes(id));
  const i = sem.indexOf("municipios_malha_2025");
  sem.splice(i + 1, 0, ...idsExtras());
  return sem;
}

function lerOrdem() {
  try {
    let salva = JSON.parse(localStorage.getItem(CHAVE_ORDEM) || "null");
    if (!Array.isArray(salva)) return [...ORDEM_PADRAO];
    // Extra nova (imovel, CAR, dois eixos) entra na posicao padrao, sem desfazer o resto.
    for (const id of idsExtras()) {
      if (!salva.includes(id)) {
        const i = salva.indexOf("municipios_malha_2025");
        salva.splice(i >= 0 ? i + 1 : 0, 0, id);
      }
    }
    const mesmas = salva.length === ORDEM_PADRAO.length && ORDEM_PADRAO.every((id) => salva.includes(id));
    return mesmas ? salva : [...ORDEM_PADRAO];
  } catch { return [...ORDEM_PADRAO]; }
}

function ordemMudou() {
  return ordemTopo.some((id, i) => id !== ORDEM_PADRAO[i]);
}

// Camadas ligadas na ordem de desenho, a de cima primeiro. A legenda da tela pede tambem as
// desligadas pela caixinha; o PDF, so as desenhadas.
function camadasExtras() {
  return [
    ...camadasDoImovel(),
    ...(selecaoVisivel() ? [LIMITES_CAR] : []),
    ...(bivariadoNoMapa() ? [camadaBivariadoAtual] : []),
  ];
}

function camadasNaOrdem({ comOcultas = false } = {}) {
  const extras = camadasExtras();
  const porId = new Map([...CAMADAS, ...extras].map((c) => [c.id, c]));
  return ordemTopo.map((id) => porId.get(id))
    .filter((c) => c && (extras.includes(c) || naLegenda(c)))
    .filter((c) => comOcultas || !ocultas.has(c.id));
}

// As camadas do imovel e os limites do CAR nao passam por atualizarVisibilidade: a caixinha
// da legenda age direto nas partes delas no mapa. A que saiu da legenda deixa de estar oculta.
function aplicarOcultasExtras() {
  const extras = camadasExtras().map((c) => c.id);
  for (const id of idsExtras()) if (!extras.includes(id)) ocultas.delete(id);
  for (const id of extras) {
    const partes = partesExtra(id);
    const valor = ocultas.has(id) ? "none" : "visible";
    for (const parte of partes) {
      if (mapa?.getLayer(parte) && mapa.getLayoutProperty(parte, "visibility") !== valor) {
        mapa.setLayoutProperty(parte, "visibility", valor);
      }
    }
  }
}

function ehDoImovel(id) {
  return idsExtras().includes(id);
}

// Sobe as camadas, da de baixo para a de cima, ate logo abaixo dos nomes. O preenchimento
// do nucleo fica onde esta, embaixo de tudo; so o contorno dele acompanha a ordem.
function aplicarOrdem() {
  if (!mapa) return;
  const ancora = mapa.getStyle().layers.find((l) => l.id.endsWith("__rotulo") || l.id === "rotulos_uf")?.id;
  const porId = new Map(CAMADAS.map((c) => [c.id, c]));
  for (const id of [...ordemTopo].reverse()) {
    if (ehDoImovel(id)) {
      for (const parte of partesExtra(id)) if (mapa.getLayer(parte)) mapa.moveLayer(parte, ancora);
      continue;
    }
    const camada = porId.get(id);
    if (!camada || !mapa.getLayer(id)) continue;
    const partes = camada.preenchimentoEmbaixo ? [] : [id];
    partes.push(`${id}__contorno`, `${id}__ponto`);
    for (const parte of partes) {
      if (mapa.getLayer(parte)) mapa.moveLayer(parte, ancora);
    }
  }
}

function moverNaOrdem(id, alvo, depois) {
  if (id === alvo) return;
  const lista = ordemTopo.filter((x) => x !== id);
  const i = lista.indexOf(alvo);
  lista.splice(depois ? i + 1 : i, 0, id);
  ordemTopo = lista;
  localStorage.setItem(CHAVE_ORDEM, JSON.stringify(ordemTopo));
  aplicarOrdem();
  desenharLegenda();
}

function desenharLegenda() {
  if (arrastando) return;
  const caixa = $("legenda");
  aplicarOcultasExtras();
  const visiveis = camadasNaOrdem({ comOcultas: true });
  if (!visiveis.length && !imovelAtual()) { caixa.innerHTML = ""; return; }
  const padrao = ordemMudou()
    ? '<button type="button" class="ordem-padrao" data-ordem-padrao title="Voltar à ordem original das camadas">ordem padrão</button>'
    : "";
  let html = `<h2>Legenda${padrao}</h2>`;
  for (const camada of visiveis) {
    // So as classes que aparecem no desenho da tela. A vegetacao do imovel e raster, sem
    // feicao para consultar: entra como esta.
    // Desligada pela caixinha nao tem feicao desenhada: entra com todas as classes.
    const oculta = ocultas.has(camada.id);
    const ids = mapa ? [camada.id, `${camada.id}__contorno`, `${camada.id}__ponto`].filter((id) => mapa.getLayer(id)) : [];
    const feicoes = ids.length ? mapa.queryRenderedFeatures({ layers: ids }) : [];
    const daTela = camada.semConsulta || oculta ? camada : comClassesPresentes(camada, feicoes);
    html += `<div class="camada-legenda${oculta ? " oculta" : ""}" draggable="true" data-bloco="${camada.id}" title="Arraste para mudar a ordem no mapa">`;
    itensLegenda(daTela).forEach((item, i) => {
      // Caixinha e lixeira ficam na primeira linha da camada: no titulo, ou na linha unica.
      const lixeira = i === 0 ? caixaMostrar(camada, oculta) + botaoRemover(camada) : "";
      if (item.tipo === "titulo") {
        html += `<div class="grupo" data-camada="${item.camada}">${lixeira}<span>${item.texto}</span></div>`;
      } else if (item.tipo === "grade") {
        html += htmlGrade(item.grade);
      } else {
        html += `<div class="item${item.nivel ? " classe" : ""}" data-camada="${item.camada}">${lixeira}${amostraHTML(item)}<span>${item.texto}</span></div>`;
      }
    });
    html += "</div>";
  }
  const nota = notaDaImagem();
  if (nota) html += `<p class="nota-legenda">${nota}</p>`;
  // So troca o conteudo quando mudou, para a legenda nao piscar a cada desenho do mapa.
  if (caixa.innerHTML !== html) caixa.innerHTML = html;
}

function limparMarcas() {
  for (const b of document.querySelectorAll("#legenda .camada-legenda")) b.classList.remove("acima", "abaixo", "arrastado");
}

$("legenda").addEventListener("dragstart", (e) => {
  const bloco = e.target.closest?.("[data-bloco]");
  if (!bloco) return;
  arrastando = bloco.dataset.bloco;
  bloco.classList.add("arrastado");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", arrastando);
});

$("legenda").addEventListener("dragover", (e) => {
  const bloco = e.target.closest("[data-bloco]");
  if (!arrastando || !bloco) return;
  e.preventDefault();
  const r = bloco.getBoundingClientRect();
  const depois = e.clientY > r.top + r.height / 2;
  for (const b of document.querySelectorAll("#legenda .camada-legenda")) b.classList.remove("acima", "abaixo");
  if (bloco.dataset.bloco !== arrastando) bloco.classList.add(depois ? "abaixo" : "acima");
});

$("legenda").addEventListener("drop", (e) => {
  const bloco = e.target.closest("[data-bloco]");
  if (!arrastando || !bloco) return;
  e.preventDefault();
  const r = bloco.getBoundingClientRect();
  const id = arrastando;
  arrastando = null;
  limparMarcas();
  moverNaOrdem(id, bloco.dataset.bloco, e.clientY > r.top + r.height / 2);
});

$("legenda").addEventListener("dragend", () => {
  if (!arrastando) return;
  arrastando = null;
  limparMarcas();
  desenharLegenda();
});

function caixaMostrar(camada, oculta) {
  const acao = oculta ? "Ligar" : "Desligar";
  return `<input type="checkbox" class="mostrar" data-mostrar-camada="${camada.id}" ${oculta ? "" : "checked"}`
    + ` title="${acao} no mapa, sem tirar da legenda" aria-label="${acao} ${camada.titulo} no mapa">`;
}

function botaoRemover(camada) {
  return `<button type="button" class="remover" data-remover="${camada.id}" title="Desligar ${camada.titulo}" aria-label="Desligar ${camada.titulo}">`
    + '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M6 1h4l1 1h3v2H2V2h3l1-1zm-3 4h10l-1 10H4L3 5zm3 2v6h1V7H6zm3 0v6h1V7H9z"/></svg>'
    + "</button>";
}

$("legenda").addEventListener("click", (e) => {
  if (e.target.closest("[data-ordem-padrao]")) {
    ordemTopo = [...ORDEM_PADRAO];
    localStorage.removeItem(CHAVE_ORDEM);
    aplicarOrdem();
    desenharLegenda();
    return;
  }
  const mostrar = e.target.closest("[data-mostrar-camada]");
  if (mostrar) {
    const id = mostrar.dataset.mostrarCamada;
    if (mostrar.checked) ocultas.delete(id); else ocultas.add(id);
    if (ehDoImovel(id)) desenharLegenda(); else atualizarVisibilidade();
    return;
  }
  const botao = e.target.closest("[data-remover]");
  if (!botao) return;
  const id = botao.dataset.remover;
  ocultas.delete(id);
  if (id === SELECAO) {
    $("selecao-car").checked = false;
    mostrarSelecaoCar(false);
    return;
  }
  if (id === ID_BIVARIADO) {
    limparBivariado();
    return;
  }
  if (ehDoImovel(id)) {
    desligarNoImovel(id);
    return;
  }
  const caixa = document.querySelector(`.camada[data-camada="${id}"] input`);
  if (caixa) caixa.checked = false;
  alternar(id, false);
});

// Com um municipio escolhido, o contorno dele fica mais grosso, na mesma cor.
function destacarMunicipio() {
  const id = "municipios_malha_2025__contorno";
  if (!mapa?.getLayer(id)) return;
  const camada = CAMADAS.find((c) => c.id === "municipios_malha_2025");
  const base = camada.contorno["line-width"];
  mapa.setPaintProperty(id, "line-width", municipioAtual ? Math.max(base * 3.5, 2.2) : base);
}

$("legenda").addEventListener("contextmenu", (e) => {
  const alvo = e.target.closest("[data-camada]");
  if (!alvo) return;
  const camada = CAMADAS.find((c) => c.id === alvo.dataset.camada);
  if (camada) {
    abrirSimbologia(e, camada, mapa, CAMADAS, aoMudarSimbologia);
    return;
  }
  const extra = camadasExtras().find((c) => c.id === alvo.dataset.camada);
  if (extra) abrirSimbologia(e, extra, mapa, camadasExtras(), aoMudarSimbologia);
});

document.querySelectorAll('input[name="fundo"]').forEach((radio) => {
  radio.addEventListener("change", (e) => {
    fundo = e.target.value;
    mapa.setLayoutProperty("satelite", "visibility", fundo === "satelite" ? "visible" : "none");
  });
});

// Onde estou -------------------------------------------------------------------
// Botao de localizacao do MapLibre: ponto azul com o circulo de precisao, seguindo o GPS. A
// cada vez que o botao e ligado, a primeira posicao vai ao banco (onde_estou, sql/30) e um
// popup mostra municipio, nucleo e imoveis do CAR no ponto, com os botoes que aplicam o
// filtro. A posicao nao e gravada.

const PRECISAO_CAR = 50;
let procurarLocal = false;
let popupLocal = null;

function prepararOndeEstou() {
  if (!("geolocation" in navigator)) return;
  const controle = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true, timeout: 20000 },
    trackUserLocation: true,
    showAccuracyCircle: true,
    fitBoundsOptions: { maxZoom: 15 },
  });
  mapa.addControl(controle, "top-right");
  const botao = controle._container?.querySelector("button");
  if (botao) botao.title = "Onde estou";
  controle.on("trackuserlocationstart", () => { procurarLocal = true; });
  controle.on("trackuserlocationend", () => { if (!controle._watchState?.startsWith("ACTIVE")) procurarLocal = false; });
  controle.on("geolocate", (posicao) => {
    if (!procurarLocal) return;
    procurarLocal = false;
    mostrarOndeEstou(posicao.coords);
  });
  controle.on("error", (erro) => {
    procurarLocal = false;
    const motivo = erro.code === 1 ? comoLiberarLocalizacao()
      : "Não foi possível obter a localização do aparelho. Tente de novo em local aberto.";
    popupLocal?.remove();
    popupLocal = new maplibregl.Popup({ maxWidth: "340px" })
      .setLngLat(mapa.getCenter()).setHTML(`<h3>Onde estou</h3><div class="sub">${motivo}</div>`).addTo(mapa);
  });
}

// O navegador recusa sem perguntar quando a localizacao esta desligada no aparelho ou o site
// ja foi negado antes. O caminho para liberar muda com o sistema.
function comoLiberarLocalizacao() {
  const ua = navigator.userAgent;
  const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const passos = iphone
    ? ["Ajustes > Privacidade e Segurança > Serviços de Localização: ligado.",
       `Na mesma tela, em ${/CriOS/.test(ua) ? "Chrome" : "Sites do Safari"}, escolha "Ao Usar o App" ou "Perguntar".`,
       ...(/CriOS/.test(ua) ? [] : ['No Safari, toque em "aA" ao lado do endereço > Ajustes do Site > Localização > Perguntar.'])]
    : /Android/.test(ua)
      ? ["Configurações > Localização: ligada.",
         "No navegador, toque no cadeado ao lado do endereço > Permissões > Localização > Permitir."]
      : ["Clique no cadeado ao lado do endereço e permita a localização para este site."];
  return "O aparelho não deixou o navegador usar a localização. Para liberar:"
    + `<ol class="passos-local">${passos.map((p) => `<li>${p}</li>`).join("")}</ol>`
    + "Depois, recarregue a página e toque de novo no botão.";
}

async function mostrarOndeEstou({ longitude, latitude, accuracy }) {
  popupLocal?.remove();
  popupLocal = new maplibregl.Popup({ maxWidth: "360px", className: "popup-local" })
    .setLngLat([longitude, latitude])
    .setHTML('<h3>Onde estou</h3><p class="sub">Procurando núcleo, município e CAR…</p>')
    .addTo(mapa);
  const popup = popupLocal;
  const { data, error } = await supabase.rpc("onde_estou", { lon: longitude, lat: latitude });
  if (popup !== popupLocal) return;
  if (error || !data) {
    console.error(error);
    popup.setHTML('<h3>Onde estou</h3><p class="sub">Não foi possível consultar o banco. Confira a internet e tente de novo.</p>');
    return;
  }
  const precisao = Math.round(accuracy);
  let html = `<h3>Onde estou</h3><p class="sub">Precisão do GPS: ± ${precisao.toLocaleString("pt-BR")} m</p>`;
  if (!data.municipios.length) {
    html += '<p>Fora dos municípios dos núcleos do projeto.</p>';
    popup.setHTML(html);
    return;
  }
  const municipio = data.municipios.find((m) => m.nucleo === nucleoAtual) ?? data.municipios[0];
  for (const m of data.municipios) {
    html += `<div class="local-item"><b>${m.nm_mun} (${m.uf})</b><br>Núcleo ${m.nucleo} · ${m.nome_nucleo}`
      + `<button type="button" class="botao-local" data-local-mun="${m.cd_mun}" data-local-nucleo="${m.nucleo}">Filtrar este município</button></div>`;
  }
  if (data.imoveis.length) {
    if (precisao > PRECISAO_CAR) {
      html += `<p class="sub aviso-local">Com precisão acima de ${PRECISAO_CAR} m o ponto pode cair no imóvel vizinho.</p>`;
    }
    if (data.imoveis.length > 1) html += '<p class="sub">O ponto cai em mais de um imóvel do CAR (o CAR tem sobreposição):</p>';
    for (const im of data.imoveis) {
      html += `<div class="local-item">CAR <span class="codigo-car">${im.cod_imovel ?? "sem código"}</span><br>`
        + `${Number(im.area_ha).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ha · ${SITUACAO_CAR[im.status] ?? im.status ?? ""}`
        + `<button type="button" class="botao-local" data-local-imovel="${im.id}">Abrir este imóvel</button></div>`;
    }
  } else {
    html += '<p class="sub">Nenhum imóvel do CAR neste ponto.</p>';
  }
  popup.setHTML(html);
  popup.getElement()?.addEventListener("click", (e) => {
    const botao = e.target.closest(".botao-local");
    if (!botao) return;
    popup.remove();
    if (botao.dataset.localImovel) {
      irParaLocal(municipio, Number(botao.dataset.localImovel));
    } else {
      irParaLocal(data.municipios.find((m) => m.cd_mun === botao.dataset.localMun
        && String(m.nucleo) === botao.dataset.localNucleo), null);
    }
  });
}

// Os mesmos passos de quem escolhe no painel: nucleo, municipio e, se pedido, o imovel.
async function irParaLocal(m, imovel) {
  if (!m) return;
  if (nucleoAtual !== m.nucleo) {
    $("nucleo").value = String(m.nucleo);
    await escolherNucleo(m.nucleo);
  }
  if (municipioAtual?.cd_mun !== m.cd_mun) {
    $("municipio").value = m.cd_mun;
    await escolherMunicipio(m.cd_mun);
  }
  if (imovel != null) {
    $("selecao-car").checked = true;
    mostrarSelecaoCar(true);
    abrirImovel(imovel);
  }
}

// Mapa de dois eixos ---------------------------------------------------------
// Duas camadas do grupo Seleção de municípios viram um coroplético 3×3. A geometria é a
// de qualquer sel_*: cada município já chega com todos os critérios no tile.

const CHAVE_PALETA_BIVARIADO = "vertentes_paleta_bivariado_v1";

function lerPaletaBivariado() {
  try {
    return paletaPorId(localStorage.getItem(CHAVE_PALETA_BIVARIADO)).id;
  } catch {
    return PALETA_PADRAO;
  }
}

function guardarPaletaBivariado(id) {
  try { localStorage.setItem(CHAVE_PALETA_BIVARIADO, id); } catch { /* modo privado */ }
}

function blocoBivariado() {
  const paleta = paletaPorId(bivariado?.paleta?.id ?? lerPaletaBivariado());
  const bloco = document.createElement("div");
  bloco.className = "bivariado";
  bloco.innerHTML = `<p class="rotulo">Mapa de dois eixos, dois critérios, nove cores.</p>`
    + `<label class="rotulo segundo" for="bivariado-x">Eixo horizontal</label>`
    + `<select id="bivariado-x">${htmlOpcoes()}</select>`
    + `<label class="rotulo segundo" for="bivariado-y">Eixo vertical</label>`
    + `<select id="bivariado-y">${htmlOpcoes()}</select>`
    + `<label class="rotulo segundo" for="bivariado-paleta">Paleta de cores</label>`
    + `<div class="linha-paleta">`
    + `<select id="bivariado-paleta">${htmlOpcoesPaleta(paleta.id)}</select>`
    + `<div id="amostra-paleta" class="amostra-paleta" aria-hidden="true">${htmlAmostra(paleta.cores)}</div>`
    + `</div>`
    + `<div class="acoes-bivariado">`
    + `<button type="button" id="gerar-bivariado">Gerar mapa</button>`
    + `<button type="button" id="limpar-bivariado" class="discreto" hidden>Tirar do mapa</button>`
    + `</div>`
    + `<p id="aviso-bivariado" class="sub" hidden></p>`;
  bloco.querySelector("#gerar-bivariado").addEventListener("click", gerarBivariado);
  bloco.querySelector("#limpar-bivariado").addEventListener("click", limparBivariado);
  bloco.querySelector("#bivariado-paleta").addEventListener("change", mudarPaletaBivariado);
  if (bivariado?.x && bivariado?.y) {
    bloco.querySelector("#bivariado-x").value = bivariado.x.id;
    bloco.querySelector("#bivariado-y").value = bivariado.y.id;
    bloco.querySelector("#limpar-bivariado").hidden = false;
    bloco.querySelector("#gerar-bivariado").textContent = "Atualizar mapa";
  }
  return bloco;
}

function mudarPaletaBivariado() {
  const paleta = paletaPorId($("bivariado-paleta")?.value);
  guardarPaletaBivariado(paleta.id);
  const amostra = $("amostra-paleta");
  if (amostra) amostra.innerHTML = htmlAmostra(paleta.cores);
  if (bivariado?.qx && !municipioAtual) {
    bivariado = { ...bivariado, paleta };
    aplicarPinturaBivariado(bivariado);
  }
}

function avisoBivariado(texto) {
  const el = $("aviso-bivariado");
  if (!el) return;
  el.hidden = !texto;
  el.textContent = texto || "";
}

function bivariadoNoMapa() {
  return Boolean(camadaBivariadoAtual) && !municipioAtual;
}

function visibilidadeBivariado(ligar) {
  const valor = ligar && !ocultas.has(ID_BIVARIADO) ? "visible" : "none";
  for (const id of [ID_BIVARIADO, `${ID_BIVARIADO}__contorno`]) {
    if (mapa?.getLayer(id)) mapa.setLayoutProperty(id, "visibility", valor);
  }
}

function adicionarBivariado() {
  const fonte = fonteBivariado(mapa);
  if (!fonte || !mapa.getSource(fonte) || mapa.getLayer(ID_BIVARIADO)) return;
  const comum = { source: fonte, "source-layer": fonte };
  mapa.addLayer({
    id: ID_BIVARIADO, type: "fill", ...comum,
    layout: { visibility: "none" },
    paint: { "fill-color": "#bdbdbd", "fill-opacity": 0.85 },
  });
  mapa.addLayer({
    id: `${ID_BIVARIADO}__contorno`, type: "line", ...comum,
    layout: { visibility: "none" },
    paint: { "line-color": "#ffffff", "line-width": 0.6 },
  });
}

function municipiosDoRecorte() {
  return nucleoAtual === null
    ? municipios
    : municipios.filter((m) => m.nucleo === nucleoAtual);
}

function textoRecorteBivariado() {
  if (nucleoAtual === null) return "dos seis núcleos";
  const n = nucleos.find((x) => x.nucleo === nucleoAtual);
  return n ? `do Núcleo ${n.nucleo}, ${n.nome}` : "deste núcleo";
}

function feicoesBivariado() {
  const fonte = fonteBivariado(mapa);
  if (!mapa || !fonte) return [];
  const vistos = new Map();
  for (const f of mapa.querySourceFeatures(fonte, { sourceLayer: fonte })) {
    const p = f.properties ?? {};
    const chave = p.cd_mun ?? p.nm_mun;
    if (chave != null && !vistos.has(String(chave))) vistos.set(String(chave), p);
  }
  return [...vistos.values()];
}

function esperarFeicoesBivariado() {
  const esperado = Math.max(1, municipiosDoRecorte().length);
  return new Promise((resolve) => {
    const inicio = performance.now();
    const conferir = () => {
      const lista = feicoesBivariado();
      if (lista.length >= esperado * 0.85 || performance.now() - inicio > 8000) {
        mapa.off("idle", conferir);
        resolve(lista);
        return;
      }
    };
    mapa.on("idle", conferir);
    mapa.triggerRepaint();
    conferir();
    setTimeout(conferir, 400);
  });
}

function aplicarPinturaBivariado(estado) {
  camadaBivariadoAtual = montarCamada(estado);
  if (!mapa.getLayer(ID_BIVARIADO)) return;
  mapa.setPaintProperty(ID_BIVARIADO, "fill-color", camadaBivariadoAtual.pintura["fill-color"]);
  visibilidadeBivariado(true);
  aplicarOrdem();
  desenharLegenda();
}

async function pintarBivariado() {
  if (!bivariado || municipioAtual || !mapa) {
    visibilidadeBivariado(false);
    return;
  }
  visibilidadeBivariado(true);
  const feicoes = await esperarFeicoesBivariado();
  if (!bivariado || municipioAtual) return;
  if (!feicoes.length) {
    avisoBivariado("Os municípios ainda não carregaram. Espere o mapa assentar e gere de novo.");
    return;
  }
  const { x, y } = bivariado;
  const qx = tercis(feicoes.map((p) => numero(p[x.campo])));
  const qy = tercis(feicoes.map((p) => numero(p[y.campo])));
  bivariado = { ...bivariado, qx, qy, n: feicoes.length, recorte: textoRecorteBivariado() };
  aplicarPinturaBivariado(bivariado);
  const falta = municipiosDoRecorte().length - feicoes.length;
  avisoBivariado(falta > 3
    ? `Classes com ${feicoes.length} municípios carregados. Aproxime o mapa se a cor parecer incompleta.`
    : "");
}

function gerarBivariado() {
  const x = eixoPorId($("bivariado-x").value);
  const y = eixoPorId($("bivariado-y").value);
  if (!x || !y) {
    avisoBivariado("Escolha um critério em cada eixo.");
    return;
  }
  if (x.id === y.id) {
    avisoBivariado("Os dois eixos precisam ser critérios diferentes.");
    return;
  }
  ocultas.delete(ID_BIVARIADO);
  const paleta = paletaPorId($("bivariado-paleta")?.value ?? lerPaletaBivariado());
  guardarPaletaBivariado(paleta.id);
  bivariado = { x, y, paleta };
  $("limpar-bivariado").hidden = false;
  $("gerar-bivariado").textContent = "Atualizar mapa";
  avisoBivariado("Calculando as classes no recorte…");
  pintarBivariado();
}

function limparBivariado() {
  bivariado = null;
  camadaBivariadoAtual = null;
  visibilidadeBivariado(false);
  ocultas.delete(ID_BIVARIADO);
  const limpar = $("limpar-bivariado");
  if (limpar) limpar.hidden = true;
  const gerar = $("gerar-bivariado");
  if (gerar) gerar.textContent = "Gerar mapa";
  avisoBivariado("");
  desenharLegenda();
}

function atualizarBivariado() {
  if (municipioAtual || !bivariado) {
    visibilidadeBivariado(false);
    if (municipioAtual) desenharLegenda();
    return;
  }
  pintarBivariado();
}

// Consulta -------------------------------------------------------------------

function consultar(evento) {
  // Com a escolha de imovel ligada, o clique num imovel abre o nivel do imovel. Clique no
  // imovel ja aberto segue para a consulta dos temas.
  if (mapa.getLayer(`${SELECAO}__clique`) && $("selecao-car").checked) {
    const imovel = mapa.queryRenderedFeatures(evento.point, { layers: [`${SELECAO}__clique`] })
      .find((f) => f.id != null && f.id !== imovelAtual()?.id);
    if (imovel) {
      abrirImovel(imovel.id);
      return;
    }
  }
  const camadasNoMapa = [
    ...(bivariadoNoMapa() && !ocultas.has(ID_BIVARIADO) && mapa.getLayer(ID_BIVARIADO) ? [ID_BIVARIADO] : []),
    ...CAMADAS.filter((c) => visivel(c) && mapa.getLayer(c.id))
      .flatMap((c) => (mapa.getLayer(`${c.id}__ponto`) ? [c.id, `${c.id}__ponto`] : [c.id])),
  ];
  // So a camada desenhada por cima no ponto clicado, com os campos escolhidos para ela.
  // Municipio, nucleo e estado ficam sempre ligados por cima: so respondem quando nao ha
  // outra camada no ponto.
  const achados = mapa.queryRenderedFeatures(evento.point, { layers: camadasNoMapa });
  const feicao = achados.find((f) => !MOLDURA.has(f.layer.id.replace(/__ponto$/, ""))) ?? achados[0];
  if (!feicao) return;
  const camada = CAMADAS.find((c) => c.id === feicao.layer.id.replace(/__ponto$/, ""))
    ?? (feicao.layer.id === ID_BIVARIADO ? camadaBivariadoAtual : null);
  if (!camada) return;
  const props = { ...feicao.properties };
  let campos = camada.campos ?? CAMPOS_POPUP[camada.id]
    ?? [["ha_no_nucleo", "Área no núcleo (ha)", "n"], ["km_no_nucleo", "Extensão no núcleo (km)", "n"]];
  if (camada.id === ID_BIVARIADO && bivariado?.qx && bivariado?.qy) {
    const { x, y, qx, qy } = bivariado;
    const cx = classeDe(props[x.campo], qx);
    const cy = classeDe(props[y.campo], qy);
    const rotulo = ["Baixo", "Médio", "Alto"];
    campos = [
      [x.campo, `Horizontal · ${x.nome}`, "n"],
      [y.campo, `Vertical · ${y.nome}`, "n"],
      ...campos.filter(([c]) => c !== x.campo && c !== y.campo),
    ];
    if (cx >= 0 && cy >= 0) {
      campos = [["__combinacao", "Combinação"], ...campos];
      props.__combinacao = `${rotulo[cy]} no vertical × ${rotulo[cx].toLowerCase()} no horizontal`;
    }
  }
  // O titulo e so o nome da camada; o nome da feicao vai como primeiro campo da tabela.
  if (camada.titulo_popup && !campos.some(([c]) => c === camada.titulo_popup)) {
    campos = [[camada.titulo_popup, "Nome"], ...campos];
  }
  // O codigo do imovel do CAR nao vem no tile: entra depois, pedido ao banco.
  const pedeCodigo = camada.id === CAR_IMOVEL && feicao.id != null;
  let linhas = "";
  for (const [campo, rotulo, formato] of campos) {
    if (campo === "cod_imovel" && pedeCodigo) {
      linhas += `<tr><td>${rotulo}</td><td id="popup-cod-imovel">…</td></tr>`;
      continue;
    }
    let valor = props[campo];
    if (valor === null || valor === undefined || valor === "") continue;
    valor = VALOR_POPUP[campo]?.[valor] ?? valor;
    if (formato === "n" && Number.isFinite(Number(valor))) {
      valor = Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(valor) < 10 ? 2 : 1 });
    }
    linhas += `<tr><td>${rotulo}</td><td>${valor}</td></tr>`;
  }
  let html = `<h3>${camada.titulo}</h3>`;
  if (linhas) html += `<table>${linhas}</table>`;
  if (camada.nota) html += `<p class="sub">${camada.nota}</p>`;
  new maplibregl.Popup({ maxWidth: "480px" }).setLngLat(evento.lngLat).setHTML(html).addTo(mapa);
  if (pedeCodigo) {
    supabase.rpc("codigo_imovel", { id: feicao.id }).then(({ data, error }) => {
      const celula = document.getElementById("popup-cod-imovel");
      if (celula) celula.textContent = error || !data ? "não encontrado" : data;
    });
  }
}

// PDF ------------------------------------------------------------------------

// Camadas de moldura: ficam fora da pagina de informacoes.
const MOLDURA = new Set(["nucleos_malha_2025", "municipios_malha_2025", "limite_estadual_malha_2025"]);

function textoRecorte() {
  const alvo = nucleos.find((n) => n.nucleo === nucleoAtual);
  const nucleo = alvo ? `Núcleo ${alvo.nucleo}, ${alvo.nome}` : "Os seis núcleos em execução";
  const imovel = imovelAtual();
  if (imovel) {
    const area = Number(imovel.area_ha ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const lugar = municipioAtual ? `${municipioAtual.nm_mun} (${municipioAtual.uf})` : imovel.municipio;
    return `Imóvel: ${imovel.cod_imovel ?? "sem código"} em ${lugar}, ${area} ha · ${nucleo}`;
  }
  return municipioAtual ? `${municipioAtual.nm_mun} (${municipioAtual.uf}) · ${nucleo}` : nucleo;
}

// Pagina de informacoes: todas as camadas ligadas, com numeros, grafico e lista. Ficam de
// fora as de moldura e as do imovel (limite, vegetacao, limites do CAR), que entram no
// quadro do imovel.
function camadasDasInformacoes() {
  return camadasNaOrdem()
    .filter((c) => {
      if (c.id === ID_BIVARIADO) return true;
      return !MOLDURA.has(c.id) && !ehDoImovel(c.id) && catalogo.has(c.id);
    })
    .map((camada) => ({ camada, modo: "completo" }));
}

function abrirDialogoPDF() {
  $("aviso-dialogo").hidden = true;
  $("fundo-dialogo").hidden = false;
}

function fecharDialogoPDF() {
  $("fundo-dialogo").hidden = true;
}

$("cancelar-pdf").addEventListener("click", fecharDialogoPDF);
$("fundo-dialogo").addEventListener("mousedown", (e) => { if (e.target.id === "fundo-dialogo") fecharDialogoPDF(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("fundo-dialogo").hidden) fecharDialogoPDF(); });
$("exportar").addEventListener("click", abrirDialogoPDF);

// Resumo de cada camada escolhida, calculado no banco para o recorte da tela. Um pedido por
// vez, para nao disputar o banco com os tiles; a camada que falha duas vezes vai para a
// folha com aviso.
async function buscarResumos(escolhas, aviso) {
  const respostas = [];
  for (const [i, { camada, modo }] of escolhas.entries()) {
    if (camada.id === ID_BIVARIADO) {
      aviso.textContent = "Montando as informações do mapa de dois eixos.";
      const resumo = bivariado?.qx ? resumoBivariado(feicoesBivariado(), bivariado) : null;
      respostas.push({ camada, modo, campos: {}, resumo });
      continue;
    }
    aviso.textContent = `Calculando as informações no banco: ${camada.titulo} (${i + 1} de ${escolhas.length}).`;
    const campos = RESUMO[camada.id] ?? {};
    const parametros = {
      camada: camada.id,
      nucleo: nucleoAtual,
      municipio: municipioAtual?.cd_mun ?? null,
      campo_classe: modo === "numeros" ? null : campos.classe ?? null,
      campo_nome: modo === "completo" ? campos.nome ?? null : null,
      imovel: imovelAtual()?.id ?? null,
    };
    let { data, error } = await supabase.rpc("resumo_camada", parametros);
    if (error) ({ data, error } = await supabase.rpc("resumo_camada", parametros));
    if (error) console.error(camada.id, error);
    respostas.push({ camada, modo, campos, resumo: error ? null : data });
  }
  return respostas;
}

$("dialogo-pdf").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formato = document.querySelector('input[name="formato-pdf"]:checked').value;
  const comInformacoes = $("informacoes-pdf").checked;
  const dpiPedido = Number($("dpi-pdf").value);
  const dpi = Number.isFinite(dpiPedido) ? Math.min(600, Math.max(72, Math.round(dpiPedido))) : 300;
  const escolhas = comInformacoes ? camadasDasInformacoes() : [];

  const botao = $("confirmar-pdf");
  const avisoDialogo = $("aviso-dialogo");
  botao.disabled = true;
  avisoDialogo.hidden = false;
  try {
    let resumos = [];
    if (escolhas.length) {
      resumos = await buscarResumos(escolhas, avisoDialogo);
    }
    avisoDialogo.textContent = formato === "png"
      ? `Desenhando a imagem em ${dpi} dpi. Leva alguns segundos.`
      : "Desenhando o mapa na folha. Leva alguns segundos.";
    await carregarContornosMunicipios(nucleoAtual);
    detalhePDF = true;
    recarregarTiles();
    await exportarPDF(mapa, {
      titulo: $("titulo-pdf").value.trim(),
      recorte: textoRecorte(),
      nucleoAtual,
      municipioAtual: municipioAtual?.cd_mun ?? null,
      contornos,
      contornosMunicipios: contornosMunicipios.get(nucleoAtual) ?? [],
      camadas: camadasNaOrdem(),
      fontesExtras: fontesDoImovel(),
      notaLegenda: notaDaImagem(),
      // No CAR o nome do municipio vem sem acento: vale o da malha do IBGE.
      imovel: imovelAtual() && {
        ...imovelAtual(), municipio: municipioAtual?.nm_mun ?? imovelAtual().municipio, chave: chaveDoLimite(),
      },
      comInformacoes,
      formato,
      dpi,
      catalogo,
      fundo,
      base: BASE_OFICIAL,
      resumos,
    });
    fecharDialogoPDF();
    $("aviso-pdf").hidden = false;
    $("aviso-pdf").textContent = formato === "png"
      ? "PNG salvo na pasta de downloads."
      : "PDF salvo na pasta de downloads.";
  } catch (erro) {
    console.error(erro);
    avisoDialogo.textContent = "Não foi possível gerar o arquivo. Veja o console do navegador.";
  } finally {
    botao.disabled = false;
    if (detalhePDF) {
      detalhePDF = false;
      recarregarTiles();
    }
  }
});

iniciar();
