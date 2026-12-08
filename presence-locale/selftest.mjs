/**
 * selftest.mjs — contrôle automatique des fichiers RÉELLEMENT déployés.
 *
 *   node selftest.mjs      (depuis products/presence-locale/ ou depuis presence-locale/ du dépôt public)
 *
 * Aucune dépendance, aucun réseau, aucun secret. Le script importe le moteur tel qu'il est
 * servi, le fait tourner sur une entreprise SYNTHÉTIQUE (étiquetée comme telle), puis vérifie
 * les invariants du livrable : poids = 100, 8 critères, JSON-LD re-parsable, description
 * ≤ 750 caractères, 4 publications, 5 réponses, garde-fou d'opposition, échappement d'un
 * nom piégé.
 *
 * Sert de garde-fou CI sur le dépôt public : si quelqu'un casse le moteur en ligne, le
 * workflow passe au rouge au lieu de laisser une démo cassée en production.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const enginePath = ['./engine.js', './web/engine.js']
  .map((p) => resolve(here, p))
  .find((p) => existsSync(p));
assert.ok(enginePath, 'moteur introuvable (ni ./engine.js ni ./web/engine.js)');

const engine = await import(enginePath);
const { buildDeliverable, normalizeDeclared, WEIGHTS_TOTAL, CRITERIA_SPEC, compliance, SAMPLE_REVIEWS, replyAll } = engine;

const checks = [];
const check = (label, fn) => {
  fn();
  checks.push(label);
};

/* Entreprise SYNTHÉTIQUE : aucun rapport avec un établissement réel, aucun client. */
const business = {
  siren: '000000000',
  siret: '00000000000000',
  name: 'Entreprise Synthétique <Test>',
  legalName: 'ENTREPRISE SYNTHETIQUE',
  naf: '43.22A',
  naf25: '43.22G',
  address: '1 RUE DU TEST 76000 ROUEN',
  street: '1 RUE DU TEST',
  postcode: '76000',
  city: 'Rouen',
  insee: '76540',
  dept: '76',
  region: '28',
  lat: '49.44',
  lon: '1.09',
  creation: '2023-01-02',
  etat: 'A',
  effectif: 'NN',
  effectifLabel: 'non renseigné',
  category: 'PME',
  etabCount: 1,
  opposition: false,
  geoScore: 0.97,
  geoLabel: '1 Rue du Test 76000 Rouen',
};
const market = { competitorsTotal: 150, sample: [] };
const declared = normalizeDeclared({
  phone: '02 61 91 00 00',
  hoursDays: 5,
  photos: 4,
  descriptionChars: 120,
  reviews: 12,
  rating: 4.4,
  replied: 3,
  hasCategory: true,
  emergency: true,
});
const TODAY = '2026-12-07';
const out = buildDeliverable(business, market, declared, TODAY);
const jsonLdBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];

check('poids = 100 sur 8 critères', () => {
  assert.equal(CRITERIA_SPEC.length, 8);
  assert.equal(WEIGHTS_TOTAL, 100);
  assert.equal(out.audit.weightsTotal, 100);
});

check('audit borné 0..100, preuve et source par critère', () => {
  assert.ok(out.audit.score >= 0 && out.audit.score <= 100, `score hors bornes : ${out.audit.score}`);
  assert.equal(out.audit.criteria.length, 8);
  for (const c of out.audit.criteria) {
    assert.ok(c.evidence && c.evidence.length > 3, `critère sans preuve : ${c.label}`);
    assert.ok(c.source && c.sourceLabel, `critère sans source : ${c.label}`);
    assert.ok(c.points >= 0 && c.points <= c.max, `points hors bornes : ${c.label}`);
  }
  assert.ok(out.audit.fixes.length > 0 && out.audit.fixes.length <= 10, 'correctifs hors 1..10');
  const gains = out.audit.fixes.map((f) => f.gain);
  assert.deepEqual(gains, [...gains].sort((a, b) => b - a), 'correctifs non triés par points gagnables');
});

check('page autonome : 1 seul JSON-LD, re-parsable, sans ressource externe', () => {
  const blocks = jsonLdBlocks(out.page);
  assert.equal(blocks.length, 1, `blocs JSON-LD : ${blocks.length}`);
  const data = JSON.parse(blocks[0][1]);
  assert.equal(data['@context'], 'https://schema.org');
  assert.ok(data['@type'], 'type métier absent');
  assert.ok(data.address && data.address.streetAddress, 'adresse absente du JSON-LD');
  assert.ok(data.openingHoursSpecification || data.openingHours, 'horaires absents du JSON-LD');
  assert.ok(!/<link[^>]+href="http/i.test(out.page), 'la page ne doit charger aucune ressource externe');
  assert.ok(!/<script(?![^>]*application\/ld\+json)/.test(out.page), 'script non prévu dans la page livrée');
});

check('nom piégé échappé (aucune injection script)', () => {
  const evil = buildDeliverable(
    { ...business, name: '</script><script>alert(1)</script>' },
    market, declared, TODAY,
  );
  assert.ok(!/<\/script><script>alert\(1\)<\/script>/.test(evil.page), 'injection brute possible');
  const blocks = jsonLdBlocks(evil.page);
  assert.equal(blocks.length, 1, 'un nom piégé peut casser la balise JSON-LD');
  JSON.parse(blocks[0][1]);
});

check('kit de fiche : description ≤ 750, ≥2 catégories, 10 emplacements photo, 4 publications', () => {
  const kit = out.kit;
  assert.ok(kit.description.length > 200 && kit.description.length <= 750,
    `description : ${kit.description.length} caractères`);
  assert.equal(kit.descriptionMax, 750);
  assert.ok(kit.secondaryCategories.length >= 1, 'aucune catégorie secondaire');
  assert.ok(kit.attributes.length >= 5, 'moins de 5 attributs');
  assert.ok(kit.services.length >= 5, 'moins de 5 prestations');
  assert.equal(kit.photos.length, 10, `emplacements photo : ${kit.photos.length}`);
  assert.equal(kit.queries.length, 5, `requêtes à mesurer : ${kit.queries.length}`);
  assert.equal(kit.posts.length, 4, `publications : ${kit.posts.length}`);
  for (const p of kit.posts) assert.ok(p.date >= TODAY, `publication datée avant aujourd'hui : ${p.date}`);
  for (const ph of kit.photos) assert.ok(/\.jpg$/.test(ph.filename) && ph.alt, 'photo sans nom/alt');
});

check('5 réponses aux avis, contextualisées', () => {
  assert.equal(SAMPLE_REVIEWS.length, 5);
  assert.equal(out.replies.length, 5);
  for (const r of out.replies) assert.ok(r.reply && r.reply.length > 40, 'réponse trop courte');
});

check('garde-fou opposition au démarchage (veto, pas avis)', () => {
  const vetoed = compliance({ ...business, opposition: true });
  const allowed = compliance({ ...business, opposition: false });
  assert.equal(vetoed.allowed, false, 'opposition ignorée');
  assert.equal(vetoed.level, 'block');
  assert.equal(allowed.allowed, true);
});

check('mesure non disponible déclarée, jamais inventée', () => {
  const ids = out.audit.notMeasured.map((n) => n.id);
  assert.ok(ids.includes('google-position'), 'la position Google doit être déclarée non mesurée');
  assert.ok(ids.includes('google-rating'), 'la note Google doit être déclarée non mesurée');
  for (const n of out.audit.notMeasured) assert.ok(n.why && n.why.length > 30, 'absence de motif');
});

/* Des affirmations PUBLIQUES doivent rester vraies. Ajouté après qu'ops-ex a relevé
   « aucun envoi de données » (faux : INSEE + BAN sont appelées) et « 34 points INSEE »
   (faux : 14 + 14 + 8 = 36). Ces contrôles cassent la CI si la formulation dérive. */
const asset = (...names) => names.map((p) => resolve(here, p)).find((p) => existsSync(p));
const htmlPath = asset('web/index.html', 'index.html');
const readmePath = asset('README.md');
const API_POINTS = CRITERIA_SPEC.filter((c) => c.source === 'api').reduce((s, c) => s + c.weight, 0);

check('page publique : ne prétend plus qu’aucune donnée ne sort du navigateur', () => {
  assert.ok(htmlPath, 'index.html introuvable');
  const html = readFileSync(htmlPath, 'utf8');
  assert.ok(
    !/aucun envoi de donn[ée]es?/i.test(html),
    '« aucun envoi de données » est faux : chaque analyse appelle deux API publiques',
  );
  assert.match(html, /INSEE/, 'la page doit nommer l’API INSEE/RNE qu’elle appelle réellement');
  assert.match(html, /BAN/, 'la page doit nommer l’API Adresse (BAN) qu’elle appelle réellement');
});

check(`README : total des points mesurés cohérent avec le moteur (${API_POINTS} via API)`, () => {
  const declared = WEIGHTS_TOTAL - API_POINTS;
  assert.ok(API_POINTS > 0 && declared > 0, 'aucun critère API ou aucun critère déclaré');
  if (!readmePath) return; // README non recopié avec la démo publiée : rien à confronter
  const md = readFileSync(readmePath, 'utf8');
  assert.ok(!/\b34 points\b/.test(md), `README annonce 34 points alors que le moteur en compte ${API_POINTS}`);
  assert.ok(
    new RegExp(`${API_POINTS} points[\\s\\S]{0,80}INSEE`).test(md),
    `README doit annoncer les ${API_POINTS} points issus de l'INSEE`,
  );
});

console.log(`OK ${checks.length} contrôles sur ${enginePath.replace(here, '.')}`);
for (const c of checks) console.log(`  OK ${c}`);
console.log(`   score synthétique : ${out.audit.score.toFixed(1)}/100 · ${out.audit.fixes.length} correctifs · ${out.kit.description.length} caractères de description`);
