import { Badge, Field, Form, Load, number, PageHead, text, useToast } from "../../components/ui";
import { useState } from "react";
import { PhotoPicker } from "../../components/PhotoPicker";
import { api, uploadFile, useApi, useRefresh } from "../../lib/api";
import { useSession } from "../../lib/session";
import type { Hotel } from "../../lib/types";

function HotelForm({ h }: { h: Hotel }) {
  const refresh = useRefresh();
  const toast = useToast();
  const [photos, setPhotos] = useState(h.photoUrls ?? []);
  return (
        <Form submit="Enregistrer" onSend={async (d) => {
          const keys = ["name", "description", "address", "city", "region", "phone", "email", "cancellationPolicy", "checkInTime", "checkOutTime"];
          const photo = d.get("photo");
          const coverImageUrl = photo instanceof File && photo.size ? await uploadFile(photo) : undefined;
          await api("/establishments/my-profile", "PUT", { ...Object.fromEntries(keys.map((k) => [k, text(d, k)])), standingStars: Number(d.get("standingStars")), latitude: number(d, "latitude"), longitude: number(d, "longitude"), coverImageUrl, photoUrls: photos, certifications: text(d, "certifications") ?? "" });
          await refresh("/establishments");
          toast("Fiche enregistrée");
        }}>
          <Field name="name" label="Nom commercial" defaultValue={h.name} minLength={2} required />
          <Field name="standingStars" label="Standing" defaultValue={h.standingStars} options={[1, 2, 3, 4, 5].map((n) => [String(n), n > 1 ? `${n} étoiles` : "1 étoile"])} />
          <Field name="description" label="Présentation" area defaultValue={h.description} minLength={10} required />
          <Field name="address" label="Adresse" defaultValue={h.address} required />
          <Field name="city" label="Ville" defaultValue={h.city} required />
          <Field name="region" label="Région" defaultValue={h.region} required />
          <Field name="phone" label="Téléphone" type="tel" defaultValue={h.phone} required />
          <Field name="email" label="E-mail de contact" type="email" defaultValue={h.email} required />
          <Field name="photo" label={h.coverImageUrl ? "Remplacer la photo principale" : "Photo principale"} type="file" accept="image/jpeg,image/png,image/webp" hint="JPG, PNG ou WebP, 5 Mo maximum. Sans photo, le plan de votre plus grande salle est affiché" />
          {h.coverImageUrl && <div className="field"><img src={h.coverImageUrl} alt="Photo principale actuelle" style={{ maxHeight: 140, objectFit: "cover" }} /></div>}
          <Field name="latitude" label="Latitude" type="number" step="any" min={-90} max={90} defaultValue={h.latitude ?? ""} hint="Pour apparaître sur la carte. Exemple : 14.6937" />
          <Field name="longitude" label="Longitude" type="number" step="any" min={-180} max={180} defaultValue={h.longitude ?? ""} hint="Exemple : -17.4441" />
          <Field name="checkInTime" label="Heure d'arrivée" type="time" defaultValue={h.checkInTime ?? "14:00"} required />
          <Field name="checkOutTime" label="Heure de départ" type="time" defaultValue={h.checkOutTime ?? "12:00"} required />
          <Field name="cancellationPolicy" label="Conditions d'annulation" area defaultValue={h.cancellationPolicy ?? ""} />
          <Field name="certifications" label="Certifications et agréments" area defaultValue={h.certifications ?? ""} />
          <PhotoPicker label="Galerie de photos" photos={photos} onChange={setPhotos} max={8} />
        </Form>
  );
}

export default function HotelProfile() {
  const session = useSession();
  const q = useApi<Hotel>(`/establishments/${session?.hotelId}`);
  return (
    <Load q={q}>{(h) => (
      <>
        <PageHead title="Fiche établissement" sub={<Badge kind="account" status={h.status} />} />
        <HotelForm key={h.id} h={h} />
      </>
    )}</Load>
  );
}
