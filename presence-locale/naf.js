/**
 * naf.js — table de correspondance NAF (INSEE) -> métier, catégories Google Business,
 * services, attributs, idées de photos, crochets éditoriaux.
 *
 * Source des libellés de catégories Google : noms de catégories réellement utilisés
 * dans Google Business Profile (relevés manuellement, pas d'API).
 * Source des codes NAF : nomenclature INSEE (API Recherche d'entreprises).
 *
 * Les seuils `densityRef` sont un ordre de grandeur observé à Rouen le 07/12/2026
 * sur l'API Recherche d'entreprises (130 à 580 unités légales par code postal pour
 * ces NAF). Ce sont des hypothèses de calibrage [H], documentées dans le README :
 * elles servent à comparer une commune à une autre, pas à prédire un classement.
 */

export const NAF_FAMILIES = {
  '43.22A': {
    metier: 'Plombier',
    metierFem: 'Plomberie',
    schemaType: 'Plumber',
    primaryCategory: 'Plombier',
    secondaryCategories: ['Entrepreneur de plomberie', 'Service de débouchage', 'Installateur de chauffage'],
    services: [
      'Dépannage fuite et engorgement',
      'Recherche de fuite non destructive',
      'Remplacement de chauffe-eau',
      'Installation de salle de bain',
      'Débouchage de canalisation',
      'Détartrage et entretien',
      'Rénovation de réseau d’eau',
      'Pose de robinetterie',
      'Mise aux normes de gaz',
      'Contrat d’entretien annuel',
    ],
    attributes: ['Intervention d’urgence', 'Devis gratuit', 'Sur rendez-vous', 'Cartes acceptées', 'Paiement mobile', 'Devis en ligne', 'Artisan local', 'Garantie décennale', 'Technicien certifié', 'Véhicule équipé'],
    photoIdeas: ['Camionnette avec logo devant une façade rouennaise', 'Technicien en intervention sur un ballon d’eau chaude', 'Salle de bain terminée, avant/après', 'Outils et caméra de recherche de fuite', 'Équipe devant l’atelier', 'Chantier de rénovation de canalisation', 'Vue du dépannage de nuit', 'Devis remis à un client', 'Détail d’un raccord neuf', 'Zone d’intervention sur une carte'],
    priceRange: '€€',
    seasonality: { 1: 'Dégâts des eaux et fuites liées au gel', 3: 'Entretien chaudière avant l’été', 6: 'Travaux de salle de bain avant les vacances', 9: 'Préparation chauffage avant l’hiver', 11: 'Urgences chauffage et gel' },
    densityRef: 140,
    queryPhrases: ['plombier {ville}', 'dépannage plomberie {ville}', 'fuite d’eau {ville}', 'chauffe-eau {ville}', 'plombier urgence 24h {ville}'],
  },
  '43.22B': {
    metier: 'Chauffagiste',
    metierFem: 'Chauffage et climatisation',
    schemaType: 'HVACBusiness',
    primaryCategory: 'Chauffagiste',
    secondaryCategories: ['Plombier', 'Installateur de climatisation', 'Installateur de chaudières'],
    services: ['Installation de chaudière', 'Entretien annuel de chaudière', 'Pompe à chaleur air/eau', 'Climatisation réversible', 'Plancher chauffant', 'Ramonage et conduit', 'Dépannage chauffage', 'Régulation et thermostat connecté', 'Entretien clim', 'Devis rénovation énergétique'],
    attributes: ['Intervention d’urgence', 'Devis gratuit', 'Sur rendez-vous', 'RGE', 'Technicien certifié', 'Cartes acceptées', 'Aides énergétiques accompagnées', 'Artisan local', 'Garantie décennale', 'Devis en ligne'],
    photoIdeas: ['Pompe à chaleur installée en façade', 'Chaudière murale neuve', 'Technicien avec manomètre', 'Local technique avant/après', 'Camionnette atelier', 'Unité extérieure de climatisation', 'Thermostat connecté', 'Chantier plancher chauffant', 'Devis et attestation RGE', 'Équipe de l’entreprise'],
    priceRange: '€€',
    seasonality: { 2: 'Entretien chaudière avant la fin de saison', 5: 'Climatisation avant l’été', 9: 'Entretien chauffage et aides 2027', 10: 'Prime rénovation énergétique', 12: 'Panne de chauffage, astreinte' },
    densityRef: 140,
    queryPhrases: ['chauffagiste {ville}', 'entretien chaudière {ville}', 'pompe à chaleur {ville}', 'climatisation {ville}', 'dépannage chauffage {ville}'],
  },
  '43.21A': {
    metier: 'Électricien',
    metierFem: 'Électricité',
    schemaType: 'Electrician',
    primaryCategory: 'Électricien',
    secondaryCategories: ['Installateur de panneaux solaires', 'Installateur de bornes de recharge', 'Entrepreneur en électricité'],
    services: ['Mise aux normes du tableau électrique', 'Diagnostic électrique', 'Installation de borne de recharge', 'Panneaux solaires', 'Éclairage LED', 'Dépannage panne électrique', 'Rénovation complète', 'Domotique', 'Interphone et visiophone', 'Devis rénovation'],
    attributes: ['Intervention d’urgence', 'Devis gratuit', 'Sur rendez-vous', 'Technicien certifié', 'IRVE', 'Garantie décennale', 'Cartes acceptées', 'Artisan local', 'Devis en ligne', 'Paiement mobile'],
    photoIdeas: ['Tableau électrique avant/après', 'Borne de recharge posée', 'Technicien avec multimètre', 'Camionnette avec logo', 'Chantier de rénovation', 'Éclairage LED installé', 'Panneaux solaires en toiture', 'Atelier et matériel', 'Devis remis au client', 'Zone d’intervention'],
    priceRange: '€€',
    seasonality: { 1: 'Pannes liées aux surtensions hivernales', 4: 'Travaux avant l’été', 7: 'Bornes de recharge avant les départs', 9: 'Rénovation avant l’hiver', 11: 'Éclairage de Noël et sécurité' },
    densityRef: 150,
    queryPhrases: ['électricien {ville}', 'mise aux normes électrique {ville}', 'borne recharge {ville}', 'dépannage électrique {ville}', 'électricien urgence {ville}'],
  },
  '43.32A': {
    metier: 'Serrurier',
    metierFem: 'Serrurerie',
    schemaType: 'Locksmith',
    primaryCategory: 'Serrurier',
    secondaryCategories: ['Service de serrurerie', 'Installateur de portes blindées', 'Service d’ouverture de porte'],
    services: ['Ouverture de porte claquée', 'Remplacement de serrure', 'Blindage de porte', 'Coffre-fort', 'Serrure connectée', 'Dépannage 24h', 'Vitrerie', 'Rideaux métalliques', 'Devis sécurité', 'Après effraction'],
    attributes: ['Intervention d’urgence', 'Devis gratuit', 'Sur rendez-vous', 'Devis en ligne', 'Cartes acceptées', 'Artisan local', 'Garantie décennale', 'Véhicule équipé', 'Paiement mobile', 'Devis au téléphone'],
    photoIdeas: ['Porte blindée installée', 'Serrure haute sécurité', 'Camionnette d’intervention', 'Technicien en train d’ouvrir une porte', 'Vitrine atelier', 'Coffre-fort posé', 'Serrure connectée', 'Avant/après remplacement', 'Équipe', 'Zone d’intervention'],
    priceRange: '€€',
    seasonality: { 1: 'Effractions de fin d’année', 4: 'Changement de serrures après déménagement', 8: 'Départs en vacances, sécurisation', 10: 'Blindage avant l’hiver', 12: 'Urgences portes claquées' },
    densityRef: 120,
    queryPhrases: ['serrurier {ville}', 'ouverture de porte {ville}', 'serrurier urgence {ville}', 'blindage porte {ville}', 'changement serrure {ville}'],
  },
  '96.02A': {
    metier: 'Coiffeur',
    metierFem: 'Coiffure',
    schemaType: 'HairSalon',
    primaryCategory: 'Coiffeur',
    secondaryCategories: ['Salon de coiffure', 'Barbier', 'Salon de coiffure pour hommes'],
    services: ['Coupe femme', 'Coupe homme', 'Coloration', 'Balayage', 'Soin capillaire', 'Chignon mariage', 'Coupe enfant', 'Brushing', 'Lissage', 'Extension'],
    attributes: ['Sur rendez-vous', 'Sans rendez-vous', 'Cartes acceptées', 'Accès PMR', 'Wi-Fi gratuit', 'Réservation en ligne', 'Produits bio', 'Salon mixte', 'Paiement mobile', 'Parking à proximité'],
    photoIdeas: ['Devanture du salon', 'Intérieur et fauteuils', 'Avant/après coloration', 'Équipe du salon', 'Détail d’une coupe', 'Espace d’attente', 'Produits utilisés', 'Ambiance en fin de journée', 'Cabine de soin', 'Façade de la rue'],
    priceRange: '€€',
    seasonality: { 1: 'Bonnes résolutions, soins de janvier', 4: 'Préparer l’été, balayage', 6: 'Coiffures de mariage', 9: 'Rentrée, coupe enfant', 12: 'Fêtes, chignons et permanentes' },
    densityRef: 400,
    queryPhrases: ['coiffeur {ville}', 'salon de coiffure {ville}', 'coiffeur pas cher {ville}', 'balayage {ville}', 'barbier {ville}'],
  },
  '10.71C': {
    metier: 'Boulanger',
    metierFem: 'Boulangerie-pâtisserie',
    schemaType: 'Bakery',
    primaryCategory: 'Boulangerie',
    secondaryCategories: ['Pâtisserie', 'Sandwicherie', 'Salon de thé'],
    services: ['Pain au levain', 'Viennoiseries', 'Pâtisseries fraîches', 'Gâteaux sur commande', 'Sandwichs du midi', 'Petit-déjeuner', 'Farine locale', 'Bûche de Noël', 'Pièces montées', 'Formules déjeuner'],
    attributes: ['À emporter', 'Livraison', 'Cartes acceptées', 'Commandes personnalisées', 'Produits frais', 'Fait maison', 'Wi-Fi gratuit', 'Accès PMR', 'Paiement mobile', 'Terrasse'],
    photoIdeas: ['Vitrine de pains', 'Devanture avec enseigne', 'Pâtisseries en vitrine', 'Équipe derrière le comptoir', 'Atelier et fournil', 'Gâteau sur commande', 'Sandwichs du midi', 'Client au comptoir', 'Façade au petit matin', 'Produits de saison'],
    priceRange: '€',
    seasonality: { 1: 'Galette des rois', 4: 'Pâques et chocolats', 6: 'Sandwichs et salades d’été', 9: 'Rentrée, formules midi', 12: 'Bûches et commandes de Noël' },
    densityRef: 130,
    queryPhrases: ['boulangerie {ville}', 'boulanger {ville} ouvert dimanche', 'pâtisserie {ville}', 'pain au levain {ville}', 'gâteau commande {ville}'],
  },
  '56.10A': {
    metier: 'Restaurant',
    metierFem: 'Restauration',
    schemaType: 'Restaurant',
    primaryCategory: 'Restaurant',
    secondaryCategories: ['Restaurant français', 'Bistrot', 'Restaurant de cuisine traditionnelle'],
    services: ['Menu du midi', 'Carte du soir', 'Formule entrée-plat', 'Plats à emporter', 'Privatisation', 'Menus groupes', 'Terrasse', 'Produits locaux', 'Options végétariennes', 'Réservation en ligne'],
    attributes: ['Sur réservation', 'À emporter', 'Livraison', 'Terrasse', 'Accès PMR', 'Wi-Fi gratuit', 'Cartes acceptées', 'Options végétariennes', 'Groupes acceptés', 'Paiement mobile'],
    photoIdeas: ['Salle du restaurant', 'Assiette signature', 'Terrasse aux beaux jours', 'Équipe en cuisine', 'Devanture', 'Carte et menu', 'Produits du marché', 'Ambiance du soir', 'Cave à vins', 'Détail de dressage'],
    priceRange: '€€',
    seasonality: { 2: 'Menu Saint-Valentin', 5: 'Terrasse et carte d’été', 7: 'Menus vacances', 9: 'Rentrée, menu du midi', 12: 'Menus de fêtes et privatisations' },
    densityRef: 500,
    queryPhrases: ['restaurant {ville}', 'restaurant {ville} terrasse', 'menu midi {ville}', 'restaurant pas cher {ville}', 'restaurant produits locaux {ville}'],
  },
  '45.20A': {
    metier: 'Garage automobile',
    metierFem: 'Réparation automobile',
    schemaType: 'AutoRepair',
    primaryCategory: 'Garage automobile',
    secondaryCategories: ['Réparation automobile', 'Contrôle technique', 'Carrosserie'],
    services: ['Révision et vidange', 'Freinage', 'Diagnostic électronique', 'Climatisation auto', 'Pneumatiques', 'Carrosserie', 'Contrôle technique', 'Véhicule de courtoisie', 'Pré-contrôle technique', 'Devis réparation'],
    attributes: ['Sur rendez-vous', 'Devis gratuit', 'Véhicule de courtoisie', 'Cartes acceptées', 'Parking gratuit', 'Wi-Fi gratuit', 'Paiement mobile', 'Accès PMR', 'Devis en ligne', 'Toutes marques'],
    photoIdeas: ['Atelier avec pont élévateur', 'Devanture du garage', 'Équipe de mécaniciens', 'Véhicule en révision', 'Diagnostic électronique', 'Salle d’attente', 'Zone de réception', 'Pneumatiques', 'Camionnette de dépannage', 'Zone d’intervention'],
    priceRange: '€€',
    seasonality: { 2: 'Pré-contrôle avant les vacances', 4: 'Pneumatiques et révision printemps', 7: 'Départs en vacances', 10: 'Équipement hiver', 12: 'Batteries et démarrage' },
    densityRef: 180,
    queryPhrases: ['garage {ville}', 'révision voiture {ville}', 'garage toutes marques {ville}', 'diagnostic auto {ville}', 'pneus {ville}'],
  },
};

export const DEFAULT_FAMILY = {
  metier: 'Artisan',
  metierFem: 'Artisanat',
  schemaType: 'LocalBusiness',
  primaryCategory: 'Entreprise locale',
  secondaryCategories: ['Artisan', 'Prestataire de services'],
  services: ['Prestation principale', 'Devis gratuit', 'Intervention à domicile', 'Conseil', 'Service après-vente'],
  attributes: ['Sur rendez-vous', 'Devis gratuit', 'Cartes acceptées', 'Artisan local'],
  photoIdeas: ['Devanture', 'Équipe', 'Réalisation', 'Matériel', 'Client satisfait'],
  priceRange: '€€',
  seasonality: {},
  densityRef: 150,
  queryPhrases: ['{metier} {ville}', '{metier} pas cher {ville}', '{metier} avis {ville}', '{metier} urgence {ville}', 'meilleur {metier} {ville}'],
};

/** Famille NAF avec repli. */
export function familyFor(naf) {
  if (!naf) return DEFAULT_FAMILY;
  const clean = String(naf).trim().toUpperCase();
  return NAF_FAMILIES[clean] || DEFAULT_FAMILY;
}

/** Requêtes locales générées pour le client (l'audit les remet à l'humain, on ne les scrape pas). */
export function localQueries(naf, ville) {
  const fam = familyFor(naf);
  return fam.queryPhrases.map((q) => q.replace('{ville}', ville).replace('{metier}', fam.metier.toLowerCase()));
}

export const NAF_LABELS = {
  '43.22A': 'Travaux d’installation d’eau et de gaz',
  '43.22B': 'Travaux d’installation d’équipements thermiques et de climatisation',
  '43.21A': 'Travaux d’installation électrique',
  '43.32A': 'Travaux de menuiserie métallique et serrurerie',
  '96.02A': 'Coiffure',
  '10.71C': 'Boulangerie-pâtisserie',
  '56.10A': 'Restauration traditionnelle',
  '45.20A': 'Entretien et réparation de véhicules automobiles',
};

export function nafLabel(naf) {
  return NAF_LABELS[String(naf || '').toUpperCase()] || `NAF ${naf || 'inconnu'}`;
}
