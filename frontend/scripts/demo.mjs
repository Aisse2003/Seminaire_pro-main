// Remplit une base de DÉVELOPPEMENT avec des comptes et des établissements fictifs, en passant par l'API.
// Utilisation : npm run demo   (le backend doit être démarré)
const API = process.env.VITE_API_URL ?? "http://localhost:5000/api/v1";
const SITE = process.env.FRONTEND_URL ?? "http://localhost:5173";
const PASSWORD = "Demo2026";
let token = "";

async function call(path, body, method = "POST") {
  const res = await fetch(API + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.success) throw new Error(`${path} : ${json.error?.message}`);
  return json.data;
}

const hotels = [
  { name: "Hôtel Baie des Filaos", type: "HOTEL", stars: 5, city: "Dakar", region: "Dakar", address: "Corniche Ouest", photo: "hotel-piscine", lat: 14.6921, lng: -17.4678,
    description: "Face à l'océan, un hôtel équipé pour les conférences et les séminaires résidentiels, à vingt minutes du centre d'affaires.",
    rooms: [["Salle Gorée", 320, 350000, 600000, { THEATRE: 280, CLASSROOM: 140, BANQUET: 180, COCKTAIL: 300 }], ["Salle Ngor", 90, 120000, 200000, { THEATRE: 80, U_SHAPE: 40, BOARDROOM: 30 }]],
    beds: [["Chambre simple", 60, 1, 65000], ["Suite", 8, 2, 140000]], packs: [["Journée d'étude", 28000, "Salle, deux pauses-café et déjeuner buffet"]] },
  { name: "Résidence Les Manguiers", type: "RESIDENCE_HOTELIERE", stars: 4, city: "Saly", region: "Thiès", address: "Route de Ngaparou", photo: "residence-jardin", lat: 14.4462, lng: -17.0195,
    description: "Une résidence au calme dans un jardin arboré, adaptée aux retraites d'équipe et aux ateliers de plusieurs jours.",
    rooms: [["Salle Baobab", 140, 150000, 250000, { THEATRE: 120, CLASSROOM: 60, U_SHAPE: 45 }]],
    beds: [["Chambre simple", 45, 1, 42000], ["Chambre double", 20, 2, 55000]], packs: [["Semi-résidentiel", 62000, "Nuit, petit-déjeuner, salle et déjeuner"]] },
  { name: "Centre Téranga Conférences", type: "CENTRE_CONFERENCE", stars: 4, city: "Diamniadio", region: "Dakar", address: "Pôle urbain", photo: "centre-conference", lat: 14.7236, lng: -17.1902,
    description: "Un centre de conférence récent avec régie son et lumière, cabines d'interprétation et grand parking.",
    rooms: [["Auditorium", 600, 700000, 1200000, { THEATRE: 500, CLASSROOM: 240 }], ["Salle du Conseil", 60, 90000, 150000, { BOARDROOM: 24, U_SHAPE: 26 }]],
    beds: [], packs: [["Forfait conférence", 22000, "Salle équipée et pause-café"]] },
  { name: "Auberge du Fleuve", type: "AUBERGE_PROFESSIONNELLE", stars: 3, city: "Saint-Louis", region: "Saint-Louis", address: "Quai Nord", photo: "salle-atelier", lat: 16.0281, lng: -16.5043,
    description: "Une maison de l'île rénovée pour accueillir de petits groupes de travail au bord du fleuve.",
    rooms: [["Salle du Quai", 55, 50000, 85000, { CLASSROOM: 24, U_SHAPE: 20, BOARDROOM: 16 }]],
    beds: [["Chambre simple", 14, 1, 28000]], packs: [] },
];

try {
  for (const [i, h] of hotels.entries()) {
    token = "";
    const account = await call("/auth/register/hotel", {
      name: h.name, type: h.type, standingStars: h.stars, city: h.city, region: h.region, address: h.address, description: h.description,
      latitude: h.lat, longitude: h.lng, ninea: `DEMO-H${i + 1}`, rccm: `DEMO-RC${i + 1}`,
      firstName: "Awa", lastName: `Démo ${i + 1}`, email: `hotel${i + 1}@demo.sn`, phone: `78000000${i + 1}`, password: PASSWORD,
    });
    token = account.token;
    await call("/establishments/my-profile", { coverImageUrl: `${SITE}/photos/${h.photo}.webp`, cancellationPolicy: "Annulation gratuite jusqu'à 15 jours avant l'événement." }, "PUT");
    for (const [name, areaSqm, half, full, layouts] of h.rooms)
      await call("/establishments/meeting-rooms", { name, areaSqm, halfDayPriceCfa: half, fullDayPriceCfa: full, layouts: Object.entries(layouts).map(([layoutType, maxCapacity]) => ({ layoutType, maxCapacity })) });
    for (const [roomType, stockQuantity, maxOccupancy, pricePerNightCfa] of h.beds) await call("/establishments/bedrooms", { roomType, stockQuantity, maxOccupancy, pricePerNightCfa });
    for (const name of ["Vidéoprojecteur et écran", "Sonorisation et 2 micros", "Wi-Fi haut débit"]) await call("/establishments/equipments", { name, unitPriceCfa: 0, isIncluded: true });
    await call("/establishments/equipments", { name: "Visioconférence", unitPriceCfa: 45000, isIncluded: false });
    for (const [name, price] of [["Pause-café", 3500], ["Déjeuner buffet", 12000]]) await call("/establishments/catering-options", { name, pricePerPersonCfa: price });
    for (const [name, pricePerPersonCfa, description] of h.packs) await call("/establishments/packages", { name, pricePerPersonCfa, description });
    console.log(`Créé : ${h.name}`);
  }
  for (const [email, legalName, phone, firstName] of [["organisation@demo.sn", "ONG Horizon Démo", "780000010", "Fatou"], ["admin@demo.sn", "Administration Démo", "780000011", "Moussa"]]) {
    token = "";
    await call("/auth/register/organization", { legalName, address: "Rue 10", city: "Dakar", country: "Sénégal", email, phone, password: PASSWORD, firstName, lastName: "Démo" });
    console.log(`Créé : ${email}`);
  }
  console.log(`\nMot de passe de tous les comptes : ${PASSWORD}\nDernière étape : donner le rôle SUPER_ADMIN à admin@demo.sn (voir README), puis valider les établissements.`);
} catch (e) {
  console.error(`Arrêt : ${e.message}\nSi les comptes existent déjà, la base a déjà été remplie.`);
  process.exitCode = 1;
}
