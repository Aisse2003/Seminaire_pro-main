import { Team } from "../../components/Team";
import { PageHead } from "../../components/ui";
import { HOTEL_ROLES } from "../../lib/format";

export default function HotelTeam() {
  return (
    <>
      <PageHead title="Équipe" sub="Chaque rôle ne voit que ce qui lui est utile." />
      <Team path="/establishments/users" roles={HOTEL_ROLES} defaultRole="HOTEL_COMMERCIAL" />
    </>
  );
}
