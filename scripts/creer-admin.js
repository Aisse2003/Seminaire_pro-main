// Crée le premier administrateur au démarrage, à partir de ADMIN_EMAIL, ADMIN_PHONE et ADMIN_PASSWORD.
// Ne fait rien s'il en existe déjà un : changer ces valeurs ensuite ne change pas le compte.
const { PrismaClient } = require("@prisma/client");
const argon2 = require("argon2");

const { ADMIN_EMAIL: email, ADMIN_PHONE: phone, ADMIN_PASSWORD: password } = process.env;
const prisma = new PrismaClient();

(async () => {
  if (await prisma.user.findFirst({ where: { globalRole: "SUPER_ADMIN" } })) return;
  if (!email || !phone || !password) return console.warn("Aucun administrateur : renseignez ADMIN_EMAIL, ADMIN_PHONE et ADMIN_PASSWORD.");
  if (password.length < 12) throw new Error("ADMIN_PASSWORD doit avoir au moins 12 caractères.");
  await prisma.user.create({
    data: {
      email: email.trim().toLowerCase(), phone, passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      firstName: "Administrateur", lastName: "SeminairePro", globalRole: "SUPER_ADMIN", status: "ACTIVE",
    },
  });
  console.log("Premier administrateur créé.");
})()
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
