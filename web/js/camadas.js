// Como cada camada aparece no mapa, na legenda e no PDF.
// A ordem da lista e a ordem de desenho: a primeira fica embaixo.
// Cores da colecao de mapas (Demandas/004) onde a colecao ja define a camada.
// contexto: camada sem campo de nucleo, que nao e filtrada quando se escolhe um nucleo.
// filtro: filtro padrao aplicado no mapa, em expressao do MapLibre.

import { CAMADAS_SELECAO } from "./selecao.js";

export const TEMAS = [
  ["limites", "Limites"],
  ["hidro", "Água e governança"],
  ["conservacao", "Conservação"],
  ["car", "CAR"],
  ["fundiario", "Fundiário"],
  ["povos", "Povos e comunidades"],
  ["pressao", "Pressão e fiscalização"],
  ["fogo", "Fogo"],
  ["fisico", "Meio físico e vegetação"],
  ["infra", "Infraestrutura"],
  ["selecao", "Seleção de municípios"],
];

const outro = "#9a9488";

function categorias(campo, pares, resto = outro) {
  const expr = ["match", ["to-string", ["get", campo]]];
  for (const [valor, cor] of pares) expr.push(valor, cor);
  expr.push(resto);
  return expr;
}

const PASSIVO = [["APP", "#2f6b8f"], ["RL", "#c1440e"], ["UR", "#5b4a8a"]];
const PRIORIDADE = [["Alta", "#eae4f0"], ["Muito Alta", "#c9bade"], ["Extremamente Alta", "#9b7fc0"]];
const COMITE = [
  ["Com cobrança", "#0f3d1c"],
  ["Com instrumentos da PNRH", "#1f5e2e"],
  ["Em funcionamento", "#4a7540"],
  ["Em processo de instalação", "#d9a13b"],
  ["Criado, mas não instalado", "#c1440e"],
];
const MODULO = [
  ["até 4 módulos fiscais", "#e7dfc9"],
  ["acima de 4 a menos de 10", "#c9b48a"],
  ["de 10 a 15", "#a07f4d"],
  ["acima de 15", "#6e4f24"],
];
const MODULO_EXPR = [
  "step", ["to-number", ["get", "mod_fiscal"], 0],
  MODULO[0][1], 4.0000001, MODULO[1][1], 10, MODULO[2][1], 15.0000001, MODULO[3][1],
];
const CNFP = [
  ["PROTECAO INTEGRAL", "#1f8d49"],
  ["USO SUSTENTAVEL", "#8fbf8c"],
  ["USO MILITAR", "#7d7a70"],
  ["SEM DESTINACAO", "#d9a13b"],
  ["OUTROS USOS", "#c9c3b5"],
];
const FASE_QUILOMBO = [
  ["RTID", "#e9a07a"], ["DECRETO", "#d06a3a"], ["CCDRU", "#c1440e"], ["TITULO PARCIAL", "#7c2b08"],
];
// Vigor da pastagem: as mesmas cores da colecao de mapas (Demandas/004).
const VIGOR_PASTAGEM = [["1", "#a61c00"], ["2", "#fdae61"], ["3", "#2d7bb6"]];
const ROTULO_VIGOR = { 1: "Vigor baixo", 2: "Vigor médio", 3: "Vigor alto" };
export const SITUACAO_CAR = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" };
const BRIGADA = [
  ["Prevfogo", "#c1440e"],
  ["ICMBio", "#1f8d49"],
  ["Brigada Voluntária", "#d9a13b"],
  ["CBM", "#2f6b8f"],
];
const RECORRENCIA = [
  "step", ["to-number", ["get", "media_anos"], -1],
  "#bdbdbd",
  0, "#ffffb2",
  0.25, "#fecc5c",
  0.41, "#fd8d3c",
  0.63, "#f03b20",
  1.07, "#bd0026",
];
const ANO_PRODES = [
  "interpolate", ["linear"], ["to-number", ["get", "year"], 2002],
  2002, "#f6d8a8", 2012, "#ec9a52", 2019, "#d6512a", 2025, "#8f1d10",
];

function poligono(cor, borda, opacidade = 0.6, larguraBorda = 0.6) {
  return {
    tipo: "fill",
    pintura: { "fill-color": cor, "fill-opacity": opacidade },
    contorno: { "line-color": borda, "line-width": larguraBorda },
  };
}
function linha(cor, largura = 1, tracejado = null) {
  const pintura = { "line-color": cor, "line-width": largura };
  if (tracejado) pintura["line-dasharray"] = tracejado;
  return { tipo: "line", pintura };
}
function ponto(cor, raio = 3.5) {
  return {
    tipo: "circle",
    pintura: {
      "circle-color": cor, "circle-radius": raio,
      "circle-stroke-color": "#ffffff", "circle-stroke-width": 0.8,
    },
  };
}

export const CAMADAS = [
  // Meio fisico e vegetacao, no fundo.
  { id: "pedologia_ibge_2021", titulo: "Pedologia", tema: "fisico",
    ...poligono("#e4d6bf", "#a8916b", 0.35, 0.3), legenda: [["Unidade de solo", "#e4d6bf"]],
    nota: "A base chegou só com a geometria, sem a classe." },
  { id: "geologia_ibge_2021", titulo: "Geologia", tema: "fisico",
    ...poligono("#e0d2e6", "#9a83a6", 0.35, 0.3), legenda: [["Unidade geológica", "#e0d2e6"]],
    nota: "A base chegou só com a geometria, sem a classe." },
  { id: "geomorfologia_ibge_2021", titulo: "Geomorfologia", tema: "fisico",
    ...poligono("#dfe3cf", "#8f9a73", 0.35, 0.3), legenda: [["Unidade geomorfológica", "#dfe3cf"]],
    nota: "A base chegou só com a geometria, sem a classe." },
  { id: "vegetacao_ibge_2026", titulo: "Vegetação pretérita", tema: "fisico",
    ...poligono("#cfe0c3", "#6f8f5d", 0.4, 0.3), legenda: [["Vegetação que existiria sem antropização", "#cfe0c3"]],
    titulo_popup: "legenda_1" },

  // Selecao de municipios: um mapa por criterio, valor bruto em classes (gerado por
  // _08_selecao_municipios.py). Fica embaixo dos temas de feicao.
  ...CAMADAS_SELECAO,

  // Fogo: media de anos queimados, 1985-2025, por municipio. Desligada na abertura.
  { id: "recorrencia_fogo", titulo: "Recorrência de fogo, 1985–2025", tema: "fogo",
    tipo: "fill",
    pintura: { "fill-color": RECORRENCIA, "fill-opacity": 0.85 },
    contorno: { "line-color": "#ffffff", "line-width": 0.6 },
    legenda: [
      ["Até 0,25 ano", "#ffffb2"],
      ["0,25 a 0,41 ano", "#fecc5c"],
      ["0,41 a 0,63 ano", "#fd8d3c"],
      ["0,63 a 1,07 ano", "#f03b20"],
      ["1,07 a 4,26 anos", "#bd0026"],
    ],
    titulo_popup: "nm_mun", rotulo: "nm_mun",
    nota: "A recorrência é o MapBiomas Fogo, coleção 5, de 1985 a 2025. A cor é a média de anos em que o hectare queimou." },

  // Agua e governanca.
  { id: "regioes_hidrograficas", titulo: "Regiões hidrográficas, ANA", tema: "hidro",
    ...linha("#3d6f93", 1.6, [4, 2]), legenda: [["Limite de região hidrográfica", "#3d6f93", "linha"]] },
  { id: "unidades_gestao_hidrica_ana_2014", titulo: "Unidades de gestão hídrica, ANA", tema: "hidro",
    ...poligono("#dbe9f1", "#6d93ab", 0.35, 0.6), legenda: [["Unidade estadual de gestão", "#dbe9f1"]],
    titulo_popup: "uhe_nm", rotulo: "uhe_nm" },
  { id: "ottobacia_n04_ana_bho6", titulo: "Ottobacias nível 4, ANA", tema: "hidro",
    ...linha("#5d87a6", 0.8), legenda: [["Limite de ottobacia", "#5d87a6", "linha"]] },
  { id: "bacias_otto_n02_nucleo_2", titulo: "Bacias do núcleo 2", tema: "hidro",
    ...poligono("#b8d4e6", "#2f6b8f", 0.35, 1), legenda: [["Bacia, nome do rio de maior extensão", "#b8d4e6"]],
    titulo_popup: "nome_bacia", rotulo: "nome_bacia" },
  { id: "comites_estaduais", titulo: "Comitês de bacia estaduais", tema: "hidro",
    tipo: "fill",
    pintura: { "fill-color": categorias("nivel", COMITE), "fill-opacity": 0.25 },
    contorno: { "line-color": categorias("nivel", COMITE), "line-width": 1.8 },
    legenda: COMITE, titulo_popup: "nmcbe", rotulo: "nmcbe" },
  { id: "comites_interestaduais", titulo: "Comitês de bacia interestaduais", tema: "hidro",
    tipo: "fill",
    pintura: { "fill-color": "#6a3d9a", "fill-opacity": 0.15 },
    contorno: { "line-color": "#6a3d9a", "line-width": 2, "line-dasharray": [5, 2] },
    legenda: [["Comitê interestadual", "#6a3d9a"]], titulo_popup: "nmcbf", rotulo: "nmcbf" },
  { id: "massa_dagua_bc250_2025", titulo: "Massas d'água, BC250", tema: "hidro",
    ...poligono("#8fc1e3", "#4f8db8", 0.9, 0.4), legenda: [["Represa, açude, lago e lagoa", "#8fc1e3"]] },
  { id: "drenagem_bc250_2025", titulo: "Drenagem, BC250", tema: "hidro",
    ...linha("#4f8db8", 0.9), legenda: [["Rio com nome", "#4f8db8", "linha"]], titulo_popup: "nome", rotulo: "nome",
    filtro: ["all", ["has", "nome"], ["!=", ["get", "nome"], ""]],
    nota: "Filtro padrão: só os trechos com nome. Na vista dos seis núcleos use Rios principais." },
  { id: "rios_principais", titulo: "Rios principais", tema: "hidro",
    ...linha("#1a5276", 2), legenda: [["Curso conectado, 100 km ou mais", "#1a5276", "linha"]],
    titulo_popup: "nome", rotulo: "nome",
    nota: "Mesmo nome, trechos que se tocam, 100 km ou mais somados nos seis núcleos. Demanda 026." },

  // Conservacao.
  { id: "areas_prioritarias_cerrado_pantanal_2018", titulo: "Áreas prioritárias", tema: "conservacao",
    tipo: "fill",
    pintura: { "fill-color": categorias("import_bio", PRIORIDADE), "fill-opacity": 0.75 },
    contorno: { "line-color": "#8d80ab", "line-width": 0.5 },
    legenda: PRIORIDADE.map(([r, c]) => [`Importância ${r.toLowerCase()}`, c]), titulo_popup: "nome" },
  { id: "areas_prioritarias_caatinga_2018", titulo: "Áreas prioritárias, Caatinga", tema: "conservacao",
    tipo: "fill",
    pintura: { "fill-color": categorias("import_bio", PRIORIDADE), "fill-opacity": 0.75 },
    contorno: { "line-color": "#8d80ab", "line-width": 0.5 },
    legenda: PRIORIDADE.map(([r, c]) => [`Importância ${r.toLowerCase()}`, c]), titulo_popup: "nome_area" },
  { id: "reservas_biosfera_mma", titulo: "Reservas da biosfera", tema: "conservacao",
    ...poligono("#f0e6b8", "#a89236", 0.45, 1), legenda: [["Reserva da biosfera", "#f0e6b8"]],
    nota: "O arquivo não traz o nome da reserva." },
  { id: "pan_areas_estrategicas_icmbio_2024_05", titulo: "PAN, áreas estratégicas", tema: "conservacao",
    ...poligono("#c7b3e0", "#6b4b94", 0.6, 0.6), legenda: [["Área estratégica de PAN", "#c7b3e0"]],
    titulo_popup: "nmarea", rotulo: "nmarea" },
  { id: "florestas_publicas_cnfp_2024_ret20250717", titulo: "Florestas públicas, CNFP", tema: "conservacao",
    tipo: "fill",
    pintura: { "fill-color": categorias("protecao", CNFP), "fill-opacity": 0.55 },
    contorno: { "line-color": "#4a4740", "line-width": 0.4 },
    legenda: CNFP.map(([r, c]) => [r.charAt(0) + r.slice(1).toLowerCase(), c]), titulo_popup: "nome" },
  { id: "unidades_conservacao_cnuc_2026_09", titulo: "Unidades de conservação, CNUC", tema: "conservacao",
    tipo: "fill",
    pintura: {
      "fill-color": [
        "case",
        ["==", ["get", "categoria"], "Reserva Particular do Patrimônio Natural"], "#c1440e",
        ["==", ["get", "grupo"], "Proteção Integral"], "#1f8d49",
        "#8fbf8c",
      ],
      "fill-opacity": 0.7,
    },
    contorno: { "line-color": "#3f6b3a", "line-width": 0.6 },
    legenda: [["Proteção integral", "#1f8d49"], ["Uso sustentável", "#8fbf8c"], ["RPPN", "#c1440e"]],
    titulo_popup: "nome_uc", rotulo: "nome_uc" },
  { id: "municipios_prioritarios_cerrado", titulo: "Municípios prioritários do Cerrado, MMA", tema: "conservacao",
    ...poligono("#f3c9b3", "#c1440e", 0.35, 1.2), legenda: [["Município prioritário", "#f3c9b3"]],
    titulo_popup: "nm_municip", rotulo: "nm_municip" },

  // Fundiario.
  { id: "sigef_publico", titulo: "SIGEF público", tema: "fundiario",
    ...poligono("#d9e4ec", "#6d8aa0", 0.5, 0.4), legenda: [["Imóvel público certificado", "#d9e4ec"]] },
  { id: "snci_publico", titulo: "SNCI público", tema: "fundiario",
    ...poligono("#d9e4ec", "#6d8aa0", 0.5, 0.4), legenda: [["Imóvel público, certificação antiga", "#d9e4ec"]] },
  { id: "sigef_privado", titulo: "SIGEF privado", tema: "fundiario",
    ...poligono("#efe7d3", "#9c8c66", 0.45, 0.3), legenda: [["Imóvel privado certificado", "#efe7d3"]] },
  { id: "snci_privado", titulo: "SNCI privado", tema: "fundiario",
    ...poligono("#efe7d3", "#9c8c66", 0.45, 0.3), legenda: [["Imóvel privado, certificação antiga", "#efe7d3"]] },
  { id: "assentamentos_federais", titulo: "Assentamentos federais", tema: "fundiario",
    ...poligono("#2f6b8f", "#143044", 0.45, 0.8), legenda: [["Assentamento federal", "#2f6b8f"]],
    titulo_popup: "nome_proje", rotulo: "nome_proje" },
  { id: "assentamentos_reconhecidos", titulo: "Assentamentos reconhecidos", tema: "fundiario",
    ...poligono("#6f9fbd", "#143044", 0.45, 0.8), legenda: [["Assentamento reconhecido", "#6f9fbd"]],
    titulo_popup: "nome_proje", rotulo: "nome_proje" },

  // CAR, outubro de 2026 (sem os imoveis cancelados), e o passivo de junho. De baixo para
  // cima: vegetacao nativa, imovel, reserva legal, APP, uso restrito e passivo.
  { id: "car_vegetacao_nativa_2026_10", titulo: "Vegetação nativa declarada no CAR", tema: "car",
    ...poligono("#9cc68a", "#5e8f4c", 0.45, 0.4), legenda: [["Remanescente de vegetação nativa", "#9cc68a"]] },
  { id: "car_imovel_2026_10", titulo: "Imóveis do CAR, outubro de 2026", tema: "car",
    tipo: "fill",
    pintura: { "fill-color": MODULO_EXPR, "fill-opacity": 0.55 },
    contorno: { "line-color": "#6e5a3a", "line-width": 0.3 },
    legenda: MODULO },
  { id: "car_reserva_legal_2026_10", titulo: "Reserva legal declarada no CAR", tema: "car",
    ...poligono("#2e7d32", "#1b5e20", 0.35, 0.6), legenda: [["Reserva legal", "#2e7d32"]] },
  { id: "car_app_2026_10", titulo: "APP declarada no CAR", tema: "car",
    ...poligono("#4a90c2", "#2c6a96", 0.45, 0.5), legenda: [["Área de preservação permanente", "#4a90c2"]] },
  { id: "car_uso_restrito_2026_10", titulo: "Uso restrito declarado no CAR", tema: "car",
    ...poligono("#b39ddb", "#7e57c2", 0.5, 0.5), legenda: [["Área de uso restrito", "#b39ddb"]] },
  { id: "car_passivo_2026_06", titulo: "Passivo do CAR, junho de 2026", tema: "car",
    tipo: "fill",
    pintura: { "fill-color": categorias("classe", PASSIVO), "fill-opacity": 0.85 },
    contorno: { "line-color": categorias("classe", PASSIVO), "line-width": 0.5 },
    legenda: [["APP sem vegetação", PASSIVO[0][1]], ["Reserva legal sem vegetação", PASSIVO[1][1]], ["Uso restrito sem vegetação", PASSIVO[2][1]]],
    titulo_popup: "classe" },

  // Povos e comunidades.
  { id: "terras_indigenas", titulo: "Terras indígenas", tema: "povos",
    ...poligono("#8a5a00", "#5a3b00", 0.6, 1), legenda: [["Terra indígena", "#8a5a00"]],
    titulo_popup: "terrai_nom", rotulo: "terrai_nom" },
  { id: "quilombolas", titulo: "Territórios quilombolas", tema: "povos",
    tipo: "fill",
    pintura: { "fill-color": categorias("fase", FASE_QUILOMBO), "fill-opacity": 0.75 },
    contorno: { "line-color": "#7c2b08", "line-width": 0.8 },
    legenda: FASE_QUILOMBO.map(([r, c]) => [r === "TITULO PARCIAL" ? "Título parcial" : r, c]),
    titulo_popup: "nm_comunid", rotulo: "nm_comunid" },
  { id: "sitios_arqueologicos", titulo: "Sítios arqueológicos, IPHAN", tema: "povos",
    ...ponto("#8c3b2a", 4), legenda: [["Sítio arqueológico", "#8c3b2a", "ponto"]],
    titulo_popup: "identifica",
    nota: "SICG/IPHAN, 18/11/2026. Só os sítios dentro dos seis núcleos." },

  // Pressao e fiscalizacao.
  // PRODES: Cerrado, Caatinga e Pantanal juntos em duas camadas (sql/26).
  { id: "prodes_acumulado", titulo: "PRODES, desmatado até 2000", tema: "pressao",
    ...poligono("#e8cfb6", "#b38b63", 0.55, 0.2), legenda: [["Desmatamento acumulado até 2000", "#e8cfb6"]],
    nota: "Cerrado, Caatinga e Pantanal." },
  { id: "prodes_anual", titulo: "PRODES, desmatamento anual", tema: "pressao",
    tipo: "fill", pintura: { "fill-color": ANO_PRODES, "fill-opacity": 0.85 },
    contorno: { "line-color": ANO_PRODES, "line-width": 0.5 },
    legenda: [["2002", "#f6d8a8"], ["2012", "#ec9a52"], ["2019", "#d6512a"], ["2025", "#8f1d10"]],
    titulo_popup: "year", nota: "Cerrado, Caatinga e Pantanal." },
  { id: "pastagem_vigor_lapig_2024", titulo: "Pastagem por vigor, LAPIG 2024", tema: "pressao",
    tipo: "fill", zoomMinimo: 7,
    pintura: { "fill-color": categorias("cls_vigor", VIGOR_PASTAGEM), "fill-opacity": 0.75 },
    contorno: { "line-color": categorias("cls_vigor", VIGOR_PASTAGEM), "line-width": 0.5 },
    legenda: VIGOR_PASTAGEM.map(([v, c]) => [ROTULO_VIGOR[v], c]), titulo_popup: "vigor",
    nota: "Só o bioma Cerrado. Vigor baixo indica degradação severa." },
  { id: "asv_sinaflor", titulo: "Autorizações de supressão, Sinaflor", tema: "pressao",
    ...poligono("#f2b36b", "#a8621a", 0.6, 0.6), legenda: [["Supressão autorizada", "#f2b36b"]],
    titulo_popup: "status_aut" },
  { id: "embargos_ibama", titulo: "Embargos, Ibama", tema: "pressao",
    ...poligono("#e3342f", "#8f1d10", 0.6, 0.8), legenda: [["Área embargada pelo Ibama", "#e3342f"]] },
  { id: "embargos_icmbio_2026_10", titulo: "Embargos, ICMBio", tema: "pressao",
    ...poligono("#b51d6a", "#6b0f3d", 0.6, 0.8), legenda: [["Área embargada pelo ICMBio", "#b51d6a"]],
    titulo_popup: "nome_uc" },
  { id: "autos_infracao_ibama", titulo: "Autos de infração, Ibama", tema: "pressao",
    ...ponto("#e3342f"), legenda: [["Auto de infração do Ibama", "#e3342f", "ponto"]] },
  { id: "autos_infracao_icmbio_2026_10", titulo: "Autos de infração, ICMBio", tema: "pressao",
    ...ponto("#b51d6a"), legenda: [["Auto de infração do ICMBio", "#b51d6a", "ponto"]],
    titulo_popup: "tipo_infra" },

  // Infraestrutura.
  { id: "areas_urbanizadas_ibge_2022_ed2026_08", titulo: "Áreas urbanizadas, IBGE", tema: "infra",
    ...poligono("#b8b2a7", "#7d776c", 0.7, 0.3), legenda: [["Área urbanizada", "#b8b2a7"]], titulo_popup: "tipo" },
  { id: "rodovias_dnit_snv_2026_01", titulo: "Rodovias, DNIT", tema: "infra",
    tipo: "line",
    pintura: {
      "line-color": categorias("ds_superfi", [["PAV", "#d1495b"], ["PLA", "#e8a33d"], ["N_PAV", "#a8957a"]]),
      "line-width": 1.4,
    },
    legenda: [["Pavimentada", "#d1495b", "linha"], ["Em pavimentação ou planejada", "#e8a33d", "linha"], ["Não pavimentada", "#a8957a", "linha"]],
    titulo_popup: "vl_br" },
  { id: "ferrovias_bc250_2025", titulo: "Ferrovias, BC250", tema: "infra",
    ...linha("#3a3632", 1.4, [2, 1]), legenda: [["Ferrovia", "#3a3632", "linha"]], titulo_popup: "nome" },

  { id: "brigadas_ponto", titulo: "Brigadas", tema: "fogo",
    tipo: "circle",
    pintura: {
      "circle-color": categorias("instituicao", BRIGADA),
      "circle-radius": 5,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1,
    },
    legenda: [
      ["Prevfogo", "#c1440e", "ponto"],
      ["ICMBio", "#1f8d49", "ponto"],
      ["Brigada voluntária", "#d9a13b", "ponto"],
      ["Corpo de bombeiros", "#2f6b8f", "ponto"],
    ],
    titulo_popup: "base",
    nota: "PAMGIA/Ibama, 18/11/2026. Ponto da base dentro dos seis núcleos." },

  // Limites, por cima de tudo.
  { id: "biomas_ibge_2025", titulo: "Biomas, IBGE", tema: "limites", contexto: true,
    ...linha("#6f6a60", 1.2, [6, 3]), legenda: [["Limite de bioma", "#6f6a60", "linha"]], titulo_popup: "nm_bioma" },
  { id: "matopiba", titulo: "Matopiba, Embrapa", tema: "limites",
    ...linha("#a8621a", 1.6, [2, 2]), legenda: [["Limite do Matopiba", "#a8621a", "linha"]] },
  { id: "municipios_malha_2025", titulo: "Municípios, IBGE 2025", tema: "limites",
    ligada: true, tipo: "fill",
    pintura: { "fill-color": "#ffffff", "fill-opacity": 0 },
    contorno: { "line-color": "#9c937f", "line-width": 0.6 },
    legenda: [["Limite municipal", "#9c937f", "linha"]], titulo_popup: "nm_mun", rotulo: "nm_mun" },
  { id: "nucleos_malha_2025", titulo: "Núcleos do projeto", tema: "limites",
    ligada: true, tipo: "fill", preenchimentoEmbaixo: true,
    pintura: { "fill-color": "#d5e4cd", "fill-opacity": 0 },
    contorno: { "line-color": "#2f5e2a", "line-width": 3, "line-opacity": 1 },
    legenda: [["Limite do núcleo", "#2f5e2a", "linha"]],
    titulo_popup: "nome_nucleo", rotulo: "nome_nucleo",
    rotuloSobrepor: true, rotuloTamanho: 13, rotuloNegrito: true, rotuloCor: "#1f5c28" },
  { id: "limite_estadual_malha_2025", titulo: "Limite estadual", tema: "limites",
    ligada: true, contexto: true, ...linha("#2d2823", 1.3), legenda: [["Limite estadual", "#2d2823", "linha"]],
    titulo_popup: "nm_uf", rotulo: "sigla_uf", rotuloExterno: "rotulos_uf" },
  { id: "sedes_municipais_bc250_2025", titulo: "Sedes municipais", tema: "limites",
    ...ponto("#2b2b2b", 3), legenda: [["Sede municipal", "#2b2b2b", "ponto"]], titulo_popup: "nome",
    rotulo: "nome" },
];

// Pagina de informacoes do PDF: o campo que separa as classes no grafico e o campo que da
// o nome na lista dos maiores. Camada sem entrada aqui sai so com os totais.
// Nao ha nome de pessoa, CPF, CNPJ ou codigo de imovel: esses campos nem sobem para o banco.
export const RESUMO = {
  unidades_conservacao_cnuc_2026_09: { classe: "categoria", nome: "nome_uc" },
  areas_prioritarias_cerrado_pantanal_2018: { classe: "import_bio", nome: "nome" },
  areas_prioritarias_caatinga_2018: { classe: "import_bio", nome: "nome_area" },
  pan_areas_estrategicas_icmbio_2024_05: { classe: "nomepan", nome: "nmarea" },
  florestas_publicas_cnfp_2024_ret20250717: { classe: "protecao", nome: "nome" },
  municipios_prioritarios_cerrado: { nome: "nm_municip" },
  comites_estaduais: { classe: "nivel", nome: "nmcbe" },
  comites_interestaduais: { nome: "nmcbf" },
  unidades_gestao_hidrica_ana_2014: { nome: "uhe_nm" },
  bacias_otto_n02_nucleo_2: { nome: "nome_bacia" },
  massa_dagua_bc250_2025: { classe: "tipomassad", nome: "nome" },
  drenagem_bc250_2025: { nome: "nome" },
  car_imovel_2026_10: { classe: "mod_fiscal" },
  car_app_2026_10: { classe: "ind_status" },
  car_reserva_legal_2026_10: { classe: "ind_status" },
  car_uso_restrito_2026_10: { classe: "ind_status" },
  car_vegetacao_nativa_2026_10: { classe: "ind_status" },
  car_passivo_2026_06: { classe: "classe" },
  assentamentos_federais: { classe: "fase", nome: "nome_proje" },
  assentamentos_reconhecidos: { nome: "nome_proje" },
  terras_indigenas: { classe: "fase_ti", nome: "terrai_nom" },
  quilombolas: { classe: "fase", nome: "nm_comunid" },
  prodes_anual: { classe: "year" },
  prodes_acumulado: { classe: "bioma" },
  pastagem_vigor_lapig_2024: { classe: "cls_vigor" },
  asv_sinaflor: { classe: "tipo_ativi" },
  embargos_ibama: { classe: "des_tipo_b" },
  embargos_icmbio_2026_10: { nome: "nome_uc" },
  autos_infracao_ibama: { classe: "tipo_infracao" },
  autos_infracao_icmbio_2026_10: { classe: "tipo_infra" },
  areas_urbanizadas_ibge_2022_ed2026_08: { classe: "tipo" },
  rodovias_dnit_snv_2026_01: { classe: "ds_superfi", nome: "vl_br" },
  ferrovias_bc250_2025: { nome: "nome" },
  vegetacao_ibge_2026: { classe: "legenda_1" },
  sedes_municipais_bc250_2025: { nome: "nome" },
  recorrencia_fogo: { nome: "nm_mun" },
  brigadas_ponto: { classe: "instituicao", nome: "base" },
  municipios_malha_2025: { nome: "nm_mun" },
  nucleos_malha_2025: { nome: "nome_nucleo" },
  biomas_ibge_2025: { classe: "nm_bioma" },
  limite_estadual_malha_2025: { classe: "sigla_uf" },
};

// Consulta (clique no mapa): os campos que aparecem, na ordem, com nome legivel.
// Terceiro item: "n" formata numero (1.234,5); sem ele o valor sai como esta (ano, codigo).
// Camada fora desta lista mostra so a area ou extensao no nucleo. Numero de processo, de
// auto, de TAD e nome de propriedade nao entram.
const HA = ["ha_no_nucleo", "Área no núcleo (ha)", "n"];
const KM = ["km_no_nucleo", "Extensão no núcleo (km)", "n"];
export const CAMPOS_POPUP = {
  pedologia_ibge_2021: [HA],
  geologia_ibge_2021: [HA],
  geomorfologia_ibge_2021: [HA],
  vegetacao_ibge_2026: [["legenda_1", "Formação"], ["legenda_2", "Fisionomia"], ["nm_uveg", "Unidade de vegetação"],
    ["nm_uantr", "Uso antrópico"], HA],
  regioes_hidrograficas: [["nome_nucleo", "Núcleo"]],
  unidades_gestao_hidrica_ana_2014: [["uhe_nm", "Unidade de gestão"], ["uhe_nm_rhi", "Região hidrográfica"],
    ["uhe_fonte", "Fonte"], HA],
  ottobacia_n04_ana_bho6: [["wts_cd_pfafstetterbasin", "Código Pfafstetter"], ["wts_gm_area", "Área (km²)", "n"], HA],
  bacias_otto_n02_nucleo_2: [["nome_bacia", "Bacia (rio de maior extensão)"], ["area_ha", "Área (ha)", "n"]],
  comites_estaduais: [["nmcbe", "Comitê"], ["sguf", "UF"], ["nivel", "Situação"], ["nmrhi", "Região hidrográfica"],
    ["areakm2", "Área (km²)", "n"], ["anoref", "Ano de referência"]],
  comites_interestaduais: [["nmcbf", "Comitê"], ["arkm2", "Área (km²)", "n"], ["poptot", "População", "n"]],
  massa_dagua_bc250_2025: [["nome", "Nome"], ["tipomassad", "Tipo"], ["regime", "Regime"], ["artificial", "Artificial"], HA],
  drenagem_bc250_2025: [["nome", "Rio"], ["regime", "Regime"], ["navegavel", "Navegável"], KM],
  rios_principais: [["nome", "Rio"], ["nome_nucleo", "Núcleo"], KM],
  areas_prioritarias_cerrado_pantanal_2018: [["nome", "Área prioritária"], ["cod_area", "Código"],
    ["import_bio", "Importância biológica"], ["prior_acao", "Prioridade de ação"], ["acao1", "Ação principal"],
    ["area_ha", "Área total (ha)", "n"], HA],
  areas_prioritarias_caatinga_2018: [["nome_area", "Área prioritária"], ["cod_area", "Código"],
    ["import_bio", "Importância biológica"], ["prior_acao", "Prioridade de ação"], ["acao_princ", "Ação principal"],
    ["area_ha", "Área total (ha)", "n"], HA],
  reservas_biosfera_mma: [HA],
  pan_areas_estrategicas_icmbio_2024_05: [["pan", "PAN"], ["nmarea", "Área estratégica"], ["grupotax", "Grupos taxonômicos"],
    ["alvocons", "Espécies-alvo"], ["situacao", "Situação"], ["datafim", "Vigente até"], HA],
  florestas_publicas_cnfp_2024_ret20250717: [["nome", "Nome"], ["protecao", "Destinação"], ["categoria", "Categoria"],
    ["governo", "Esfera"], ["orgao", "Órgão"], ["estagio", "Estágio"], ["area_ha", "Área (ha)", "n"]],
  unidades_conservacao_cnuc_2026_09: [["nome_uc", "Unidade"], ["categoria", "Categoria"], ["grupo", "Grupo"],
    ["esfera", "Esfera"], ["org_gestor", "Órgão gestor"], ["cria_ano", "Criação"], ["pl_manejo", "Plano de manejo"],
    ["ha_total", "Área total (ha)", "n"], HA],
  municipios_prioritarios_cerrado: [["nm_municip", "Município"], ["nm_uf", "Estado"],
    ["desm_cer_k", "Desmatamento no Cerrado (km²)", "n"]],
  sigef_publico: [["gleba_publ", "Gleba"], ["status", "Status"], ["situacao_i", "Registro"], ["data_aprov", "Aprovação"], HA],
  sigef_privado: [["status", "Status"], ["situacao_i", "Registro"], ["data_aprov", "Aprovação"], HA],
  snci_publico: [["gleba_publ", "Gleba"], ["data_certi", "Certificação"], ["qtd_area_p", "Área (ha)", "n"]],
  snci_privado: [["data_certi", "Certificação"], ["qtd_area_p", "Área (ha)", "n"]],
  car_app_2026_10: [["ind_status", "Situação do imóvel"], ["des_condic", "Condição"],
    ["num_area", "Área declarada (ha)", "n"], ["ha_no_nucleo", "Área (ha)", "n"]],
  car_reserva_legal_2026_10: [["ind_status", "Situação do imóvel"], ["des_condic", "Condição"],
    ["num_area", "Área declarada (ha)", "n"], ["ha_no_nucleo", "Área (ha)", "n"]],
  car_uso_restrito_2026_10: [["ind_status", "Situação do imóvel"], ["des_condic", "Condição"],
    ["num_area", "Área declarada (ha)", "n"], ["ha_no_nucleo", "Área (ha)", "n"]],
  car_vegetacao_nativa_2026_10: [["ind_status", "Situação do imóvel"], ["des_condic", "Condição"],
    ["num_area", "Área declarada (ha)", "n"], ["ha_no_nucleo", "Área (ha)", "n"]],
  car_imovel_2026_10: [["cod_imovel", "Código do imóvel"], ["ind_tipo", "Tipo"], ["ind_status", "Situação"],
    ["des_condic", "Condição"], ["mod_fiscal", "Módulos fiscais", "n"], ["num_area", "Área declarada (ha)", "n"],
    ["dat_atuali", "Atualização"]],
  car_passivo_2026_06: [["classe", "Passivo"], ["nom_munic", "Município"], ["bioma", "Bioma"], ["ha_no_nucleo", "Área (ha)", "n"]],
  assentamentos_federais: [["nome_proje", "Projeto"], ["municipio", "Município"], ["fase", "Fase"],
    ["num_famili", "Famílias", "n"], ["capacidade", "Capacidade (famílias)", "n"], ["data_de_cr", "Criação"],
    ["forma_obte", "Obtenção"], ["area_hecta", "Área (ha)", "n"]],
  assentamentos_reconhecidos: [["nome_proje", "Projeto"], ["municipio", "Município"], ["fase", "Fase"],
    ["num_famili", "Famílias", "n"], ["capacidade", "Capacidade (famílias)", "n"], ["data_de_cr", "Criação"],
    ["forma_obte", "Obtenção"], ["area_hecta", "Área (ha)", "n"]],
  terras_indigenas: [["terrai_nom", "Terra indígena"], ["etnia_nome", "Etnia"], ["fase_ti", "Fase"],
    ["modalidade", "Modalidade"], ["municipio_", "Município"], ["superficie", "Superfície (ha)", "n"]],
  quilombolas: [["nm_comunid", "Comunidade"], ["nm_municip", "Município"], ["fase", "Fase"], ["esfera", "Esfera"],
    ["nr_familia", "Famílias", "n"], ["nr_area_ha", "Área (ha)", "n"]],
  sitios_arqueologicos: [["identifica", "Sítio"], ["ds_classif", "Classificação"], ["nm_mun", "Município"],
    ["sigla_uf", "UF"], ["nome_nucleo", "Núcleo"], ["co_iphan", "Código IPHAN"]],
  prodes_acumulado: [["class_name", "Classe"], ["bioma", "Bioma"], ["ha_no_nucleo", "Área (ha)", "n"]],
  prodes_anual: [["year", "Ano"], ["bioma", "Bioma"], ["image_date", "Data da imagem"], ["ha_no_nucleo", "Área (ha)", "n"]],
  pastagem_vigor_lapig_2024: [["vigor", "Vigor"], ["ha_no_nucleo", "Área (ha)", "n"]],
  asv_sinaflor: [["status_aut", "Situação"], ["tipo_ativi", "Atividade"], ["nm_orgao", "Órgão"], ["municipio", "Município"],
    ["dt_valid_i", "Válida de"], ["dt_valid_f", "Válida até"], ["area_pamgi", "Área (ha)", "n"]],
  embargos_ibama: [["des_infrac", "Infração"], ["dat_embarg", "Data do embargo"], ["municipio", "Município"],
    ["des_tipo_b", "Bioma"], ["qtd_area_e", "Área embargada (ha)", "n"], ["unid_contr", "Unidade"]],
  embargos_icmbio_2026_10: [["desc_infra", "Infração"], ["tipo_infra", "Tipo"], ["nome_uc", "Unidade de conservação"],
    ["data", "Data"], ["julgamento", "Julgamento"], ["area", "Área"]],
  autos_infracao_ibama: [["tipo_infracao", "Tipo"], ["des_infracao", "Infração"], ["tipo_auto", "Sanção"],
    ["gravidade_infracao", "Gravidade"], ["val_auto_infracao", "Valor (R$)", "n"], ["dat_hora_auto_infracao", "Data"],
    ["municipio", "Município"], ["ds_biomas_atingidos", "Bioma"]],
  autos_infracao_icmbio_2026_10: [["tipo_infra", "Tipo"], ["desc_ai", "Descrição"], ["tipo", "Sanção"],
    ["valor_mult", "Valor (R$)", "n"], ["nome_uc", "Unidade de conservação"], ["data", "Data"]],
  areas_urbanizadas_ibge_2022_ed2026_08: [["tipo", "Tipo"], ["densidade", "Densidade"], ["area_ha", "Área (ha)", "n"]],
  rodovias_dnit_snv_2026_01: [["vl_br", "BR"], ["ds_superfi", "Superfície"], ["ds_legenda", "Pista"],
    ["ds_jurisdi", "Jurisdição"], ["ds_local_i", "Início"], ["ds_local_f", "Fim"], ["vl_extensa", "Extensão (km)", "n"]],
  ferrovias_bc250_2025: [["nome", "Ferrovia"], ["codtrechof", "Código"], ["bitola", "Bitola"],
    ["concession", "Concessionária"], KM],
  biomas_ibge_2025: [["nm_bioma", "Bioma"]],
  matopiba: [HA],
  municipios_malha_2025: [["nm_mun", "Município"], ["sigla_uf", "UF"], ["cd_mun", "Código IBGE"],
    ["nome_nucleo", "Núcleo"], ["area_ha", "Área (ha)", "n"]],
  nucleos_malha_2025: [["nome_nucleo", "Núcleo"], ["nucleo", "Número"], ["municipios", "Municípios", "n"],
    ["area_ha", "Área (ha)", "n"]],
  limite_estadual_malha_2025: [["nm_uf", "Estado"], ["sigla_uf", "UF"], ["area_ha", "Área (ha)", "n"]],
  sedes_municipais_bc250_2025: [["nome", "Sede municipal"]],
  recorrencia_fogo: [["nm_mun", "Município"], ["sigla_uf", "UF"], ["nome_nucleo", "Núcleo"],
    ["media_anos", "Média de anos queimados, 1985–2025", "n"],
    ["pct_queimou", "Queimou ao menos uma vez (% do município)", "n"]],
  brigadas_ponto: [["base", "Base"], ["instituicao", "Instituição"], ["nm_mun", "Município"],
    ["sigla_uf", "UF"], ["nome_nucleo", "Núcleo"]],
};

// Valores em codigo traduzidos na consulta.
export const VALOR_POPUP = {
  ind_status: { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" },
  ind_tipo: { IRU: "Imóvel rural", AST: "Assentamento", PCT: "Povos e comunidades tradicionais" },
  classe: { APP: "APP sem vegetação", RL: "Reserva legal sem vegetação", UR: "Uso restrito sem vegetação" },
  ds_superfi: { PAV: "Pavimentada", PLA: "Em pavimentação ou planejada", N_PAV: "Não pavimentada", DUP: "Duplicada" },
  instituicao: { CBM: "Corpo de bombeiros", "Brigada Voluntária": "Brigada voluntária" },
  class_name: { d2000: "Desmatado até 2000", d1985: "Desmatado até 1985", d1990: "Desmatado até 1990",
    d1992: "Desmatado até 1992", d1994: "Desmatado até 1994", d1995: "Desmatado até 1995",
    d1999: "Desmatado até 1999", d2022: "Desmatado em 2022" },
};

// Rotulo legivel para classes que no banco sao codigo.
export const ROTULO_CLASSE = {
  car_passivo_2026_06: { APP: "APP sem vegetação", RL: "Reserva legal sem vegetação", UR: "Uso restrito sem vegetação" },
  rodovias_dnit_snv_2026_01: { PAV: "Pavimentada", PLA: "Em pavimentação ou planejada", N_PAV: "Não pavimentada" },
  pastagem_vigor_lapig_2024: ROTULO_VIGOR,
  brigadas_ponto: { CBM: "Corpo de bombeiros", "Brigada Voluntária": "Brigada voluntária" },
  car_app_2026_10: SITUACAO_CAR,
  car_reserva_legal_2026_10: SITUACAO_CAR,
  car_uso_restrito_2026_10: SITUACAO_CAR,
  car_vegetacao_nativa_2026_10: SITUACAO_CAR,
};
