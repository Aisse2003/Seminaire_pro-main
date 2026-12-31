// Développement : simule la confirmation d'un paiement par l'opérateur, avec une notification signée.
// Sert seulement sans clés DEXPAY. Avec des clés de test, validez le paiement sur la page de test de DEXPAY.
// Utilisation : npm run payer -- PAY-2026-XXXXXXXX        (ajouter FAILED pour un échec)
require("dotenv").config();
const { createHmac } = require("crypto");

const [transactionRef, status = "SUCCESS"] = process.argv.slice(2);
if (!transactionRef) {
  console.error("Indiquez la référence du paiement : npm run payer -- PAY-2026-XXXXXXXX");
  process.exit(1);
}
const secret = process.env.PAYMENT_SIMULATION_SECRET;
if (!secret) {
  console.error("PAYMENT_SIMULATION_SECRET manque dans le fichier .env (voir .env.example).");
  process.exit(1);
}
const body = JSON.stringify({ transactionRef, status });
const url = `http://localhost:${process.env.PORT || 5000}${process.env.API_PREFIX || "/api/v1"}/payments/webhook/simulation`;

fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Webhook-Signature": createHmac("sha256", secret).update(body).digest("hex") },
  body,
})
  .then(async (res) => console.log(res.ok ? `Paiement ${transactionRef} : ${status}` : `Refusé : ${(await res.json()).error.message}`))
  .catch(() => console.error("Le backend ne répond pas. Est-il démarré ?"));
