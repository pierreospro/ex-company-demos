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

export function normalizeBusiness(raw) {
  if (!raw) throw new Error('aucun résultat');
  const s = raw.siege || {};
  const adresse = s.adresse || '';
  const street = [s.numero_voie, s.type_voie, s.libelle_voie].filter(Boolean).join(' ').trim() || adresse;
  const regionCode = s.region;
  return {
    siren: raw.siren || '',
    siret: s.siret || '',
    name: cleanName(s.nom_commercial || raw.nom_complet || ''),
    legalName: cleanName(raw.nom_complet || ''),
    naf: raw.activite_principale || s.activite_principale || '',
    naf25: raw.activite_principale_naf25 || '',
    address: adresse,
    street,
    postcode: s.code_postal || '',
    city: titleCity(s.libelle_commune || ''),
    insee: s.commune || '',
    dept: s.departement || '',
    region: regionCode || '',
    lat: s.latitude || '',
    lon: s.longitude || '',
    creation: raw.date_creation || s.date_creation || '',
    etat: raw.etat_administratif || s.etat_administratif || 'A',
    effectif: raw.tranche_effectif_salarie || s.tranche_effectif_salarie || '',
    effectifLabel: EFFECTIF_LABELS[raw.tranche_effectif_salarie || s.tranche_effectif_salarie] || 'non renseigné',
    category: raw.categorie_entreprise || '',
    etabCount: raw.nombre_etablissements_ouverts ?? null,
    opposition: raw.opposition_diffusion_commerciale === true,
    updated: raw.date_mise_a_jour || '',
  };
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
 * @param {string} query SIREN (9 chiffres) ou texte « métier ville » / « nom »
 * @param {string} [postcode] filtre de préférence (non appliqué côté API : tri local)
 */
export async function resolveBusiness(query, postcode) {
  const q = String(query || '').trim();
  if (q.length < 3) throw new Error('saisir un SIREN (9 chiffres) ou un nom d’entreprise');
  const isSiren = /^\d{9}$/.test(q);
  const url = `${API}?q=${encodeURIComponent(q)}&per_page=${isSiren ? 1 : 10}`;
  const data = await getJSON(url);
  const results = data.results || [];
  if (!results.length) throw new Error(`aucun établissement trouvé pour « ${q} » (API INSEE)`);
  let picked = results[0];
  if (!isSiren) {
    const active = results.filter((r) => r.etat_administratif === 'A');
    const pool = active.length ? active : results;
    picked = (postcode && pool.find((r) => (r.siege || {}).code_postal === postcode)) || pool[0];
  }
  return { business: normalizeBusiness(picked), totalResults: data.total_results, candidates: results.map(normalizeBusiness) };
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
 * Charge tout ce qu'il faut pour un SIREN : identité + géocodage + concurrence.
 * Retourne { business, market, provenance } — provenance vaut 'live' ou 'snapshot'.
 */
export async function loadCase(query, postcode, { preferSnapshot = false } = {}) {
  if (!preferSnapshot) {
    try {
      const { business, candidates, totalResults } = await resolveBusiness(query, postcode);
      const geo = await geocodeScore(business.address, business.city);
      const market = await fetchMarket(business.naf, business.insee, business.postcode, business.siren);
      return {
        business: { ...business, geoScore: geo.score, geoLabel: geo.label },
        market: { ...market, totalResults },
        candidates,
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
