/**
 * checks.mjs — contrôles STATIQUES des fichiers publiés (aucune dépendance, aucun réseau).
 *
 *   node checks.mjs          (depuis products/presence-locale/ ou depuis presence-locale/ du dépôt public)
 *
 * Vérifie, sur les fichiers tels qu'ils sont servis :
 *   1. chaque `href`/`src` relatif de index.html existe réellement ;
 *   2. aucune ressource externe (http/https) n'est chargée → la promesse « coût 0, aucun CDN »
 *      tient même si un jour un tiers devient payant ;
 *   3. le graphe des imports ES est complet (un import manquant casse la démo en silence,
 *      seulement au chargement dans le navigateur) ;
 *   4. aucun secret apparent dans les fichiers publics.
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = dirname(fileURLToPath(import.meta.url));
const htmlDir = existsSync(resolve(base, 'web/index.html')) ? resolve(base, 'web') : base;
const fail = [];

/* 1 + 2. Références de la page d'entrée */
const entry = resolve(htmlDir, 'index.html');
if (!existsSync(entry)) fail.push(`entrée manquante : ${relative(base, entry)}`);
const html = readFileSync(entry, 'utf8');
const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((u) => !/^(https?:|mailto:|tel:|#|data:)/.test(u));
for (const u of refs) {
  if (!existsSync(resolve(htmlDir, u.replace(/^\.\//, '')))) fail.push(`référence cassée dans index.html : ${u}`);
}
const external = [...html.matchAll(/<(script|link|img|iframe|source|video|audio)\b[^>]*?(?:src|href)="(https?:\/\/[^"]+)"/gi)].map((m) => m[2]);
if (external.length) fail.push(`ressource externe chargée par la page : ${external.join(', ')}`);

/* Les liens sortants (<a href>) sont permis : ils ne chargent rien. On vérifie
   seulement qu'ils pointent vers un dépôt public, pas vers un dépôt privé. */
const repoLinks = [...html.matchAll(/<a\b[^>]*href="(https?:\/\/github\.com\/[^"]+)"/gi)].map((m) => m[1]);
for (const l of repoLinks) {
  if (l.includes('/ex-company/tree') || /github\.com\/pierreospro\/ex-company\/?$/.test(l)) {
    fail.push(`lien vers le dépôt privé dans une page publique : ${l}`);
  }
}

/* 3. Graphe des imports ES */
const jsFiles = new Set();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = resolve(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.js')) jsFiles.add(p);
  }
};
walk(htmlDir);
let importCount = 0;
for (const file of jsFiles) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
    importCount += 1;
    if (!existsSync(resolve(dirname(file), m[1]))) fail.push(`${relative(base, file)} importe ${m[1]} (absent)`);
  }
}

/* 4. Secrets apparents */
const secretPattern = /(api[_-]?key|secret|password|bearer|token)\s*[:=]\s*["'][^"']{12,}["']/i;
for (const file of jsFiles) {
  if (secretPattern.test(readFileSync(file, 'utf8'))) fail.push(`secret potentiel dans ${relative(base, file)}`);
}
const dataDir = resolve(htmlDir, 'data');
if (existsSync(dataDir)) {
  for (const name of readdirSync(dataDir)) {
    if (secretPattern.test(readFileSync(resolve(dataDir, name), 'utf8'))) fail.push(`secret potentiel dans data/${name}`);
  }
}

/* 5. Affirmations publiques : la page nomme-t-elle les API qu'elle appelle vraiment ?
   sources.js est la seule source des URL réseau. Tout hôte qui y apparaît doit être nommé
   dans la page, sinon la page ment par omission sur ce qui sort du navigateur — c'est le
   défaut relevé le 08/12/2026 avec la phrase « aucun envoi de données ». */
const PUBLIC_HOST_LABEL = {
  'recherche-entreprises.api.gouv.fr': /INSEE|Recherche d.entreprises/i,
  'api-adresse.data.gouv.fr': /BAN|Adresse/i,
};
const FORBIDDEN_CLAIMS = [
  [/aucun envoi de donn[ée]es?/i, '« aucun envoi de données » : deux API publiques sont appelées'],
];
for (const [re, why] of FORBIDDEN_CLAIMS) if (re.test(html)) fail.push(why);

const sourcesFile = resolve(htmlDir, 'sources.js');
let apiHosts = 0;
if (existsSync(sourcesFile)) {
  const hosts = [...new Set(
    [...readFileSync(sourcesFile, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()),
  )];
  apiHosts = hosts.length;
  if (!hosts.length) fail.push('sources.js ne déclare aucune URL d’API : contrôle impossible');
  for (const h of hosts) {
    const label = PUBLIC_HOST_LABEL[h];
    if (!label) fail.push(`hôte appelé non documenté dans la page : ${h} (l’ajouter dans index.html)`);
    else if (!label.test(html)) fail.push(`la page ne nomme pas l’API ${h} qu’elle appelle`);
  }
}

/* 6. Position : le bloc « mesuré / à mesurer » doit être BRANCHÉ, pas seulement écrit.
   Défaut constaté le 08/12/2026 : renderPosition() existait mais n'était appelée nulle
   part et data/positions.json n'était jamais chargé — la démo affichait donc « aucun
   relevé » même quand un relevé existait. Ces contrôles empêchent la régression. */
const appFile = resolve(htmlDir, 'app.js');
const appSrc = existsSync(appFile) ? readFileSync(appFile, 'utf8') : '';
if (!appSrc) {
  fail.push('app.js absent : contrôle du branchement de la position impossible');
} else {
  const renderCalls = (appSrc.match(/renderPosition\s*\(/g) || []).length;
  if (!/import[\s\S]{0,200}loadPositions/.test(appSrc)) fail.push('app.js n’importe pas loadPositions() : data/positions.json ne serait jamais chargé');
  if (!/loadPositions\(\)/.test(appSrc)) fail.push('app.js n’appelle pas loadPositions() sans argument (chemin par défaut)');
  if (renderCalls < 2) fail.push('renderPosition() est définie mais jamais appelée : le bloc position ne s’affiche pas');
}
const positionsPath = resolve(dataDir, 'positions.json');
let positionsMesurees = 0;
if (!existsSync(positionsPath)) {
  fail.push('data/positions.json absent : la démo ne peut pas distinguer « mesuré » de « à mesurer »');
} else {
  let pos = null;
  try {
    pos = JSON.parse(readFileSync(positionsPath, 'utf8'));
  } catch (e) {
    fail.push(`data/positions.json illisible : ${e.message}`);
  }
  if (pos) {
    if (!pos.parSiren || typeof pos.parSiren !== 'object') fail.push('positions.json : clé parSiren manquante');
    if (!pos.genere) fail.push('positions.json : date de génération (genere) absente');
    if (!pos.methode || !pos.methode.mode_operatoire) fail.push('positions.json : mode opératoire non cité');
    const statuts = new Set(['mesuree', 'absente', 'non_attribuee']);
    let mesurees = 0;
    for (const [siren, entree] of Object.entries(pos.parSiren || {})) {
      for (const q of entree.requetes || []) {
        const id = `${siren}/${q.requete}`;
        if (!statuts.has(q.statut)) fail.push(`positions.json ${id} : statut inconnu « ${q.statut} »`);
        if (q.position === 0) fail.push(`positions.json ${id} : position 0 interdite (0 n’est pas une position)`);
        if (q.statut === 'mesuree') {
          mesurees += 1;
          if (!Number.isInteger(q.position) || q.position < 1) fail.push(`positions.json ${id} : statut mesurée sans position entière`);
          if (!/^[0-9a-f]{64}$/i.test(String(q.sha256 || ''))) fail.push(`positions.json ${id} : empreinte SHA-256 absente ou tronquée (position non prouvable)`);
          if (!q.capture) fail.push(`positions.json ${id} : capture absente`);
          if (!/^\d{4}-\d{2}-\d{2}T/.test(String(q.utc || ''))) fail.push(`positions.json ${id} : horodatage UTC absent`);
        }
        if (q.statut === 'non_attribuee' && q.position) fail.push(`positions.json ${id} : non attribuée mais position renseignée`);
      }
    }
    positionsMesurees = mesurees;
  }
}

/* 6. Affirmation publique sur la position : la page ne peut pas dire « aucune position
   mesurée » quand data/positions.json en publie. Défaut relevé le 08/12/2026 — la démo
   affichait un bloc « Mesuré » et, dans le même écran, « Aucune position Google mesurée ». */
if (positionsMesurees > 0) {
  if (/aucune position (google )?mesur/i.test(html)) {
    fail.push(`la page affirme « aucune position mesurée » alors que data/positions.json en publie ${positionsMesurees}`);
  }
  if (!/relev[ée][^.]{0,30}horodat/i.test(html)) {
    fail.push('la page ne dit pas que la position vient d’un relevé horodaté alors qu’elle en publie');
  }
  // Le panneau « Ce que cet audit ne mesure pas » est généré : sans traitement dynamique il
  // répète « position non mesurée » au-dessus d'un tableau de positions mesurées.
  if (!/positionMesuree/.test(readFileSync(resolve(htmlDir, 'app.js'), 'utf8'))) {
    fail.push('app.js ne traite pas « ce que cet audit ne mesure pas » selon l’existence d’un relevé (contradiction « position non mesurée »)');
  }
}

if (fail.length) {
  for (const f of fail) console.error(`ERREUR ${f}`);
  process.exit(1);
}
console.log(`OK ${refs.length} références locales, ${importCount} imports ES, ${jsFiles.size} fichiers JS`);
console.log('OK aucune ressource externe · aucun secret apparent');
console.log(`OK ${apiHosts} hôtes d’API appelés, tous nommés sur la page · aucune affirmation « aucun envoi »`);
console.log(`OK bloc position branché (loadPositions + renderPosition) · ${positionsMesurees} position(s) mesurée(s) prouvée(s) par capture + SHA-256`);
