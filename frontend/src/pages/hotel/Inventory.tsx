import { useState } from "react";
import { Empty, Field, Form, Load, Modal, number, PageHead, text, useToast } from "../../components/ui";
import { PhotoPicker } from "../../components/PhotoPicker";
import { api, useApi, useRefresh } from "../../lib/api";
import { fcfa, LAYOUTS, num, plural } from "../../lib/format";
import { useSession } from "../../lib/session";
import type { Bedroom, Hotel, MeetingRoom, PriceItem } from "../../lib/types";
import { RoomRow } from "../public/HotelDetail";

export default function Inventory() {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const [modal, setModal] = useState<"" | "room" | "bedroom" | "package" | "equipment" | "catering" | "delete">("");
  // Élément à modifier ou à supprimer ; vide pour un ajout
  const [room, setRoom] = useState<MeetingRoom>();
  const [bedroom, setBedroom] = useState<Bedroom>();
  const [pack, setPack] = useState<PriceItem>();
  const [equipment, setEquipment] = useState<NonNullable<Hotel["equipments"]>[0]>();
  const [catering, setCatering] = useState<PriceItem>();
  const [photos, setPhotos] = useState<string[]>([]);
  const [target, setTarget] = useState({ path: "", name: "" });
  const editRoom = (r?: MeetingRoom) => { setRoom(r); setPhotos(r?.photoUrls ?? []); setModal("room"); };
  const editBedroom = (b?: Bedroom) => { setBedroom(b); setModal("bedroom"); };
  const editPack = (p?: PriceItem) => { setPack(p); setModal("package"); };
  const askDelete = (path: string, name: string) => { setTarget({ path, name }); setModal("delete"); };
  const buttons = (path: string, name: string, edit: () => void) => (
    <div className="actions"><button className="btn quiet" onClick={edit} aria-label={`Modifier ${name}`}>Modifier</button><button className="btn danger" onClick={() => askDelete(path, name)} aria-label={`Supprimer ${name}`}>Supprimer</button></div>
  );
  const q = useApi<Hotel>(`/establishments/${session?.hotelId}`);
  const save = async (path: string, id: string | undefined, body: unknown, message: string) => {
    await api(`/establishments/${path}${id ? `/${id}` : ""}`, id ? "PUT" : "POST", body);
    await refresh("/establishments");
    setModal("");
    toast(message);
  };
  return (
    <>
      <PageHead title="Offre et tarifs" />
      <Load q={q}>{(h) => (
        <>
          <section>
            <div className="block-head"><h2>Salles</h2><button className="btn primary" onClick={() => editRoom()}>Ajouter une salle</button></div>
            {h.meetingRooms.length ? <ul>{h.meetingRooms.map((r) => <RoomRow key={r.id} room={r} actions={buttons(`meeting-rooms/${r.id}`, r.name, () => editRoom(r))} />)}</ul> : <Empty title="Aucune salle"><p>Sans salle, votre établissement n'apparaît pas dans les recherches par capacité.</p></Empty>}
          </section>
          <section className="block">
            <div className="block-head"><h2>Chambres</h2><button className="btn" onClick={() => editBedroom()}>Ajouter des chambres</button></div>
            {h.bedrooms.length ? <table className="stack"><thead><tr><th>Type</th><th>Occupation</th><th>Stock</th><th className="right">Prix par nuit</th><th>Action</th></tr></thead>
              <tbody>{h.bedrooms.map((b) => <tr key={b.id}><td><strong>{b.roomType}</strong><small>{b.description}</small></td><td>{plural(b.maxOccupancy, "personne")}</td><td data-label="Stock">{b.stockQuantity}</td><td className="right num">{fcfa(b.pricePerNightCfa)}</td><td>{buttons(`bedrooms/${b.id}`, b.roomType, () => editBedroom(b))}</td></tr>)}</tbody></table> : <Empty title="Aucune chambre" />}
          </section>
          <section className="block">
            <div className="block-head"><h2>Forfaits</h2><button className="btn" onClick={() => editPack()}>Ajouter un forfait</button></div>
            {h.packages.length ? <table className="stack"><thead><tr><th>Forfait</th><th className="right">Prix par personne</th><th>Action</th></tr></thead>
              <tbody>{h.packages.map((p) => <tr key={p.id}><td><strong>{p.name}</strong><small>{p.description}</small></td><td className="right num">{fcfa(p.pricePerPersonCfa)}</td><td>{buttons(`packages/${p.id}`, p.name, () => editPack(p))}</td></tr>)}</tbody></table> : <Empty title="Aucun forfait" />}
          </section>
          <section className="block">
            <div className="block-head"><h2>Équipements</h2><button className="btn" onClick={() => { setEquipment(undefined); setModal("equipment"); }}>Ajouter un équipement</button></div>
            {h.equipments?.length ? <table className="stack"><thead><tr><th>Équipement</th><th className="right">Prix</th><th>Action</th></tr></thead>
              <tbody>{h.equipments.map((e) => <tr key={e.id}><td><strong>{e.name}</strong></td><td className="right num">{e.isIncluded ? "Inclus" : fcfa(e.unitPriceCfa)}</td><td>{buttons(`equipments/${e.id}`, e.name, () => { setEquipment(e); setModal("equipment"); })}</td></tr>)}</tbody></table> : <Empty title="Aucun équipement"><p>Vidéoprojecteur, sonorisation, micros, visioconférence, groupe électrogène…</p></Empty>}
          </section>
          <section className="block">
            <div className="block-head"><h2>Restauration</h2><button className="btn" onClick={() => { setCatering(undefined); setModal("catering"); }}>Ajouter une formule</button></div>
            {h.cateringOptions?.length ? <table className="stack"><thead><tr><th>Formule</th><th className="right">Prix par personne</th><th>Action</th></tr></thead>
              <tbody>{h.cateringOptions.map((x) => <tr key={x.id}><td><strong>{x.name}</strong><small>{x.description}</small></td><td className="right num">{fcfa(x.pricePerPersonCfa)}</td><td>{buttons(`catering-options/${x.id}`, x.name, () => { setCatering(x); setModal("catering"); })}</td></tr>)}</tbody></table> : <Empty title="Aucune formule"><p>Pause-café, déjeuner, dîner, buffet, cocktail…</p></Empty>}
          </section>
        </>
      )}</Load>

      {modal === "room" && (
        <Modal title={room ? `Modifier ${room.name}` : "Ajouter une salle"} onClose={() => setModal("")}>
          <Form submit={room ? "Enregistrer la salle" : "Ajouter la salle"} onSend={async (d) => {
            const layouts = Object.keys(LAYOUTS).map((k) => ({ layoutType: k, maxCapacity: number(d, k) ?? 0 })).filter((l) => l.maxCapacity > 0);
            if (!layouts.length) throw new Error("Indiquez la capacité d'au moins une disposition.");
            await save("meeting-rooms", room?.id, { name: text(d, "name"), areaSqm: number(d, "areaSqm"), halfDayPriceCfa: number(d, "halfDayPriceCfa"), fullDayPriceCfa: number(d, "fullDayPriceCfa"), description: text(d, "description") ?? "", layouts, photoUrls: photos }, room ? "Salle enregistrée" : "Salle ajoutée");
          }}>
            <Field name="name" label="Nom" defaultValue={room?.name} minLength={2} required />
            <Field name="areaSqm" label="Superficie (m²)" defaultValue={room?.areaSqm} type="number" min={1} step="any" required />
            <Field name="halfDayPriceCfa" label="Demi-journée (FCFA)" defaultValue={room && num(room.halfDayPriceCfa)} type="number" min={1} required />
            <Field name="fullDayPriceCfa" label="Journée (FCFA)" defaultValue={room && num(room.fullDayPriceCfa)} type="number" min={1} required />
            <fieldset><legend>Capacité par disposition</legend>
              <div className="layout-inputs">{Object.entries(LAYOUTS).map(([k, l]) => <div className="field" key={k}><label htmlFor={k}>{l}</label><input id={k} name={k} defaultValue={room?.layouts.find((x) => x.layoutType === k)?.maxCapacity} type="number" min={1} placeholder="Places" /></div>)}</div>
            </fieldset>
            <Field name="description" label="Équipements et description" area defaultValue={room?.description ?? ""} placeholder="Vidéoprojecteur, sonorisation, climatisation" />
            <PhotoPicker label="Photos de la salle" photos={photos} onChange={setPhotos} max={6} />
          </Form>
        </Modal>
      )}
      {modal === "bedroom" && (
        <Modal title={bedroom ? `Modifier ${bedroom.roomType}` : "Ajouter des chambres"} onClose={() => setModal("")}>
          <Form submit={bedroom ? "Enregistrer les chambres" : "Ajouter les chambres"} onSend={(d) => save("bedrooms", bedroom?.id, { roomType: text(d, "roomType"), stockQuantity: number(d, "stockQuantity"), maxOccupancy: number(d, "maxOccupancy"), pricePerNightCfa: number(d, "pricePerNightCfa"), description: text(d, "description") ?? "" }, bedroom ? "Chambres enregistrées" : "Chambres ajoutées")}>
            <Field name="roomType" label="Type" defaultValue={bedroom?.roomType} placeholder="Chambre simple" minLength={2} required />
            <Field name="stockQuantity" label="Nombre de chambres" defaultValue={bedroom?.stockQuantity} type="number" min={1} required />
            <Field name="maxOccupancy" label="Personnes par chambre" type="number" min={1} defaultValue={bedroom?.maxOccupancy ?? 1} required />
            <Field name="pricePerNightCfa" label="Prix par nuit (FCFA)" defaultValue={bedroom && num(bedroom.pricePerNightCfa)} type="number" min={1} required />
            <Field name="description" label="Description" area defaultValue={bedroom?.description ?? ""} />
          </Form>
        </Modal>
      )}
      {modal === "package" && (
        <Modal title={pack ? `Modifier ${pack.name}` : "Ajouter un forfait"} onClose={() => setModal("")}>
          <Form submit={pack ? "Enregistrer le forfait" : "Ajouter le forfait"} onSend={(d) => save("packages", pack?.id, { name: text(d, "name"), pricePerPersonCfa: number(d, "pricePerPersonCfa"), description: text(d, "description") ?? "" }, pack ? "Forfait enregistré" : "Forfait ajouté")}>
            <Field name="name" label="Nom" defaultValue={pack?.name} placeholder="Journée avec déjeuner" minLength={2} required />
            <Field name="pricePerPersonCfa" label="Prix par personne (FCFA)" defaultValue={pack && num(pack.pricePerPersonCfa)} type="number" min={1} required />
            <Field name="description" label="Ce qui est inclus" area defaultValue={pack?.description ?? ""} />
          </Form>
        </Modal>
      )}
      {modal === "equipment" && (
        <Modal title={equipment ? `Modifier ${equipment.name}` : "Ajouter un équipement"} onClose={() => setModal("")}>
          <Form submit={equipment ? "Enregistrer l'équipement" : "Ajouter l'équipement"} onSend={(d) => save("equipments", equipment?.id, { name: text(d, "name"), unitPriceCfa: number(d, "unitPriceCfa") ?? 0, isIncluded: d.get("isIncluded") === "oui" }, equipment ? "Équipement enregistré" : "Équipement ajouté")}>
            <Field name="name" label="Nom" defaultValue={equipment?.name} placeholder="Vidéoprojecteur" minLength={2} wide required />
            <Field name="isIncluded" label="Facturation" options={[["oui", "Inclus dans la location"], ["non", "En supplément"]]} defaultValue={equipment && !equipment.isIncluded ? "non" : "oui"} />
            <Field name="unitPriceCfa" label="Prix si en supplément (FCFA)" type="number" min={0} defaultValue={equipment ? num(equipment.unitPriceCfa) : 0} required />
          </Form>
        </Modal>
      )}
      {modal === "catering" && (
        <Modal title={catering ? `Modifier ${catering.name}` : "Ajouter une formule"} onClose={() => setModal("")}>
          <Form submit={catering ? "Enregistrer la formule" : "Ajouter la formule"} onSend={(d) => save("catering-options", catering?.id, { name: text(d, "name"), pricePerPersonCfa: number(d, "pricePerPersonCfa"), description: text(d, "description") ?? "" }, catering ? "Formule enregistrée" : "Formule ajoutée")}>
            <Field name="name" label="Nom" defaultValue={catering?.name} placeholder="Pause-café" minLength={2} required />
            <Field name="pricePerPersonCfa" label="Prix par personne (FCFA)" type="number" min={1} defaultValue={catering && num(catering.pricePerPersonCfa)} required />
            <Field name="description" label="Menu et régimes possibles" area defaultValue={catering?.description ?? ""} />
          </Form>
        </Modal>
      )}
      {modal === "delete" && (
        <Modal title={`Supprimer ${target.name}`} onClose={() => setModal("")}>
          <p style={{ marginBottom: "1rem" }}>Les organisations ne le verront plus. Les devis et réservations déjà créés ne changent pas.</p>
          <Form danger submit="Supprimer" onSend={async () => {
            await api(`/establishments/${target.path}`, "DELETE");
            await refresh("/establishments");
            setModal("");
            toast("Suppression effectuée");
          }} />
        </Modal>
      )}
    </>
  );
}
