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

if (fail.length) {
  for (const f of fail) console.error(`ERREUR ${f}`);
  process.exit(1);
}
console.log(`OK ${refs.length} références locales, ${importCount} imports ES, ${jsFiles.size} fichiers JS`);
console.log('OK aucune ressource externe · aucun secret apparent');
