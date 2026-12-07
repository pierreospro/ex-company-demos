/**
 * engine.js — moteur de l'offre « Visibilité locale 7 jours ».
 * Fonctions PURES : aucune I/O, aucun DOM, aucune dépendance. Tourne à l'identique
 * dans le navigateur (demo publique) et dans Node (tests).
 *
 * Entrées  : business (identité normalisée depuis l'API), market (concurrence calculée),
 *            declared (ce que le client déclare dans le formulaire).
 * Sorties  : audit noté et priorisé, page locale HTML + JSON-LD, kit de fiche Google,
 *            réponses aux avis, verdict de conformité prospection.
 */

import { familyFor, localQueries, nafLabel } from './naf.js';

const D = 1; // arrondi des points
const r1 = (n) => Math.round(n * 10 ** D) / 10 ** D;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/* ------------------------------------------------------------------ */
/* Critères d'audit — poids explicites, somme = 100                    */
/* ------------------------------------------------------------------ */

export const CRITERIA_SPEC = [
  { id: 'legal', weight: 14, label: 'Identité légale et adresse vérifiables', source: 'api' },
  { id: 'nap', weight: 12, label: 'Cohérence nom / adresse / téléphone (NAP)', source: 'declare' },
  { id: 'density', weight: 14, label: 'Pression concurrentielle locale', source: 'api' },
  { id: 'seniority', weight: 8, label: 'Ancienneté de l’établissement', source: 'api' },
  { id: 'hours', weight: 12, label: 'Horaires renseignés et à jour', source: 'declare' },
  { id: 'photos', weight: 10, label: 'Photos récentes (10 minimum)', source: 'declare' },
  { id: 'description', weight: 10, label: 'Description et catégorie renseignées', source: 'declare' },
  { id: 'reviews', weight: 20, label: 'Avis : volume, note et taux de réponse', source: 'declare' },
];

/** Somme des poids — testée (doit valoir 100). */
export const WEIGHTS_TOTAL = CRITERIA_SPEC.reduce((s, c) => s + c.weight, 0);

const SOURCE_LABEL = { api: 'API publique', declare: 'déclaré', estime: 'estimé' };

function yearsSince(dateStr, today) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const ms = new Date(today).getTime() - d.getTime();
  return ms / (365.25 * 24 * 3600 * 1000);
}

/* ------------------------------------------------------------------ */
/* Audit                                                               */
/* ------------------------------------------------------------------ */

function scoreLegal(b) {
  if (b.etat && b.etat !== 'A') return { score: 0, evidence: `Établissement ${b.etat === 'F' ? 'fermé' : 'inactif'} au registre (INSEE).` };
  let s = 6;
  const ev = [];
  if (b.siren) { s += 2; ev.push(`SIREN ${b.siren} actif`); } else ev.push('aucun SIREN résolu');
  if (b.address) { s += 1; ev.push(`adresse ${b.address}`); }
  if (b.geoScore >= 0.9) { s += 1; ev.push(`géocodage BAN ${b.geoScore.toFixed(3)}`); }
  else if (b.geoScore != null) ev.push(`géocodage BAN faible (${b.geoScore.toFixed(3)})`);
  return { score: clamp(s, 0, 10), evidence: ev.join(' · ') };
}

function scoreNap(d) {
  let s = 0;
  const ev = [];
  if (d.phone) { s += 4; ev.push('téléphone renseigné'); } else ev.push('téléphone absent');
  if (d.sameAddress) { s += 4; ev.push('adresse identique au registre'); } else ev.push('adresse divergente du registre');
  if (d.website) { s += 2; ev.push('site ou page existant'); } else ev.push('aucune page web');
  return { score: s, evidence: ev.join(' · ') };
}

function scoreDensity(b, m) {
  const fam = familyFor(b.naf);
  const total = m.competitorsTotal;
  if (total == null) return { score: 5, evidence: 'concurrence non récupérée — score neutre' };
  const ratio = total / fam.densityRef;
  // 1 concurrent = 10/10, seuil de référence = 2/10, au-delà 1/10
  const s = clamp(10 - 8 * (ratio - 0.1), 1, 10);
  return {
    score: r1(s),
    evidence: `${total} unités légales en ${b.naf} avec au moins un établissement à ${b.city} (référence de calibrage : ${fam.densityRef}).`,
  };
}

function scoreSeniority(b, today) {
  const y = yearsSince(b.creation, today);
  if (y == null) return { score: 4, evidence: 'date de création inconnue' };
  const s = clamp(2 + y * 1.6, 1, 10);
  return { score: r1(s), evidence: `créé le ${b.creation} (${r1(y)} an(s)) — l’ancienneté rassure mais ne classe pas.` };
}

function scoreHours(d) {
  const days = clamp(Number(d.hoursDays) || 0, 0, 7);
  return {
    score: r1((days / 7) * 10),
    evidence: `${days}/7 jours d’ouverture renseignés sur la fiche.`,
  };
}

function scorePhotos(d) {
  const n = clamp(Number(d.photos) || 0, 0, 50);
  return { score: r1(Math.min(n, 10) / 10 * 10), evidence: `${n} photo(s) publiée(s) sur la fiche (cible : 10).` };
}

function scoreDescription(d) {
  const chars = clamp(Number(d.descriptionChars) || 0, 0, 750);
  const hasCat = Boolean(d.hasCategory);
  const s = (chars / 750) * 6 + (hasCat ? 4 : 0);
  return {
    score: r1(s),
    evidence: `${chars}/750 caractères de description${hasCat ? ', catégorie principale définie' : ', aucune catégorie principale'}.`,
  };
}

function scoreReviews(d) {
  const count = clamp(Number(d.reviews) || 0, 0, 10000);
  const rating = clamp(Number(d.rating) || 0, 0, 5);
  const rate = clamp(Number(d.replied) || 0, 0, count || 0);
  const volume = Math.min(count, 25) / 25;          // 6 pts max
  const note = rating > 0 ? Math.pow(rating / 5, 2) : 0; // 2 pts max
  const reply = count > 0 ? (rate / count) * 2 : 0;      // 2 pts max
  return {
    score: r1(volume * 6 + note * 2 + reply * 2),
    evidence: `${count} avis, note ${rating || '—'}/5, ${rate} réponse(s) publiée(s) sur ${count}.`,
  };
}

const FIX_LIBRARY = {
  legal: (b) => (b.etat !== 'A' ? 'Vérifier l’état administratif de l’établissement au registre avant toute dépense de visibilité.' : 'Compléter la fiche avec le SIREN et l’adresse exacte du registre (une adresse divergente pénalise la carte).'),
  // Toutes les fonctions reçoivent (b, m, d) : les correctifs qui portent sur des
  // champs DÉCLARÉS doivent lire `d` (le 3e argument), jamais `b`. Le bug corrigé ici :
  // une signature `(d) =>` recevait `b` et affichait « actuellement 0 caractère ».
  nap: (b, m, d) => (!d.phone ? 'Ajouter un numéro de téléphone unique, identique sur la fiche, la page et les annuaires.' : !d.sameAddress ? 'Aligner l’adresse de la fiche sur l’adresse du registre INSEE (numéro + voie + code postal).' : 'Créer une page à son nom : la fiche sans page perd les clics qui ne restent pas sur Google.'),
  density: (b, m) => `Se positionner sur les requêtes de niche plutôt que sur « ${familyFor(b.naf).metier.toLowerCase()} ${b.city} » (${m.competitorsTotal || '?'} concurrents) : urgence, quartier, spécialité.`,
  seniority: (b) => `Mettre en avant l’ancienneté (${b.creation ? `depuis ${b.creation.slice(0, 4)}` : 'date à confirmer'}) sur la page et dans la description de la fiche : c’est l’argument de réassurance le moins exploité.`,
  hours: (b, m, d) => `${Number(d.hoursDays) < 7 ? 'Renseigner les 7 jours d’ouverture (y compris fermé), horaires spéciaux et jours fériés.' : 'Vérifier les horaires spéciaux et les périodes de fermeture (congés, jours fériés).'}`,
  photos: (b, m, d) => `Ajouter ${Math.max(0, 10 - (Number(d.photos) || 0))} photo(s) : extérieur, intérieur, équipe, réalisations. Nommer les fichiers « ${'metier-ville-1.jpg'} ».`,
  description: (b, m, d) => `Rédiger une description de 750 caractères maximum (actuellement ${Number(d.descriptionChars) || 0}) et fixer la catégorie principale.`,
  reviews: (b, m, d) => `${(Number(d.replied) || 0) < (Number(d.reviews) || 0) ? `Répondre aux ${(Number(d.reviews) || 0) - (Number(d.replied) || 0)} avis sans réponse (dont les négatifs, dans les 48 h).` : 'Installer une routine de demande d’avis après chaque intervention (QR code + SMS type).'}`,
};

/**
 * Audit complet.
 * @param {object} b business normalisé
 * @param {object} m market (concurrence)
 * @param {object} d déclaré (formulaire)
 * @param {string} today ISO date (déterminisme des tests)
 */
export function audit(b, m, d, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  const raw = {
    legal: scoreLegal(b),
    nap: scoreNap(d),
    density: scoreDensity(b, m),
    seniority: scoreSeniority(b, day),
    hours: scoreHours(d),
    photos: scorePhotos(d),
    description: scoreDescription(d),
    reviews: scoreReviews(d),
  };

  const criteria = CRITERIA_SPEC.map((spec) => {
    const r = raw[spec.id];
    const score = clamp(r.score, 0, 10);
    return {
      id: spec.id,
      label: spec.label,
      weight: spec.weight,
      source: spec.source,
      sourceLabel: SOURCE_LABEL[spec.source],
      score: r1(score),
      points: r1((score / 10) * spec.weight),
      max: spec.weight,
      evidence: r.evidence,
    };
  });

  const total = r1(criteria.reduce((s, c) => s + c.points, 0));

  const fixes = criteria
    .map((c) => ({
      id: c.id,
      gain: r1(((10 - c.score) / 10) * c.weight),
      text: FIX_LIBRARY[c.id](b, m, d) || '',
      criterion: c.label,
    }))
    .filter((f) => f.gain > 0.05)
    .sort((x, y) => y.gain - x.gain || x.id.localeCompare(y.id));

  // Deux correctifs de contenu s'ajoutent aux correctifs de critères (max 10 au total).
  const extra = [
    { id: 'geo-jsonld', gain: 0, criterion: 'Balisage', text: 'Publier la page générée avec son balisage LocalBusiness (JSON-LD) : c’est ce qui relie la page à la fiche.' },
    { id: 'queries', gain: 0, criterion: 'Mesure', text: 'Mesurer la position sur les 5 requêtes locales avant/après (manuellement dans un navigateur sans historique : aucune API gratuite ne le permet).' },
  ];
  const allFixes = [...fixes, ...extra].slice(0, 10).map((f, i) => ({ rank: i + 1, ...f }));

  const band = total >= 75 ? 'correcte' : total >= 50 ? 'fragile' : 'critique';

  return {
    score: total,
    band,
    criteria,
    fixes: allFixes,
    measuredAt: day,
    notMeasured: [
      {
        id: 'google-position',
        label: 'Position sur les 5 requêtes locales et 3 concurrents nommés',
        why: 'Aucune API gratuite : Google Business Profile n’a pas d’accès public, et le scraping de google.fr viole ses conditions. Cette mesure se fait à la main au J+1 (voir dossier client).',
      },
      {
        id: 'google-rating',
        label: 'Note et volume d’avis réellement publiés sur Google',
        why: 'Non récupérable sans accès gestionnaire à la fiche : les chiffres saisis ici sont ceux que le client déclare.',
      },
    ],
    weightsTotal: WEIGHTS_TOTAL,
  };
}

/* ------------------------------------------------------------------ */
/* Saisie déclarée par le client (formulaire)                          */
/* ------------------------------------------------------------------ */

/**
 * Normalise ce que le client déclare. Tous les champs sont bornés : une saisie
 * partielle ou absurde ne doit jamais produire un score faux ou un plantage.
 * Ce sont des données DÉCLARÉES, jamais mesurées : la source est affichée
 * critère par critère dans l'audit.
 */
export function normalizeDeclared(input = {}) {
  const n = (v, min, max) => clamp(Number(v) || 0, min, max);
  return {
    businessName: String(input.businessName || '').slice(0, 120),
    phone: String(input.phone || '').replace(/[^\d+\s().-]/g, '').slice(0, 24).trim(),
    email: String(input.email || '').trim().slice(0, 120),
    website: String(input.website || '').trim().slice(0, 200),
    siteUrl: String(input.siteUrl || input.website || '').trim().slice(0, 200),
    sameAddress: input.sameAddress !== false,
    hoursDays: n(input.hoursDays, 0, 7),
    openTime: /^\d{2}:\d{2}$/.test(input.openTime || '') ? input.openTime : '08:00',
    closeTime: /^\d{2}:\d{2}$/.test(input.closeTime || '') ? input.closeTime : '19:00',
    photos: n(input.photos, 0, 50),
    descriptionChars: n(input.descriptionChars, 0, 750),
    hasCategory: Boolean(input.hasCategory),
    reviews: n(input.reviews, 0, 10000),
    rating: clamp(Number(input.rating) || 0, 0, 5),
    replied: n(input.replied, 0, 10000),
    emergency: Boolean(input.emergency),
  };
}

/* ------------------------------------------------------------------ */
/* Conformité prospection                                              */
/* ------------------------------------------------------------------ */

export function compliance(b) {
  if (b.opposition === true) {
    return {
      allowed: false,
      level: 'block',
      title: 'Prospection commerciale interdite',
      detail: `L’établissement porte le drapeau opposition_diffusion_commerciale = true au registre (INSEE/RNE). Il reste dans l’audit technique, mais le démarchage est interdit : ni email, ni téléphone, ni courrier. Il peut toutefois nous appeler de lui-même.`,
    };
  }
  return {
    allowed: true,
    level: 'ok',
    title: 'Prospection possible sous conditions',
    detail: 'Aucune opposition au démarchage au registre. Contact B2B uniquement avec base légale documentée (intérêt légitime), source traçable, opt-out en une ligne et volume raisonnable — et seulement après approbation explicite du propriétaire.',
  };
}

/* ------------------------------------------------------------------ */
/* Page locale (livrable #2 de l'offre)                                */
/* ------------------------------------------------------------------ */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function trimTo(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '') + '…';
}

/** Titres/meta calculés pour « métier + ville » avec contrôle de longueur. */
export function seo(b, d) {
  const fam = familyFor(b.naf);
  const title = trimTo(`${fam.metier} à ${b.city} — ${b.name} | Devis gratuit`, 60);
  const desc = trimTo(
    `${fam.metier} à ${b.city}${d.emergency ? ', intervention rapide' : ''}. ${fam.services.slice(0, 2).join(', ')}. ${b.name}, ${b.creation ? `depuis ${b.creation.slice(0, 4)}` : 'artisan local'}${d.phone ? ` — ${d.phone}` : ''}. Devis gratuit.`,
    155,
  );
  const h1 = `${fam.metier} à ${b.city}`;
  return { title, description: desc, h1, titleLen: title.length, descLen: desc.length };
}

export function openingHoursJsonLd(d) {
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const n = clamp(Number(d.hoursDays) || 0, 0, 7);
  return days.slice(0, n).map((day) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: day,
    opens: d.openTime || '08:00',
    closes: d.closeTime || '19:00',
  }));
}

export function jsonLd(b, d) {
  const fam = familyFor(b.naf);
  const base = (d.siteUrl || `https://${slug(b.name)}.example`).replace(/\/$/, '');
  const node = {
    '@context': 'https://schema.org',
    '@type': fam.schemaType,
    '@id': `${base}/#business`,
    name: b.name,
    description: trimTo(`${fam.metier} à ${b.city}. ${fam.services.slice(0, 4).join(', ')}.`, 300),
    address: {
      '@type': 'PostalAddress',
      streetAddress: b.street || b.address,
      postalCode: b.postcode || '',
      addressLocality: b.city,
      addressRegion: b.region || '',
      addressCountry: 'FR',
    },
    areaServed: { '@type': 'City', name: b.city },
    knowsLanguage: ['fr-FR'],
    priceRange: fam.priceRange,
  };
  if (b.lat && b.lon) node.geo = { '@type': 'GeoCoordinates', latitude: Number(b.lat), longitude: Number(b.lon) };
  if (d.phone) node.telephone = d.phone;
  if (d.siteUrl) node.url = d.siteUrl;
  if (b.siren) node.identifier = { '@type': 'PropertyValue', propertyID: 'SIREN', value: b.siren };
  const hours = openingHoursJsonLd(d);
  if (hours.length) node.openingHoursSpecification = hours;
  if (b.creation) node.foundingDate = b.creation;
  return node;
}

export function slug(s) {
  return String(s || 'entreprise')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/**
 * Page locale 1 page, autonome, mobile, avec JSON-LD. Contient le bandeau de démo
 * pour qu'aucune page générée ne puisse passer pour un site réel.
 */
export function renderPage(b, m, d, today) {
  const fam = familyFor(b.naf);
  const meta = seo(b, d);
  const ld = jsonLd(b, d);
  const todayStr = today || new Date().toISOString().slice(0, 10);
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name} ${b.address}`)}`;
  const hours = openingHoursJsonLd(d).map((h) => ({ day: { Monday: 'Lundi', Tuesday: 'Mardi', Wednesday: 'Mercredi', Thursday: 'Jeudi', Friday: 'Vendredi', Saturday: 'Samedi', Sunday: 'Dimanche' }[h.dayOfWeek], opens: h.opens, closes: h.closes }));
  const services = fam.services.map((s) => `<li>${esc(s)}</li>`).join('\n        ');
  // JSON-LD : on neutralise `<` et `>` pour qu'aucune valeur ne puisse fermer
  // la balise <script> (un nom d'entreprise peut contenir n'importe quoi).
  const ldJson = JSON.stringify(ld, null, 2).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:type" content="website">
${d.siteUrl ? `<link rel="canonical" href="${esc(d.siteUrl)}">` : ''}
<script type="application/ld+json">
${ldJson}
</script>
<style>
  :root{--ink:#12211c;--dim:#5b6b64;--acc:#0f6b4f;--bg:#fbfaf6;--line:#e3e0d6}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 Georgia,serif}
  .demo{background:#fff3cd;color:#6b4c00;font:13px/1.4 system-ui,sans-serif;padding:8px 16px;text-align:center;border-bottom:1px solid #e6d29a}
  header,main,footer{max-width:820px;margin:0 auto;padding:0 20px}
  header{padding-top:28px}
  .kicker{font:600 13px/1 system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--acc)}
  h1{font-size:clamp(28px,6vw,44px);line-height:1.12;margin:10px 0 8px;letter-spacing:-.02em}
  h2{font-size:22px;margin:36px 0 10px}
  .lede{font-size:19px;color:var(--dim);margin:0 0 22px}
  .cta{display:flex;flex-wrap:wrap;gap:10px;margin:22px 0 8px}
  .btn{display:inline-block;padding:14px 22px;border-radius:10px;font:600 16px/1 system-ui,sans-serif;text-decoration:none;min-height:46px}
  .btn-p{background:var(--acc);color:#fff}.btn-s{background:#fff;color:var(--acc);border:1.5px solid var(--acc)}
  ul.svc{columns:2;column-gap:28px;padding-left:18px;margin:0}
  ul.svc li{margin:0 0 8px;break-inside:avoid}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}
  .box{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px}
  .box h3{margin:0 0 8px;font-size:16px}
  table{border-collapse:collapse;width:100%;font:15px/1.5 system-ui,sans-serif}
  td{padding:4px 0;border-bottom:1px solid var(--line)}
  .ok{color:var(--acc);font-weight:600}
  footer{margin:44px auto 60px;color:var(--dim);font:13px/1.6 system-ui,sans-serif;border-top:1px solid var(--line);padding-top:16px}
  @media(max-width:640px){ul.svc{columns:1}.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="demo">DÉMO EX-COMPANY — page générée automatiquement sur données publiques INSEE. Ce n’est pas le site d’un client. Généré le ${esc(todayStr)}.</div>
<header>
  <p class="kicker">${esc(fam.metierFem)} · ${esc(b.city)}${b.dept ? ` (${esc(b.dept)})` : ''}</p>
  <h1>${esc(meta.h1)}</h1>
  <p class="lede">${esc(b.name)}${b.creation ? `, artisan à ${b.city} depuis ${b.creation.slice(0, 4)}` : `, artisan à ${b.city}`} : ${esc(fam.services.slice(0, 3).join(', ').toLowerCase())}. Devis gratuit, réponse sous 24&nbsp;h.</p>
  <div class="cta">
    ${d.phone ? `<a class="btn btn-p" href="tel:${esc(d.phone.replace(/\s/g, ''))}">Appeler ${esc(d.phone)}</a>` : `<a class="btn btn-p" href="#contact">Demander un devis</a>`}
    <a class="btn btn-s" href="${esc(maps)}" rel="noopener">Itinéraire</a>
  </div>
</header>
<main>
  <h2>Prestations</h2>
  <ul class="svc">
        ${services}
  </ul>

  <div class="grid">
    <div class="box">
      <h3>Horaires</h3>
      <table>
      ${hours.length ? hours.map((h) => `<tr><td>${h.day}</td><td>${h.opens} – ${h.closes}</td></tr>`).join('\n      ') : '<tr><td>Horaires</td><td>à confirmer</td></tr>'}
      </table>
    </div>
    <div class="box">
      <h3>Zone d’intervention</h3>
      <p style="margin:0 0 8px">${esc(b.city)} et communes voisines${b.dept ? ` (${esc(b.dept)})` : ''}.</p>
      <p style="margin:0"><span class="ok">${esc(fam.attributes.slice(0, 2).join(' · '))}</span></p>
    </div>
  </div>

  <h2 id="contact">Nous contacter</h2>
  <div class="box">
    <p style="margin:0 0 10px"><strong>${esc(b.name)}</strong><br>${esc(b.address)}</p>
    <p style="margin:0 0 10px">${d.phone ? `Téléphone : <a href="tel:${esc(d.phone.replace(/\s/g, ''))}">${esc(d.phone)}</a>` : 'Téléphone : à compléter'}</p>
    <p style="margin:0">${d.email ? `Email : <a href="mailto:${esc(d.email)}">${esc(d.email)}</a>` : 'Email : à compléter'}</p>
  </div>
</main>
<footer>
  <p>${esc(b.name)} — ${esc(b.address)}${b.siren ? ` — SIREN ${esc(b.siren)}` : ''}${b.naf ? ` — ${esc(nafLabel(b.naf))}` : ''}.</p>
  <p>Page générée par EX-COMPANY le ${esc(todayStr)}. Données d’identité : API Recherche d’entreprises (INSEE/RNE), licence ouverte Etalab 2.0. Contexte concurrentiel : ${esc(m ? `${m.competitorsTotal ?? 'n/d'} unités légales du même code NAF à ${b.city}` : 'non chargé')}. Aucune donnée personnelle collectée.</p>
</footer>
</body>
</html>
`;
}

/* ------------------------------------------------------------------ */
/* Kit de fiche Google (livrable #3)                                   */
/* ------------------------------------------------------------------ */

/** Description ≤ 750 caractères — longueur contrôlée, jamais dépassée. */
export function gbpDescription(b, d) {
  const fam = familyFor(b.naf);
  const parts = [];
  parts.push(`${b.name} est ${fam.metier.startsWith('A') ? '' : 'un '}${fam.metier.toLowerCase()} installé à ${b.city}${b.creation ? ` depuis ${b.creation.slice(0, 4)}` : ''}.`);
  parts.push(`Nous intervenons pour : ${fam.services.slice(0, 6).join(', ').toLowerCase()}.`);
  parts.push(d.emergency ? 'Dépannage rapide et devis gratuit avant toute intervention.' : 'Devis gratuit, intervention soignée, chantier laissé propre.');
  parts.push(`Zone d’intervention : ${b.city} et les communes voisines${b.dept ? ` (${b.dept})` : ''}.`);
  parts.push(`${b.address}.`);
  parts.push('Appelez-nous ou demandez un rendez-vous : nous répondons sous 24 heures ouvrées.');
  let txt = parts.join(' ');
  if (txt.length < 520) {
    txt += ` Prestations complémentaires : ${fam.attributes.slice(0, 3).join(' · ').toLowerCase()}. Chaque demande reçoit un devis écrit, détaillé et sans engagement.`;
  }
  txt = trimTo(txt, 750);
  return txt;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/**
 * Angles de repli quand le métier n'a pas de crochet saisonnier pour ce mois.
 * Ils sont distincts par emplacement : sans eux, deux mois sans saisonnalité
 * produisaient deux publications identiques (bug attrapé par les tests).
 */
const FALLBACK_ANGLES = [
  'Conseil d’entretien et disponibilités du mois',
  'Retour sur un chantier récent, en toute transparence',
  'Les questions qu’on nous pose le plus souvent au téléphone',
  'Ce qu’il faut préparer avant de demander un devis',
];

/** 4 publications du mois suivant, adossées à la saisonnalité réelle du métier. */
export function gbpPosts(b, d, today) {
  const fam = familyFor(b.naf);
  const start = new Date(today || Date.now());
  const posts = [];
  for (let i = 0; i < 4; i += 1) {
    const dt = new Date(start.getFullYear(), start.getMonth() + i + 1, 5);
    const m = dt.getMonth() + 1;
    const hook = fam.seasonality[m] || FALLBACK_ANGLES[i];
    const monthLabel = MONTHS[m - 1];
    const monthCap = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);
    posts.push({
      slot: i + 1,
      date: dt.toISOString().slice(0, 10),
      month: monthLabel,
      body: `${monthCap} — ${hook}. ${b.name} — ${d.phone ? `au ${d.phone}` : 'sur rendez-vous'} à ${b.city}. ${fam.attributes[0] ? `${fam.attributes[0]} · ` : ''}devis gratuit.`,
      cta: i % 2 === 0 ? 'Appeler' : 'En savoir plus',
    });
  }
  return posts;
}

/** Kit complet, prêt à coller dans Google Business Profile. */
export function gbpKit(b, d, today) {
  const fam = familyFor(b.naf);
  const description = gbpDescription(b, d);
  return {
    description,
    descriptionLength: description.length,
    descriptionMax: 750,
    primaryCategory: fam.primaryCategory,
    secondaryCategories: fam.secondaryCategories,
    attributes: fam.attributes.slice(0, 10),
    services: fam.services.slice(0, 10),
    website: d.siteUrl || 'à définir (hébergement client ou Cloudflare Pages)',
    phone: d.phone || 'à compléter',
    appointmentUrl: d.siteUrl ? `${d.siteUrl.replace(/\/$/, '')}/#contact` : 'à définir',
    photos: fam.photoIdeas.map((idea, i) => ({
      slot: i + 1,
      subject: idea,
      filename: `${slug(b.name)}-${slug(fam.metier)}-${slug(b.city)}-${String(i + 1).padStart(2, '0')}.jpg`,
      alt: `${fam.metier} à ${b.city} — ${idea}`,
    })),
    posts: gbpPosts(b, d, today),
    queries: localQueries(b.naf, b.city),
  };
}

/* ------------------------------------------------------------------ */
/* Réponses aux avis (livrable #4)                                     */
/* ------------------------------------------------------------------ */

/** Avis d'exemple : FICTIFS, écrits pour la démo. Jamais présentés comme réels. */
export const SAMPLE_REVIEWS = [
  { id: 1, author: 'Claire M.', rating: 5, text: 'Intervention le jour même pour une fuite sous l’évier. Rapide, propre, prix annoncé respecté.' },
  { id: 2, author: 'Karim B.', rating: 4, text: 'Bon travail et devis clair. Deux jours de retard sur le rendez-vous, mais prévenu par SMS.' },
  { id: 3, author: 'Sylvie D.', rating: 2, text: 'Prestation correcte mais la facture était plus élevée que le devis. Déçue du manque d’explication.' },
  { id: 4, author: 'Thomas L.', rating: 5, text: 'Très bon accueil au téléphone, explications simples, et il a nettoyé après avoir terminé.' },
  { id: 5, author: 'Nadia R.', rating: 3, text: 'Prix dans la moyenne. J’aurais aimé un délai de rendez-vous plus court.' },
];

const KEYWORD_REPLIES = [
  { match: /fuite|urgent|jour même|même jour/i, note: 'Merci d’avoir souligné notre réactivité sur la fuite : c’est exactement ce que nous visons sur les urgences.' },
  { match: /retard|délai|délais|attendre/i, note: 'Nous notons le délai : c’est un point sur lequel nous nous améliorons, et vos remarques nous aident à tenir les créneaux annoncés.' },
  { match: /facture|prix|devis|tarif/i, note: 'Sur le prix, tout écart avec le devis doit être expliqué avant la facture — nous vous recontactons pour reprendre le détail ligne par ligne.' },
  { match: /propre|nettoy|chantier/i, note: 'Le chantier laissé propre fait partie de la prestation, merci de l’avoir remarqué.' },
  { match: /accueil|téléphone|explication/i, note: 'Merci pour ce retour sur l’accueil et les explications : nous prenons le temps de détailler le devis, même par téléphone.' },
];

/** Réponse générée pour un avis (ton sobre, factuel, sans promesse commerciale). */
export function replyToReview(review, b) {
  const first = (review.author || '').split(/\s+/)[0] || 'Bonjour';
  const known = KEYWORD_REPLIES.filter((k) => k.match.test(review.text)).map((k) => k.note);
  let opening;
  let middle;
  if (review.rating >= 4) {
    opening = `Merci ${first} pour ce retour.`;
    middle = known.length ? known.join(' ') : 'Ravi que la prestation vous ait donné satisfaction, et merci d’avoir pris le temps de le dire.';
  } else if (review.rating === 3) {
    opening = `Merci ${first} pour votre retour, y compris sur ce qui peut être amélioré.`;
    middle = known.length ? known.join(' ') : 'Nous en tenons compte pour la prochaine fois.';
  } else {
    opening = `Bonjour ${first}, merci d’avoir pris le temps de nous écrire — et désolé que la prestation n’ait pas été à la hauteur.`;
    middle = known.length ? known.join(' ') : 'Nous souhaitons comprendre ce qui s’est passé.';
  }
  const close = review.rating >= 4
    ? `Bien à vous, ${b.name} — ${b.city}.`
    : `${b.name} vous recontacte directement pour en parler. Vous pouvez aussi nous appeler : c’est le plus rapide.`;
  return `${opening} ${middle} ${close}`;
}

export function replyAll(reviews, b) {
  return reviews.map((r) => ({ reviewId: r.id, rating: r.rating, reply: replyToReview(r, b) }));
}

/* ------------------------------------------------------------------ */
/* Livrable complet                                                    */
/* ------------------------------------------------------------------ */

export function buildDeliverable(b, m, d, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  const a = audit(b, m, d, day);
  const page = renderPage(b, m, d, day);
  const kit = gbpKit(b, d, day);
  const replies = replyAll(SAMPLE_REVIEWS, d.businessName ? { ...b, name: d.businessName } : b);
  return {
    business: b,
    market: m,
    declared: d,
    audit: a,
    seo: seo(b, d),
    jsonLd: jsonLd(b, d),
    page,
    kit,
    replies,
    compliance: compliance(b),
    generatedAt: day,
  };
}
