import { requireSignedIn } from "@/lib/session";
import { roleLabel } from "@/lib/terms";
import { Tour } from "./tour";
import { stepsFor } from "./steps";

export default async function WelcomePage() {
  const u = await requireSignedIn();
  return (
    <div className="mx-auto max-w-xl py-4">
      <p className="mb-2 text-center text-sm font-semibold text-brand-700">Guided tour</p>
      <h1 className="mb-6 text-center text-2xl font-bold">Hare Krishna, {u.selfName.split(" ")[0]}! 🙏</h1>
      <Tour steps={stepsFor(u)} roleTitle={roleLabel(u)} />
    </div>
  );
}
