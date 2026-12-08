/**
 * app.js — interface de la démo « Visibilité locale ».
 *
 * Tout le traitement est local : engine.js (calculs purs) + sources.js (API publiques).
 * Aucun backend, aucun compte, aucune donnée envoyée à un tiers autre que les API
 * publiques françaises INSEE/BAN pour résoudre l'entreprise choisie.
 */

import {
  buildDeliverable, normalizeDeclared, SAMPLE_REVIEWS, WEIGHTS_TOTAL,
} from './engine.js';
import { loadCase, loadSnapshot, loadPositions, EFFECTIF_LABELS } from './sources.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('fr-FR');

const state = {
  data: null,        // { business, market, provenance, fetchedAt }
  out: null,         // deliverable
  copy: new Map(),   // clé -> texte à copier
  cases: [],
  positions: null,   // relevés de position mesurés (data/positions.json), null si absent
  reqSeq: 0,         // jeton d'ordre : seule la dernière analyse lancée a le droit d'écrire
};

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

function copyKey(key, text) {
  state.copy.set(key, text);
  return `data-copy="${esc(key)}"`;
}

async function copyFrom(key) {
  const text = state.copy.get(key);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('Copié dans le presse-papiers');
  } catch {
    // Repli : sélection d'un textarea temporaire (navigateurs sans clipboard API).
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Copié');
  }
}

function download(filename, text, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(`Téléchargé : ${filename}`);
}

const fullDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
};

/* ------------------------------------------------------------------ */
/* Saisie                                                              */
/* ------------------------------------------------------------------ */

function readDeclared() {
  return normalizeDeclared({
    phone: $('phone').value,
    hoursDays: $('hoursDays').value,
    photos: $('photos').value,
    descriptionChars: $('descriptionChars').value,
    reviews: $('reviews').value,
    rating: $('rating').value,
    replied: $('replied').value,
    siteUrl: $('siteUrl').value.trim(),
    website: $('siteUrl').value.trim(),
    hasCategory: $('hasCategory').checked,
    emergency: $('emergency').checked,
    sameAddress: true,
  });
}

/* ------------------------------------------------------------------ */
/* Chargement d'un cas (API réelle, repli instantané)                  */
/* ------------------------------------------------------------------ */

async function analyse(query) {
  const btn = $('analyse');
  const seq = ++state.reqSeq;
  btn.disabled = true;
  btn.textContent = 'Analyse…';
  $('err').hidden = true;
  $('source-hint').textContent = 'Interrogation de l’API Recherche d’entreprises (INSEE/RNE)…';
  try {
    const res = await loadCase(query);
    // Une analyse plus récente a été lancée pendant l'attente : elle gagne.
    // Sans ce jeton, une réponse lente écraserait la saisie en cours et
    // l'audit affiché ne correspondrait plus à la requête visible.
    if (seq !== state.reqSeq) return;
    state.data = res;
    state.query = query;
    render();
  } catch (e) {
    if (seq !== state.reqSeq) return;
    $('err').textContent = `Échec : ${e.message}. Essayez un SIREN à 9 chiffres (ex. 947870697) ou choisissez un cas ci-dessus.`;
    $('err').hidden = false;
    $('source-hint').textContent = 'Aucune donnée chargée.';
  } finally {
    if (seq === state.reqSeq) {
      btn.disabled = false;
      btn.textContent = 'Analyser';
    }
  }
}

/* ------------------------------------------------------------------ */
/* Rendu                                                               */
/* ------------------------------------------------------------------ */

function render() {
  if (!state.data) return;
  const { business, market, provenance, fetchedAt, snapshotCapturedAt, liveError } = state.data;
  const declared = readDeclared();
  const today = new Date().toISOString().slice(0, 10);
  const out = buildDeliverable(business, market, declared, today);
  state.out = out;

  renderSourceHint();
  renderCandidates();
  renderIdentity(out);
  renderKpis(out);
  renderAudit(out);
  renderPage(out);
  renderFiche(out);
  renderAvis(out);
  renderJsonLd(out);
}

function renderSourceHint() {
  const { provenance, fetchedAt, snapshotCapturedAt, business, liveError } = state.data;
  const el = $('source-hint');
  if (provenance === 'live') {
    const t = fetchedAt ? new Date(fetchedAt).toLocaleTimeString('fr-FR') : '';
    const f = state.data.filter;
    const filterTxt = f
      ? ` Recherche bornée à ${f.type === 'code_commune' ? `la commune de ${esc(f.label || f.value)}` : `le code postal ${esc(f.value)}`}.`
      : '';
    el.innerHTML = `<span class="badge ok">API INSEE en direct</span> identité, adresse, NAF et concurrence relues à ${esc(t)}.${filterTxt}
      Géocodage BAN : score ${business.geoScore != null ? esc(Number(business.geoScore).toFixed(3)) : 'indisponible'}.`;
  } else {
    el.innerHTML = `<span class="badge warn">instantané du ${esc(fullDate(snapshotCapturedAt))}</span>
      API injoignable${liveError ? ` (${esc(liveError)})` : ''} : les données affichées viennent de l’instantané réel capturé le 07/12/2026.`;
  }
}

/**
 * Liste de candidats pour une recherche par nom : l'API INSEE renvoie des homonymes
 * et des enseignes d'autres régions, on ne choisit donc pas à la place de l'utilisateur
 * sans le dire. Chaque ligne est analysable d'un clic, par SIREN.
 */
function renderCandidates() {
  const box = $('candidates');
  const q = String(state.query || '');
  const list = (state.data && state.data.candidates) || [];
  const isSiren = /^\d{9}$/.test(q.trim());
  if (isSiren || list.length < 2) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const shown = list.slice(0, 6);
  const picked = state.data.business && state.data.business.siren;
  box.innerHTML = `
    <p class="hint"><strong>${list.length} établissement${list.length > 1 ? 's' : ''} trouvé${list.length > 1 ? 's' : ''}</strong>
      pour « ${esc(q)} » — vérifiez que c'est le bon avant de lire l'audit :</p>
    <ul class="cand-list">
      ${shown.map((c) => `
        <li${c.siren === picked ? ' class="on"' : ''}>
          <button type="button" data-siren="${esc(c.siren)}">
            <strong>${esc(c.name || c.legalName)}</strong>
            <span>${esc(c.city)}${c.postcode ? ` (${esc(c.postcode)})` : ''} · NAF ${esc(c.naf || 'n/d')} · SIREN ${esc(c.siren)}</span>
          </button>
        </li>`).join('')}
    </ul>`;
  box.hidden = false;
}

function renderIdentity(out) {
  const b = out.business;
  const comp = out.compliance;
  const years = b.creation ? Math.floor((Date.now() - new Date(b.creation).getTime()) / (365.25 * 864e5)) : null;
  $('identity').innerHTML = `
    <h2>${esc(b.name)}</h2>
    <p class="meta">${esc(b.address)} · SIREN ${esc(b.siren || 'non résolu')} · NAF ${esc(b.naf || 'n/d')}${b.naf25 ? ` (NAF 2025 : ${esc(b.naf25)})` : ''}${years != null ? ` · ${years} an${years > 1 ? 's' : ''} d’activité` : ''}</p>
    <div class="badges">
      <span class="badge">${esc(b.city)}${b.dept ? ` (${esc(b.dept)})` : ''}</span>
      <span class="badge">effectif ${esc(b.effectifLabel || EFFECTIF_LABELS[b.effectif] || 'non renseigné')}</span>
      <span class="badge ${comp.allowed ? 'ok' : 'bad'}">${comp.allowed ? 'prospection possible sous conditions' : 'prospection interdite (opposition au démarchage)'}</span>
      <span class="badge ${out.audit.band === 'correcte' ? 'ok' : out.audit.band === 'fragile' ? 'warn' : 'bad'}">audit ${esc(out.audit.band)}</span>
    </div>
    ${comp.allowed ? '' : `<div class="note bad"><strong>Garde-fou :</strong> ${esc(comp.detail)}</div>`}`;
}

function renderKpis(out) {
  const a = out.audit;
  const m = out.market || {};
  const b = out.business;
  const years = b.creation ? Math.floor((Date.now() - new Date(b.creation).getTime()) / (365.25 * 864e5)) : null;
  $('kpis').innerHTML = `
    <div class="kpi band-${esc(a.band)}">
      <div class="v">${esc(a.score)}<small> / 100</small></div>
      <div class="k">Score d’audit · ${esc(a.band)}</div>
    </div>
    <div class="kpi">
      <div class="v">${m.competitorsTotal != null ? esc(nf.format(m.competitorsTotal)) : 'n/d'}</div>
      <div class="k">Unités légales du même NAF à ${esc(b.city)}</div>
    </div>
    <div class="kpi">
      <div class="v">${years != null ? `${years}<small> ans</small>` : 'n/d'}</div>
      <div class="k">Ancienneté au registre</div>
    </div>
    <div class="kpi">
      <div class="v">${out.kit.photos.length}<small> photos</small></div>
      <div class="k">Emplacements de photos préparés</div>
    </div>`;
}

function barClass(score) {
  return score >= 7 ? '' : score >= 4 ? 'mid' : 'low';
}

function normQuery(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/* Position dans Google Maps : ce qui est MESURÉ (relevé horodaté, capture + SHA-256,
   produit par scripts/releve_maps.py et sérialisé par scripts/build_positions.py) est
   affiché séparément de ce qui reste À MESURER. Aucune position n'est inventée : une
   requête sans relevé est « à mesurer », une cible absente de la liste est « absente ». */
function renderPosition(out) {
  const siren = String(out.business.siren || '');
  const rel = state.positions && state.positions.parSiren ? state.positions.parSiren[siren] : null;
  const methode = state.positions && state.positions.methode;
  const methodNote = methode
    ? `<p class="ev">Méthode : ${esc(methode.titre)} — mode opératoire <code>${esc(methode.mode_operatoire)}</code>.
       ${esc(methode.limite)}.${state.positions.genere ? ` Relevés sérialisés le ${esc(state.positions.genere)}.` : ''}</p>`
    : '';

  const mesures = rel ? rel.requetes.filter((r) => !r.nominative) : [];
  const mesureesNorm = new Set(mesures.map((r) => normQuery(r.requete)));
  const aMesurer = out.kit.queries.filter((q) => !mesureesNorm.has(normQuery(q)));
  const nominatives = rel ? rel.requetes.filter((r) => r.nominative) : [];
  // Une position absente n'a pas le même sens selon le statut : « absente » = la cible
  // a été cherchée et n'est pas dans la liste ; « non attribuable » = la fiche n'a pas pu
  // être identifiée (nom/adresse non concordants), donc l'absence n'est PAS prouvée.
  const nonAttribuees = mesures.filter((r) => r.statut === 'non_attribuee').length;
  const posCell = (r) => {
    if (r.position) return `<b>${esc(r.position)}</b>`;
    if (r.statut === 'non_attribuee') return '<b title="la fiche n\'a pas pu être identifiée dans la liste : absence non prouvée">non attribuable</b>';
    if (r.statut === 'absente') return '<b>absente</b>';
    return '<b>à mesurer</b>';
  };
  const shaCell = (s) => {
    const v = String(s || '');
    if (!v) return '<span class="ev">empreinte manquante</span>';
    return `${esc(v.slice(0, 12))}…<br><span class="ev">${v.length} car.</span>`;
  };

  const rows = mesures.map((r) => `
    <tr>
      <td data-label="Requête mesurée">${esc(r.requete)}</td>
      <td class="num" data-label="Position">${posCell(r)}</td>
      <td class="num" data-label="Résultats examinés">${esc(r.nb_examines)}</td>
      <td data-label="Top 3 au moment de la capture">${(r.top3 || []).map((n, i) => `${i + 1}. ${esc(n)}`).join(' · ')}</td>
      <td data-label="Capture (UTC, SHA-256)"><code>${esc(r.capture)}</code><br>
        <span class="ev">${esc((r.utc || '').slice(11, 19))} UTC · ${shaCell(r.sha256)}</span></td>
    </tr>`).join('');

  const mesureBlock = mesures.length
    ? `<h4>Mesuré — relevé de ${esc(rel.mois)} (${mesures.length} requête${mesures.length > 1 ? 's' : ''} métier, capture horodatée)</h4>
       <table class="crit">
         <thead><tr><th>Requête mesurée</th><th>Position</th><th>Résultats examinés</th><th>Top 3 au moment de la capture</th><th>Capture (UTC, SHA-256)</th></tr></thead>
         <tbody>${rows}</tbody>
       </table>
       ${nominatives.length ? `<p class="ev">Recherche nominative (${esc(nominatives.map((n) => n.requete).join(', '))}) : ${esc(nominatives.map((n) => `${n.nb_examines} résultats examinés, cible ${n.position ? `en position ${n.position}` : 'absente'}`).join(' ; '))}.</p>` : ''}
       ${nonAttribuees ? `<p class="ev"><b>${nonAttribuees} requête${nonAttribuees > 1 ? 's' : ''} non attribuable${nonAttribuees > 1 ? 's' : ''} :</b> la fiche n'a pas pu être identifiée dans la liste (nom et adresse non concordants), donc
         l'absence n'est pas prouvée — ce n'est pas une position, et ce n'est pas un « 0 ».</p>` : ''}
       ${(rel.rejets || []).length ? `<p class="ev"><b>${rel.rejets.length} mesure${rel.rejets.length > 1 ? 's' : ''} écartée${rel.rejets.length > 1 ? 's' : ''} et conservée${rel.rejets.length > 1 ? 's' : ''} comme telle${rel.rejets.length > 1 ? 's' : ''} :</b>
         ${esc(rel.rejets.map((x) => `${x.requete} (${x.raison})`).join(' ; '))}</p>` : ''}
       <p class="ev">Session : ${esc(rel.session || 'anonyme')} · centre ${esc(rel.centre)} au zoom ${esc(rel.zoom)}.</p>`
    : `<p class="ev"><b>Aucun relevé pour cet établissement.</b> Les requêtes ci-dessous n'ont pas été mesurées : elles sont « à mesurer », pas « position 0 ».</p>`;

  const aMesurerBlock = aMesurer.length
    ? `
    <h4>À mesurer — ${aMesurer.length} requête${aMesurer.length > 1 ? 's' : ''} du kit sans relevé</h4>
    <table class="crit">
      <thead><tr><th>Requête cible</th><th>Statut</th><th>Ce qui sera relevé</th></tr></thead>
      <tbody>${aMesurer.map((q) => `
        <tr><td data-label="Requête cible">${esc(q)}</td>
            <td data-label="Statut"><span class="src declared">à mesurer</span></td>
            <td data-label="Ce qui sera relevé">position de la cible, 3 concurrents nommés, capture horodatée</td></tr>`).join('')}
      </tbody>
    </table>`
    : `
    <h4>À mesurer — aucune</h4>
    <p class="ev">Les ${esc(out.kit.queries.length)} requêtes du kit sont toutes couvertes par le relevé ci-dessus :
      aucune ne reste « à mesurer ». Une position n'est affichée que si sa capture et son empreinte existent.</p>`;

  return `
    <h3>Position dans Google Maps : mesuré, puis à mesurer</h3>
    ${methodNote}
    ${mesureBlock}
    ${aMesurerBlock}`;
}

function renderAudit(out) {
  const a = out.audit;
  // Chaque cellule porte son en-tête en data-label : sous 640 px la table devient une
  // liste de cartes (CSS) et l'intitulé de colonne reste lisible sans ligne d'en-tête.
  const rows = a.criteria.map((c) => `
    <tr>
      <td data-label="Critère et preuve">${esc(c.label)}<span class="ev">${esc(c.evidence || '')}</span></td>
      <td class="num" data-label="Note">${esc(c.score)}/10<div class="bar ${barClass(c.score)}"><i style="width:${Math.max(0, Math.min(100, c.score * 10))}%"></i></div></td>
      <td class="num" data-label="Points">${esc(c.points)} / ${esc(c.max)}</td>
      <td class="srccell" data-label="Source"><span class="src ${esc(c.source)}">${esc(c.sourceLabel)}</span></td>
    </tr>`).join('');

  const fixes = a.fixes.map((f) => `
    <li><strong>${esc(f.text)}</strong> <span class="gain">+${esc(f.gain)} pt${f.gain > 1 ? 's' : ''}</span><br>
      <span class="ev">critère : ${esc(f.criterion)}</span></li>`).join('');

  // « Ce que cet audit ne mesure pas » suit ce que la démo publie réellement : avec un relevé
  // existant, écrire que la position n'est pas mesurée se contredit à l'écran (défaut du 08/12/2026).
  const relPos = state.positions && state.positions.parSiren
    ? state.positions.parSiren[String(out.business.siren || '')]
    : null;
  const positionMesuree = !!(relPos && (relPos.requetes || []).some((r) => !r.nominative));
  const notMeasured = a.notMeasured
    .map((n) => (n.id === 'google-position' && positionMesuree
      ? {
          label: 'Position sur la page de résultats google.fr (hors Google Maps)',
          why: 'La mesure se fait sur Google Maps en session anonyme, pas sur google.fr qui bloque cette IP ; l’ordre du pack local varie d’une session à l’autre, donc deux relevés ne se comparent pas comme une progression.',
        }
      : n))
    .map((n) => `<li><strong>${esc(n.label)}</strong> — ${esc(n.why)}</li>`)
    .join('');

  $('panel-audit').innerHTML = `
    <div class="toolbar">
      <button class="btn btn-s" type="button" ${copyKey('audit-md', auditMarkdown(out))}>Copier le rapport (Markdown)</button>
      <button class="btn btn-x" type="button" data-download="audit">Télécharger audit.md</button>
      <button class="btn btn-x" type="button" data-download="json">Télécharger les données (JSON)</button>
      <span class="spacer"></span>
      <span class="badge">pondération contrôlée : ${esc(a.weightsTotal)} / 100</span>
    </div>

    <h3>Les ${esc(a.criteria.length)} critères, notés et pondérés</h3>
    <table class="crit">
      <thead><tr><th>Critère et preuve</th><th>Note</th><th>Points</th><th>Source</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <h3>${esc(a.fixes.length)} correctifs, classés par points gagnables</h3>
    <ol class="fixes">${fixes}</ol>

    ${renderPosition(out)}

    <h3>Ce que cet audit ne mesure pas</h3>
    <ul class="tight">${notMeasured}</ul>

    <div class="note">
      <strong>Comment lire le score :</strong> 14 pts identité légale et 14 pts pression concurrentielle viennent de l’API publique ;
      12 pts NAP, 12 pts horaires, 10 pts photos, 10 pts description et 20 pts avis viennent de ce que le client déclare.
      Un score n’est donc pas une note Google : c’est l’écart entre ce qui est vérifiable et ce qui manque.
    </div>`;
}

function renderPage(out) {
  const s = out.seo;
  const ldCount = (out.page.match(/application\/ld\+json/g) || []).length;
  $('panel-page').innerHTML = `
    <div class="toolbar">
      <button class="btn btn-s" type="button" data-open-tab="1">Ouvrir en plein écran</button>
      <button class="btn btn-x" type="button" data-download="page">Télécharger la page (.html)</button>
      <button class="btn btn-s" type="button" ${copyKey('page-html', out.page)}>Copier le HTML</button>
    </div>
    <p class="hint" style="margin:0 0 12px">
      Page autonome (un seul fichier, aucune dépendance), mobile, avec bandeau de démonstration.
      Titre ${esc(s.titleLen)}/60 caractères · description ${esc(s.descLen)}/155 · ${esc(ldCount)} bloc JSON-LD LocalBusiness.
    </p>
    <iframe class="preview" title="Aperçu de la page locale générée" srcdoc="${esc(out.page)}"></iframe>`;
}

function renderFiche(out) {
  const k = out.kit;
  const attrs = k.attributes.map((a) => `<li>${esc(a)}</li>`).join('');
  const svcs = k.services.map((s) => `<li>${esc(s)}</li>`).join('');
  const photos = k.photos.map((p) => `
    <tr><td class="num">${p.slot}</td><td><code>${esc(p.filename)}</code></td><td>${esc(p.alt)}</td><td>${esc(p.subject)}</td></tr>`).join('');
  const posts = k.posts.map((p) => `
    <div class="post">
      <span class="when">${esc(p.date)} · ${esc(p.month)}</span>
      <p>${esc(p.body)}</p>
      <p class="hint" style="margin:6px 0 0">Bouton : ${esc(p.cta)}</p>
    </div>`).join('');
  const queries = k.queries.map((q) => `<li>${esc(q)}</li>`).join('');

  $('panel-fiche').innerHTML = `
    <div class="toolbar">
      <button class="btn btn-s" type="button" ${copyKey('kit-md', kitMarkdown(out))}>Copier le kit (Markdown)</button>
      <button class="btn btn-x" type="button" data-download="kit">Télécharger le kit (.md)</button>
    </div>

    <h3>Description de la fiche <span class="badge">${esc(k.descriptionLength)} / ${esc(k.descriptionMax)} caractères</span></h3>
    <p>${esc(k.description)}</p>

    <h3>Catégories et attributs</h3>
    <p><strong>Principale :</strong> ${esc(k.primaryCategory)}<br>
      <strong>Secondaires :</strong> ${esc(k.secondaryCategories.join(' · '))}</p>
    <ul class="chips">${attrs}</ul>

    <h3>Prestations (10)</h3>
    <ol class="svc-list">${svcs}</ol>

    <h3>Photos à produire, déjà nommées et décrites</h3>
    <table class="kit">
      <thead><tr><th>#</th><th>Fichier</th><th>Texte alternatif</th><th>Sujet à photographier</th></tr></thead>
      <tbody>${photos}</tbody>
    </table>

    <h3>4 publications du premier mois</h3>
    ${posts}

    <h3>Requêtes locales à mesurer (manuellement, sans historique)</h3>
    <ul class="tight">${queries}</ul>

    <h3>Lien et téléphone à renseigner</h3>
    <p>Site : ${esc(k.website)}<br>Téléphone : ${esc(k.phone)}<br>Lien de rendez-vous : ${esc(k.appointmentUrl)}</p>`;
}

function renderAvis(out) {
  const replies = new Map(out.replies.map((r) => [r.reviewId, r.reply]));
  const blocks = SAMPLE_REVIEWS.map((r) => `
    <div class="review">
      <div class="who"><strong>${esc(r.author)}</strong><span class="stars" aria-label="note ${r.rating} sur 5">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
      <blockquote>${esc(r.text)}</blockquote>
      <div class="reply"><b>Réponse générée</b>${esc(replies.get(r.id) || '')}</div>
      <div class="toolbar" style="margin:8px 0 0">
        <button class="btn btn-x" type="button" ${copyKey(`reply-${r.id}`, replies.get(r.id) || '')}>Copier cette réponse</button>
      </div>
    </div>`).join('');

  $('panel-avis').innerHTML = `
    <div class="note warn"><strong>Avis fictifs.</strong> Ces 5 avis ont été écrits pour la démonstration : ils ne proviennent d’aucune fiche Google et ne sont présentés à personne comme réels. Le texte des réponses, lui, est réellement généré à partir de la note et des mots-clés de l’avis.</div>
    <div class="toolbar">
      <button class="btn btn-s" type="button" ${copyKey('replies-md', repliesMarkdown(out))}>Copier les 5 réponses (Markdown)</button>
    </div>
    ${blocks}`;
}

function validateJsonLd(obj) {
  const checks = [
    ['@context schema.org', obj['@context'] === 'https://schema.org'],
    ['type métier reconnu (LocalBusiness)', typeof obj['@type'] === 'string' && obj['@type'].length > 2],
    ['nom', Boolean(obj.name)],
    ['adresse postale complète', Boolean(obj.address && obj.address.streetAddress && obj.address.addressLocality)],
    ['coordonnées géographiques', Boolean(obj.geo && obj.geo.latitude && obj.geo.longitude)],
    ['téléphone', Boolean(obj.telephone)],
    ['horaires', Array.isArray(obj.openingHoursSpecification) && obj.openingHoursSpecification.length > 0],
    ['SIREN', Boolean(obj.identifier && obj.identifier.value)],
  ];
  return checks;
}

function renderJsonLd(out) {
  // Le JSON-LD réellement publié est re-extrait de la page HTML, puis re-parsé :
  // si la page est cassée (échappement, injection), ce test le voit.
  const m = out.page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let parsed = null;
  let parseError = null;
  try {
    parsed = JSON.parse((m ? m[1] : '').replace(/\\u003c/g, '<').replace(/\\u003e/g, '>'));
  } catch (e) {
    parseError = String(e.message);
  }
  const checks = parsed ? validateJsonLd(parsed) : [];
  const okCount = checks.filter(([, ok]) => ok).length;

  $('panel-jsonld').innerHTML = `
    <div class="toolbar">
      <button class="btn btn-s" type="button" ${copyKey('ld', JSON.stringify(parsed || out.jsonLd, null, 2))}>Copier le JSON-LD</button>
      <span class="spacer"></span>
      <span class="badge ${parseError ? 'bad' : 'ok'}">${parseError ? 'JSON invalide' : `re-parsé depuis la page : ${okCount}/${checks.length} contrôles OK`}</span>
    </div>
    <p class="hint" style="margin:0 0 10px">Ce bloc a été extrait du code HTML généré puis re-parsé. C’est ce même bloc qui est placé dans <code>&lt;script type="application/ld+json"&gt;</code> de la page livrée.</p>
    <ul class="checks">
      ${checks.map(([label, ok]) => `<li><span class="${ok ? 'yes' : 'no'}">${ok ? '✓' : '✕'}</span> ${esc(label)}</li>`).join('')}
      ${parseError ? `<li><span class="no">✕</span> erreur de parsing : ${esc(parseError)}</li>` : ''}
    </ul>
    <pre class="code">${esc(JSON.stringify(parsed || out.jsonLd, null, 2))}</pre>`;
}

/* ------------------------------------------------------------------ */
/* Exports Markdown / JSON                                             */
/* ------------------------------------------------------------------ */

function provenanceLine(out) {
  const d = state.data;
  if (!d) return '';
  return d.provenance === 'live'
    ? `Données : API Recherche d’entreprises (INSEE/RNE) interrogée en direct le ${new Date().toLocaleString('fr-FR')}, géocodage BAN ${d.business.geoScore != null ? Number(d.business.geoScore).toFixed(3) : 'n/d'}.`
    : `Données : instantané réel capturé le ${fullDate(d.snapshotCapturedAt)} (API indisponible pendant la génération${d.liveError ? ` : ${d.liveError}` : ''}).`;
}

function auditMarkdown(out) {
  const b = out.business;
  const a = out.audit;
  const lines = [];
  lines.push(`# Audit de présence locale — ${b.name}`);
  lines.push('');
  lines.push(`- Adresse : ${b.address}`);
  lines.push(`- SIREN : ${b.siren || 'n/d'} · NAF : ${b.naf || 'n/d'} · Commune : ${b.city}`);
  lines.push(`- Généré le : ${out.generatedAt}`);
  lines.push(`- **Score : ${a.score}/100 (${a.band})**`);
  lines.push(`- ${provenanceLine(out)}`);
  lines.push('');
  lines.push('## Critères');
  lines.push('');
  lines.push('| Critère | Note | Points | Source | Preuve |');
  lines.push('|---|---|---|---|---|');
  for (const c of a.criteria) {
    lines.push(`| ${c.label} | ${c.score}/10 | ${c.points}/${c.max} | ${c.sourceLabel} | ${(c.evidence || '').replace(/\|/g, '\\|')} |`);
  }
  lines.push('');
  lines.push('## Correctifs priorisés');
  lines.push('');
  a.fixes.forEach((f) => lines.push(`${f.rank}. ${f.text} **(+${f.gain} pt)** — critère : ${f.criterion}`));
  lines.push('');
  lines.push('## Non mesuré (et pourquoi)');
  lines.push('');
  a.notMeasured.forEach((n) => lines.push(`- **${n.label}** — ${n.why}`));
  lines.push('');
  lines.push('## Conformité prospection');
  lines.push('');
  lines.push(`- ${out.compliance.title} : ${out.compliance.detail}`);
  lines.push('');
  lines.push('---');
  lines.push('Démo EX-COMPANY. Avis d’exemple fictifs. Aucune garantie de position dans Google.');
  return lines.join('\n');
}

function kitMarkdown(out) {
  const b = out.business;
  const k = out.kit;
  const lines = [];
  lines.push(`# Kit de fiche Google — ${b.name}`);
  lines.push('');
  lines.push(`Généré le ${out.generatedAt}. Source identité : INSEE/RNE (SIREN ${b.siren || 'n/d'}).`);
  lines.push('');
  lines.push(`## Description (${k.descriptionLength}/${k.descriptionMax} caractères)`);
  lines.push('');
  lines.push(k.description);
  lines.push('');
  lines.push('## Catégories');
  lines.push('');
  lines.push(`- Principale : ${k.primaryCategory}`);
  k.secondaryCategories.forEach((c) => lines.push(`- Secondaire : ${c}`));
  lines.push('');
  lines.push('## Attributs');
  lines.push('');
  k.attributes.forEach((a) => lines.push(`- ${a}`));
  lines.push('');
  lines.push('## Prestations');
  lines.push('');
  k.services.forEach((s) => lines.push(`- ${s}`));
  lines.push('');
  lines.push('## Photos (sujet, nom de fichier, texte alternatif)');
  lines.push('');
  k.photos.forEach((p) => lines.push(`${p.slot}. ${p.subject} — \`${p.filename}\` — alt : « ${p.alt} »`));
  lines.push('');
  lines.push('## Publications du premier mois');
  lines.push('');
  k.posts.forEach((p) => {
    lines.push(`### ${p.date} — ${p.month}`);
    lines.push('');
    lines.push(p.body);
    lines.push('');
    lines.push(`Bouton : ${p.cta}`);
    lines.push('');
  });
  lines.push('## Requêtes locales à mesurer');
  lines.push('');
  k.queries.forEach((q) => lines.push(`- ${q}`));
  lines.push('');
  lines.push('## À renseigner');
  lines.push('');
  lines.push(`- Site : ${k.website}`);
  lines.push(`- Téléphone : ${k.phone}`);
  lines.push(`- Lien de rendez-vous : ${k.appointmentUrl}`);
  return lines.join('\n');
}

function repliesMarkdown(out) {
  const replies = new Map(out.replies.map((r) => [r.reviewId, r.reply]));
  const lines = [`# Réponses aux avis — ${out.business.name}`, ''];
  lines.push('> Les avis ci-dessous sont FICTIFS (démonstration). Les réponses sont générées par l’outil.');
  lines.push('');
  SAMPLE_REVIEWS.forEach((r) => {
    lines.push(`## ${r.author} — ${r.rating}/5`);
    lines.push('');
    lines.push(`> ${r.text}`);
    lines.push('');
    lines.push(replies.get(r.id) || '');
    lines.push('');
  });
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Événements                                                          */
/* ------------------------------------------------------------------ */

function bind() {
  $('analyse').addEventListener('click', () => {
    const q = $('query').value.trim();
    if (q) analyse(q);
  });
  $('query').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = $('query').value.trim();
      if (q) analyse(q);
    }
  });
  $('preset').addEventListener('change', () => {
    const c = state.cases.find((x) => String(x.business.siren) === $('preset').value);
    if (!c) return;
    $('query').value = c.business.siren;
    state.query = c.business.siren;
    state.data = {
      business: c.business, market: c.market, provenance: 'snapshot',
      snapshotCapturedAt: state.snapshotCapturedAt,
    };
    render();
    analyse(c.business.siren);
  });

  // Choix explicite parmi les homonymes d'une recherche par nom.
  $('candidates').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-siren]');
    if (!b) return;
    $('query').value = b.dataset.siren;
    analyse(b.dataset.siren);
  });

  // Toute saisie déclarée recalcule le livrable (léger : uniquement des fonctions pures).
  let timer = null;
  document.querySelectorAll('.side input').forEach((el) => {
    el.addEventListener('input', () => {
      if (!state.data) return;
      clearTimeout(timer);
      timer = setTimeout(render, 220);
    });
  });

  // Onglets
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => {
        const on = x === t;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', String(on));
      });
      document.querySelectorAll('.panel-tab').forEach((p) => {
        p.hidden = p.id !== `panel-${t.dataset.tab}`;
      });
    });
  });

  // Boutons générés dynamiquement (copie, téléchargement, ouverture)
  document.querySelector('main').addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      copyFrom(copyBtn.getAttribute('data-copy'));
      return;
    }
    const dl = e.target.closest('[data-download]');
    if (dl && state.out) {
      const slug = out_slug(state.out.business);
      if (dl.dataset.download === 'audit') download(`${slug}-audit.md`, auditMarkdown(state.out), 'text/markdown;charset=utf-8');
      if (dl.dataset.download === 'kit') download(`${slug}-kit-fiche-google.md`, kitMarkdown(state.out), 'text/markdown;charset=utf-8');
      if (dl.dataset.download === 'page') download(`${slug}-page-locale.html`, state.out.page, 'text/html;charset=utf-8');
      if (dl.dataset.download === 'json') download(`${slug}-livrable.json`, JSON.stringify({ business: state.out.business, market: state.out.market, declared: state.out.declared, audit: state.out.audit, kit: state.out.kit, replies: state.out.replies, generatedAt: state.out.generatedAt }, null, 2), 'application/json;charset=utf-8');
      return;
    }
    if (e.target.closest('[data-open-tab]') && state.out) {
      const url = URL.createObjectURL(new Blob([state.out.page], { type: 'text/html' }));
      window.open(url, '_blank', 'noopener');
    }
  });
}

function out_slug(b) {
  return String(b.name || 'entreprise').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
}

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */

async function init() {
  bind();
  const snap = await loadSnapshot();
  state.snapshotCapturedAt = snap.capturedAt;
  state.cases = snap.entries || [];
  // Relevés de position mesurés : chargés une fois, tolérants à l'absence du fichier.
  state.positions = await loadPositions();

  const sel = $('preset');
  sel.innerHTML = state.cases.map((c) => {
    const fam = c.why ? ` — ${c.why.split(' — ')[0]}` : '';
    return `<option value="${esc(c.business.siren)}">${esc(c.business.name)} · ${esc(c.business.city)}${esc(fam)}</option>`;
  }).join('');

  // Premier cas chargé d'office : la démo montre un vrai résultat sans clic.
  const first = state.cases[0];
  if (first) {
    $('query').value = first.business.siren;
    state.data = { business: first.business, market: first.market, provenance: 'snapshot', snapshotCapturedAt: snap.capturedAt };
    render();
    analyse(first.business.siren); // tentative en direct, remplace l'instantané si l'API répond
  } else {
    $('source-hint').textContent = 'Instantané indisponible : saisissez un SIREN.';
  }
}

init();
