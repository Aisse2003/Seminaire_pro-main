// Crée le premier administrateur au démarrage, à partir de ADMIN_EMAIL, ADMIN_PHONE et ADMIN_PASSWORD.
// S'il existe déjà, ces valeurs ne changent le compte que si son adresse est encore provisoire (terminée par .local).
const { PrismaClient } = require("@prisma/client");
const argon2 = require("argon2");

const { ADMIN_EMAIL: email, ADMIN_PHONE: phone, ADMIN_PASSWORD: password } = process.env;
const prisma = new PrismaClient();

(async () => {
  const provisoire = (adresse) => adresse.endsWith(".local"), admins = await prisma.user.findMany({ where: { globalRole: "SUPER_ADMIN" } });
  const ancien = admins.length === 1 && provisoire(admins[0].email) ? admins[0] : null;
  if (admins.length && (!ancien || !email || !phone || !password || provisoire(email.trim().toLowerCase()))) return;
  if (!email || !phone || !password) return console.warn("Aucun administrateur : renseignez ADMIN_EMAIL, ADMIN_PHONE et ADMIN_PASSWORD.");
  if (password.length < 12) throw new Error("ADMIN_PASSWORD doit avoir au moins 12 caractères.");
  const acces = { email: email.trim().toLowerCase(), phone, passwordHash: await argon2.hash(password, { type: argon2.argon2id }) };
  if (ancien) {
    // Un compte client porte déjà cette adresse ou ce numéro : l'API doit démarrer quand même.
    if (await prisma.user.findFirst({ where: { id: { not: ancien.id }, OR: [{ email: acces.email }, { phone }] } })) return console.warn("Administrateur inchangé : ADMIN_EMAIL ou ADMIN_PHONE sert déjà à un autre compte.");
    await prisma.user.update({ where: { id: ancien.id }, data: acces });
    return console.log("Adresse provisoire de l'administrateur remplacée.");
  }
  await prisma.user.create({
    data: {
      ...acces,
      firstName: "Administrateur", lastName: "SeminairePro", globalRole: "SUPER_ADMIN", status: "ACTIVE",
    },
  });
  console.log("Premier administrateur créé.");
})()
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
