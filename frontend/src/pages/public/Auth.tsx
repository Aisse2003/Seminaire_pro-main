import { useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Field, Form, number, PageHead, text } from "../../components/ui";
import { api } from "../../lib/api";
import { PlaceFields } from "../../components/PlaceFields";
import { HOTEL_TYPES } from "../../lib/format";
import { homeOf } from "../../lib/permissions";
import { clearSession, openSession, sessionExpired, useSession } from "../../lib/session";

function AuthPage({ photo, children }: { photo: string; children: ReactNode }) {
  return <div className="auth"><div>{children}</div><aside><img src={`/photos/${photo}.webp`} alt="" /></aside></div>;
}

const PASSWORD_HINT = "8 caractères minimum, avec une majuscule, une minuscule et un chiffre";
const PASSWORD_RULES = { minLength: 8, pattern: "(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}", title: PASSWORD_HINT, hint: PASSWORD_HINT };

interface AuthResult { token: string; user: { firstName: string; lastName: string } }

export function Login() {
  const session = useSession();
  const from = (useLocation().state as { from?: string } | null)?.from;
  // Après connexion, retour à la page demandée ; AppShell redirige si elle appartient à un autre espace.
  if (session) return <Navigate to={from ?? homeOf(session)} replace />;
  return (
    <AuthPage photo="salle-bois">
      <PageHead title="Se connecter" />
      {sessionExpired && <p className="notice">Votre session a expiré. Reconnectez-vous pour continuer.</p>}
      <Form className="single" submit="Se connecter" onSend={async (d) => {
        const r = await api<AuthResult>("/auth/login", "POST", { email: text(d, "email"), password: d.get("password") });
        openSession(r.token, r.user);
      }}>
        <Field name="email" label="Adresse e-mail" type="email" autoComplete="email" required />
        <Field name="password" label="Mot de passe" type="password" autoComplete="current-password" required />
      </Form>
      <p><Link to="/mot-de-passe-oublie">Mot de passe oublié ?</Link></p>
      <p>Pas encore de compte ? <Link to="/inscription">Créer un compte</Link></p>
    </AuthPage>
  );
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  return (
    <AuthPage photo="salle-conseil">
      <PageHead title="Mot de passe oublié" sub="Indiquez l'adresse e-mail de votre compte pour demander sa réinitialisation." />
      {sent ? <p className="notice ok" role="status">Demande enregistrée. Si un compte existe pour cette adresse, les instructions y seront envoyées.</p> : (
        <Form className="single" submit="Demander la réinitialisation" onSend={async (d) => { await api("/auth/forgot-password", "POST", { email: text(d, "email") }); setSent(true); }}>
          <Field name="email" label="Adresse e-mail" type="email" autoComplete="email" required />
        </Form>
      )}
      <p><Link to="/connexion">Retour à la connexion</Link></p>
    </AuthPage>
  );
}

/** Page ouverte depuis le lien reçu par e-mail : réinitialisation ou invitation d'un collaborateur. */
export function NewPassword() {
  const token = useLocation().hash.slice(1);
  const [saved, setSaved] = useState(false);
  return (
    <AuthPage photo="salle-bois">
      <PageHead title="Choisir votre mot de passe" />
      {saved ? (
        <><p className="notice ok" role="status">Mot de passe enregistré.</p><Link className="btn primary" to="/connexion">Se connecter</Link></>
      ) : !token ? (
        <><p className="notice bad">Ce lien est incomplet. Ouvrez-le directement depuis votre e-mail.</p><Link to="/mot-de-passe-oublie">Demander un nouveau lien</Link></>
      ) : (
        <Form className="single" submit="Enregistrer le mot de passe" onSend={async (d) => {
          if (d.get("newPassword") !== d.get("confirm")) throw new Error("Les deux mots de passe sont différents.");
          await api("/auth/reset-password", "POST", { resetToken: token, newPassword: d.get("newPassword") });
          clearSession(); // un autre compte était peut-être ouvert dans ce navigateur
          setSaved(true);
        }}>
          <Field name="newPassword" label="Nouveau mot de passe" type="password" autoComplete="new-password" required {...PASSWORD_RULES} />
          <Field name="confirm" label="Confirmer le mot de passe" type="password" autoComplete="new-password" required />
        </Form>
      )}
    </AuthPage>
  );
}

export function RegisterChoice() {
  return (
    <AuthPage photo="participantes">
      <PageHead title="Créer un compte" />
      <div className="choice">
        <Link to="/inscription/organisation"><strong>J'organise des événements</strong><span>Entreprise, ONG, administration, collectivité ou cabinet</span></Link>
        <Link to="/inscription/etablissement"><strong>Je propose des salles ou des chambres</strong><span>Hôtel, résidence, centre de conférence ou espace événementiel</span></Link>
      </div>
      <p style={{ marginTop: "1.5rem" }}>Déjà inscrit ? <Link to="/connexion">Se connecter</Link></p>
    </AuthPage>
  );
}

function PersonFields() {
  return (
    <>
      <h2>Vos accès</h2>
      <Field name="firstName" label="Prénom" autoComplete="given-name" minLength={2} required />
      <Field name="lastName" label="Nom" autoComplete="family-name" minLength={2} required />
      <Field name="email" label="E-mail professionnel" type="email" autoComplete="email" required />
      <Field name="phone" label="Téléphone" type="tel" autoComplete="tel" minLength={9} placeholder="+221 77 000 00 00" required />
      <Field name="password" label="Mot de passe" type="password" autoComplete="new-password" wide required {...PASSWORD_RULES} />
      <label className="check wide consent">
        <input type="checkbox" name="consent" required />
        {/* Nouvel onglet : le formulaire déjà rempli n'est pas perdu */}
        <span>J'accepte les <a href="/conditions" target="_blank" rel="noopener">conditions générales</a> et la <a href="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</a></span>
      </label>
    </>
  );
}
const person = (d: FormData) => ({
  firstName: text(d, "firstName"), lastName: text(d, "lastName"), email: text(d, "email"), phone: text(d, "phone"), password: d.get("password"),
});

export function RegisterOrg() {
  const session = useSession();
  const navigate = useNavigate();
  if (session) return <Navigate to={homeOf(session)} replace />;
  return (
    <AuthPage photo="atelier-equipe">
      <PageHead title="Compte organisation" sub="Vous pourrez ensuite inviter vos collègues et leur attribuer un rôle." />
      <Form submit="Créer le compte" onSend={async (d) => {
        const r = await api<AuthResult>("/auth/register/organization", "POST", {
          legalName: text(d, "legalName"), tradeName: text(d, "tradeName"), ninea: text(d, "ninea"),
          address: text(d, "address"), city: text(d, "city"), country: "Sénégal", ...person(d),
        });
        navigate(homeOf(openSession(r.token, r.user)));
      }}>
        <h2>Votre organisation</h2>
        <Field name="legalName" label="Raison sociale" autoComplete="organization" minLength={2} required />
        <Field name="tradeName" label="Nom d'usage" />
        <Field name="ninea" label="NINEA" />
        <Field name="city" label="Ville" minLength={2} required />
        <Field name="address" label="Adresse" autoComplete="street-address" minLength={3} wide required />
        <PersonFields />
      </Form>
      <p>Déjà inscrit ? <Link to="/connexion">Se connecter</Link></p>
    </AuthPage>
  );
}

export function RegisterHotel() {
  const session = useSession();
  const navigate = useNavigate();
  if (session) return <Navigate to={homeOf(session)} replace />;
  return (
    <AuthPage photo="hotel-piscine">
      <PageHead title="Compte établissement" sub="Notre équipe vérifie votre dossier avant de publier votre fiche. Vous pouvez préparer vos salles et vos tarifs dès maintenant." />
      <Form submit="Créer le compte" onSend={async (d) => {
        const city = text(d, "city")!;
        const lat = number(d, "latitude"), lng = number(d, "longitude");
        const r = await api<AuthResult>("/auth/register/hotel", "POST", {
          name: text(d, "name"), type: d.get("type"), standingStars: Number(d.get("standingStars")),
          ninea: text(d, "ninea"), rccm: text(d, "rccm"), description: text(d, "description"),
          address: text(d, "address"), city, region: text(d, "region"), latitude: lat, longitude: lng, ...person(d),
        });
        navigate(homeOf(openSession(r.token, r.user)));
      }}>
        <h2>Votre établissement</h2>
        <Field name="name" label="Nom commercial" minLength={2} required />
        <Field name="type" label="Type" options={Object.entries(HOTEL_TYPES)} />
        <Field name="standingStars" label="Standing" options={[1, 2, 3, 4, 5].map((n) => [String(n), n > 1 ? `${n} étoiles` : "1 étoile"])} defaultValue="3" />
        <PlaceFields />
        <Field name="address" label="Adresse" minLength={3} required />
        <Field name="ninea" label="NINEA" />
        <Field name="rccm" label="Registre de commerce" />
        <Field name="latitude" label="Latitude" type="number" step="any" min={-90} max={90} hint="Pour apparaître sur la carte. Exemple : 14.6937" />
        <Field name="longitude" label="Longitude" type="number" step="any" min={-180} max={180} hint="Exemple : -17.4441" />
        <Field name="description" label="Présentation" area minLength={10} required />
        <PersonFields />
      </Form>
      <p>Déjà inscrit ? <Link to="/connexion">Se connecter</Link></p>
    </AuthPage>
  );
}
