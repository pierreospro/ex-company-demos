/**
 * sources.js — accès aux données publiques réelles, sans clé, sans backend.
 *
 *  1. API Recherche d'entreprises (recherche-entreprises.api.gouv.fr) — INSEE/RNE,
 *     licence Etalab 2.0. CORS ouvert (`access-control-allow-origin: *`), vérifié le 07/12/2026.
 *  2. API Adresse (api-adresse.data.gouv.fr — BAN) — contrôle NAP du géocodage.
 *
 * Si le réseau échoue (visiteur hors ligne, API en panne), on retombe sur
 * data/snapshot.json : un instantané RÉEL capturé le 07/12/2026. La provenance
 * est renvoyée à l'appelant et affichée dans l'interface — jamais masquée.
 */

const API = 'https://recherche-entreprises.api.gouv.fr/search';
const BAN = 'https://api-adresse.data.gouv.fr/search/';

async function getJSON(url, { timeoutMs = 9000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                       */
/* ------------------------------------------------------------------ */

/** Libellés INSEE des tranches d'effectif salarié (code API -> texte lisible). */
export const EFFECTIF_LABELS = {
  NN: 'non renseigné', '00': '0 salarié', '01': '1 à 2 salariés', '02': '3 à 5 salariés',
  '03': '6 à 9 salariés', '11': '10 à 19 salariés', '12': '20 à 49 salariés',
  '21': '50 à 99 salariés', '22': '100 à 199 salariés', '31': '200 à 249 salariés',
  '32': '250 à 499 salariés', '41': '500 à 999 salariés', '42': '1 000 à 1 999 salariés',
  '51': '2 000 à 4 999 salariés', '52': '5 000 à 9 999 salariés', '53': '10 000 salariés et plus',
};

export function normalizeBusiness(raw, opts = {}) {
  if (!raw) throw new Error('aucun résultat');
  const s = raw.siege || {};
  // L'API renvoie l'unité légale avec SON siège ; quand la recherche a été bornée à une
  // commune, l'établissement présent dans cette commune est plus juste que le siège
  // (ex. « boulangerie Rouen » : siège à Marcq-en-Barœul, établissement à Rouen).
  const match = opts.insee
    ? (raw.matching_etablissements || []).find((e) => String(e.commune) === String(opts.insee))
    : null;
  const place = match || s;
  const adresse = place.adresse || s.adresse || '';
  const street = [place.numero_voie, place.type_voie, place.libelle_voie].filter(Boolean).join(' ').trim() || adresse;
  const regionCode = s.region;
  return {
    siren: raw.siren || '',
    siret: place.siret || s.siret || '',
    name: cleanName((place.nom_commercial) || raw.nom_complet || ''),
    legalName: cleanName(raw.nom_complet || ''),
    naf: raw.activite_principale || s.activite_principale || '',
    naf25: raw.activite_principale_naf25 || '',
    address: adresse,
    street,
    postcode: place.code_postal || '',
    city: titleCity(place.libelle_commune || ''),
    insee: place.commune || '',
    dept: s.departement || '',
    region: regionCode || '',
    lat: place.latitude || '',
    lon: place.longitude || '',
    creation: raw.date_creation || place.date_creation || s.date_creation || '',
    etat: raw.etat_administratif || s.etat_administratif || 'A',
    effectif: raw.tranche_effectif_salarie || s.tranche_effectif_salarie || '',
    effectifLabel: EFFECTIF_LABELS[raw.tranche_effectif_salarie || s.tranche_effectif_salarie] || 'non renseigné',
    category: raw.categorie_entreprise || '',
    etabCount: raw.nombre_etablissements_ouverts ?? null,
    opposition: raw.opposition_diffusion_commerciale === true,
    updated: raw.date_mise_a_jour || '',
  };
}

/**
 * Pertinence d'un résultat pour la saisie libre : nombre de mots de la requête présents
 * dans le nom (sans accents). Sert à classer les homonymes — « lemarchand plomberie »
 * ne doit pas proposer « Jean-Claude Lemarchand » avant « Lemarchand Plomberie ».
 * Fonction pure.
 */
export function scoreNameMatch(business, query) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = norm(query).split(/\s+/).filter((w) => w.length >= 3);
  if (!words.length) return 0;
  const name = norm(`${business.name} ${business.legalName}`);
  let score = words.reduce((n, w) => n + (name.includes(w) ? 1 : 0), 0);
  if (words.every((w) => name.includes(w))) score += 2;
  return score;
}

function cleanName(n) {
  // "HUGO LEMARCHAND (LEMARCHAND PLOMBERIE)" -> "LEMARCHAND PLOMBERIE"
  const m = String(n || '').match(/\(([^)]+)\)\s*$/);
  const base = m ? m[1] : String(n || '');
  return base
    .trim()
    .split(/\s+/)
    .map((word) => {
      const raw = word.replace(/[^\p{L}\p{N}-]/gu, '');
      // Sigles de 2 à 4 lettres écrits en capitales au registre (VH, AB, SCI…) :
      // les « title-caser » produirait « Vh Plomberie », qui n'existe nulle part.
      if (raw.length >= 2 && raw.length <= 4 && raw === raw.toUpperCase() && /^[A-ZÀ-Ÿ]+$/.test(raw)) {
        return raw;
      }
      return word.toLowerCase().replace(/^([a-zà-ÿ])/, (c) => c.toUpperCase());
    })
    .join(' ')
    .replace(/\b(Sarl|Sas|Sasu|Eurl|Sci|Snc|Sa)\b/g, (c) => c.toUpperCase())
    .trim();
}

function titleCity(c) {
  return String(c || '').toLowerCase().replace(/(^|[\s-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
}

/** Score de géocodage BAN (contrôle NAP) — null si indisponible. */
export async function geocodeScore(address, city) {
  if (!address) return { score: null, label: null };
  try {
    // L'adresse INSEE contient déjà le code postal : ne pas le dupliquer, la BAN
    // pénalise alors le score de correspondance.
    const q = /\b\d{5}\b/.test(address) ? address : `${address} ${city || ''}`.trim();
    const d = await getJSON(`${BAN}?q=${encodeURIComponent(q)}&limit=1`, { timeoutMs: 7000 });
    const f = d.features && d.features[0];
    if (!f) return { score: null, label: null };
    return { score: Number(f.properties.score), label: f.properties.label, citycode: f.properties.citycode };
  } catch {
    return { score: null, label: null };
  }
}

/* ------------------------------------------------------------------ */
/* Résolution d'une entreprise                                         */
/* ------------------------------------------------------------------ */

/**
 * Découpe une saisie libre « métier ville » / « nom » en { texte, postcode }.
 * Fonction pure (testée hors ligne) : un code postal à 5 chiffres est extrait,
 * le reste devient le texte cherché dans l'API.
 */
export function parseQuery(query) {
  const raw = String(query || '').trim().replace(/\s+/g, ' ');
  const pc = raw.match(/(?:^|\s)(\d{5})(?=\s|$)/);
  const postcode = pc ? pc[1] : '';
  const text = postcode ? raw.replace(postcode, ' ').replace(/\s+/g, ' ').trim() : raw;
  return { text, postcode };
}

/**
 * Résout une localité saisie à la main (« rouen ») en code commune INSEE via la BAN.
 * Uniquement pour les recherches par nom : l'API Recherche d'entreprises classe par
 * pertinence plein texte et renvoie sinon des homonymes à 800 km (constaté : « boulangerie
 * rouen » → Châteaurenard). Retourne null plutôt que de deviner.
 */
export async function resolveCity(name) {
  const q = String(name || '').trim();
  if (q.length < 3) return null;
  try {
    const d = await getJSON(`${BAN}?q=${encodeURIComponent(q)}&type=municipality&limit=1`, { timeoutMs: 6000 });
    const f = d.features && d.features[0];
    if (!f || !f.properties || f.properties.type !== 'municipality') return null;
    if (Number(f.properties.score) < 0.6) return null;
    return { insee: f.properties.citycode, city: f.properties.city, score: Number(f.properties.score) };
  } catch {
    return null;
  }
}

/**
 * Sépare les derniers mots de la saisie pour retrouver une commune.
 * « boulangerie rouen » → { text: 'boulangerie', cityHint: 'rouen' }.
 * Fonction pure : aucun réseau, testée hors ligne.
 */
export function splitCityHint(text, alreadyResolved = null) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (alreadyResolved) return { text: words.join(' '), cityHint: alreadyResolved };
  if (words.length < 2) return { text: words.join(' '), cityHint: null };
  for (let n = Math.min(2, words.length - 1); n >= 1; n--) {
    const hint = words.slice(-n).join(' ');
    if (hint.length >= 3) return { text: words.slice(0, -n).join(' '), cityHint: hint };
  }
  return { text: words.join(' '), cityHint: null };
}

/**
 * @param {string} query SIREN (9 chiffres) ou texte « métier ville » / « nom »
 * @param {string} [postcode] code postal forcé par l'appelant
 */
export async function resolveBusiness(query, postcode, opts = {}) {
  const q = String(query || '').trim();
  if (q.length < 3) throw new Error('saisir un SIREN (9 chiffres) ou un nom d’entreprise');
  const isSiren = /^\d{9}$/.test(q);

  if (isSiren) {
    const data = await getJSON(`${API}?q=${encodeURIComponent(q)}&per_page=1`);
    const results = data.results || [];
    if (!results.length) throw new Error(`aucun établissement trouvé pour le SIREN ${q} (API INSEE)`);
    // Un SIREN peut couvrir plusieurs établissements : si une commune a été choisie
    // (clic sur un homonyme), on décrit celui de cette commune, pas le siège.
    const business = normalizeBusiness(results[0], { insee: opts.insee });
    if (business.siren !== q) {
      throw new Error(`le SIREN ${q} n’a pas été trouvé à l’identique (réponse : ${business.siren || 'aucune'})`);
    }
    const filter = opts.insee ? { type: 'code_commune', value: opts.insee, label: opts.label || '' } : null;
    return { business, totalResults: 1, candidates: [business], filter };
  }

  // Recherche par nom : on essaie de borner à une commune, sinon les homonymes
  // d'autres régions sortent en tête (l'API classe par pertinence plein texte).
  const parsed = parseQuery(q);
  let text = parsed.text || q;
  let filter = parsed.postcode ? { type: 'code_postal', value: parsed.postcode } : null;

  if (!filter) {
    const probe = splitCityHint(text);
    if (probe.cityHint) {
      const geo = await resolveCity(probe.cityHint);
      if (geo) {
        filter = { type: 'code_commune', value: geo.insee, label: geo.city };
        text = probe.text || text;
      }
    }
  }

  const params = new URLSearchParams({ q: text, per_page: '10' });
  if (filter && filter.type === 'code_commune') params.set('code_commune', filter.value);
  if (filter && filter.type === 'code_postal') params.set('code_postal', filter.value);
  const data = await getJSON(`${API}?${params.toString()}`);
  const results = data.results || [];
  if (!results.length) throw new Error(`aucun établissement trouvé pour « ${q} » (API INSEE)`);

  const active = results.filter((r) => r.etat_administratif === 'A');
  const pool = active.length ? active : results;
  const insee = filter && filter.type === 'code_commune' ? filter.value : '';
  const forced = postcode || (filter && filter.type === 'code_postal' ? filter.value : '');
  const candidates = pool
    .map((r) => ({ raw: r, b: normalizeBusiness(r, { insee }) }))
    .map((x, i) => ({ ...x, i, score: scoreNameMatch(x.b, text) }))
    // Tri stable : pertinence sur le nom d'abord, ordre de l'API ensuite.
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.b);
  const exact = forced ? candidates.find((c) => c.postcode === forced) : null;
  return {
    business: exact || candidates[0],
    totalResults: data.total_results,
    candidates: candidates.slice(0, 10),
    filter,
  };
}

/**
 * Concurrence locale, sur le même code NAF et la même commune INSEE.
 * `total_results` compte les unités légales ayant au moins un établissement
 * dans la commune (pas seulement leur siège) — c'est la définition retenue.
 */
export async function fetchMarket(naf, insee, postcode, selfSiren) {
  if (!naf || !insee) return { competitorsTotal: null, sample: [], note: 'NAF ou commune manquant' };
  const url = `${API}?activite_principale=${encodeURIComponent(naf)}&code_commune=${encodeURIComponent(insee)}&per_page=25`;
  const data = await getJSON(url);
  const results = data.results || [];
  const local = [];
  for (const r of results) {
    if (r.siren === selfSiren) continue;
    const matches = (r.matching_etablissements || []).filter((e) => !postcode || e.code_postal === postcode);
    const place = matches[0] || ((r.siege || {}).code_postal === postcode ? r.siege : null);
    if (!place) continue;
    local.push({
      siren: r.siren,
      name: cleanName(place.nom_commercial || r.nom_complet),
      address: place.adresse || '',
      creation: place.date_creation || r.date_creation || '',
    });
    if (local.length >= 5) break;
  }
  return {
    competitorsTotal: data.total_results ?? null,
    sample: local.slice(0, 3),
    note: `unités légales ${naf} ayant au moins un établissement à ${postcode || insee} (INSEE/RNE)`,
  };
}

/* ------------------------------------------------------------------ */
/* Snapshot de secours                                                 */
/* ------------------------------------------------------------------ */

let SNAPSHOT = null;

export async function loadSnapshot(url = './data/snapshot.json') {
  if (SNAPSHOT) return SNAPSHOT;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    SNAPSHOT = await res.json();
    return SNAPSHOT;
  } catch (e) {
    return { capturedAt: null, entries: [], error: String(e && e.message) };
  }
}

/**
 * Charge les relevés de position MESURÉS (`data/positions.json`), produits par
 * scripts/releve_maps.py puis sérialisés par scripts/build_positions.py à partir de
 * captures horodatées + SHA-256. Fichier optionnel : s'il est absent (404) ou
 * illisible, on renvoie null et la page affiche « à mesurer » — jamais une position
 * inventée, jamais un plantage au chargement.
 */
let POSITIONS = null;
let POSITIONS_TRIED = false;

export async function loadPositions(url = './data/positions.json') {
  if (POSITIONS_TRIED) return POSITIONS;
  POSITIONS_TRIED = true;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    POSITIONS = data && data.parSiren && typeof data.parSiren === 'object' ? data : null;
    return POSITIONS;
  } catch {
    POSITIONS = null;
    return null;
  }
}

/**
 * Charge tout ce qu'il faut pour un SIREN : identité + géocodage + concurrence.
 * Retourne { business, market, provenance } — provenance vaut 'live' ou 'snapshot'.
 */
export async function loadCase(query, postcode, { preferSnapshot = false } = {}) {
  if (!preferSnapshot) {
    try {
      const { business, candidates, totalResults, filter } = await resolveBusiness(query, postcode);
      const geo = await geocodeScore(business.address, business.city);
      const market = await fetchMarket(business.naf, business.insee, business.postcode, business.siren);
      return {
        business: { ...business, geoScore: geo.score, geoLabel: geo.label },
        market: { ...market, totalResults },
        candidates,
        filter,
        provenance: 'live',
        fetchedAt: new Date().toISOString(),
      };
    } catch (e) {
      const snap = await loadSnapshot();
      const hit = (snap.entries || []).find((x) => String(x.business.siren) === String(query).trim() || (postcode && x.business.postcode === postcode));
      if (hit) {
        return {
          business: hit.business,
          market: hit.market,
          candidates: [hit.business],
          provenance: 'snapshot',
          snapshotCapturedAt: snap.capturedAt,
          liveError: String(e && e.message),
        };
      }
      throw e;
    }
  }
  const snap = await loadSnapshot();
  const hit = (snap.entries || [])[0];
  if (!hit) throw new Error('instantané indisponible');
  return { business: hit.business, market: hit.market, candidates: [hit.business], provenance: 'snapshot', snapshotCapturedAt: snap.capturedAt };
}
