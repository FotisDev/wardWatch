import Link from "next/link";
import { bedLabel } from "@wardwatch/shared";
import { wardName } from "@/i18n/dictionary";
import { getI18n } from "@/i18n/server";
import { canManage, groupByWard, loadFreeBeds } from "@/lib/beds";
import { loadSession } from "@/lib/session";
import { AppHeader } from "../../app-header";
import { admit } from "./actions";

const input =
  "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-neutral-500 dark:border-neutral-700";

export default async function AdmitPage({
  searchParams,
}: {
  searchParams: Promise<{ bed?: string; ward?: string; error?: string; name?: string; mrn?: string }>;
}) {
  const q = await searchParams;
  const { supabase, me, wards, ward } = await loadSession(q.ward);
  const { locale, t } = await getI18n();
  const header = <AppHeader me={me} wards={wards} ward={ward} path="/patients/new" />;

  if (!canManage(me.role)) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        {header}
        <p className="mt-6 text-sm text-neutral-500">{t.admit.notAllowed}</p>
      </main>
    );
  }

  const beds = await loadFreeBeds(supabase);
  const preselected = beds.find((b) => b.id === q.bed)?.id ?? beds.find((b) => b.ward.id === ward?.id)?.id;
  const groups = groupByWard(beds);

  return (
    <main className="mx-auto max-w-3xl p-6">
      {header}
      <Link href={ward ? `/?ward=${ward.code}` : "/"} className="mt-6 block text-sm text-neutral-500 hover:text-foreground">
        {t.patient.back}
      </Link>
      <h2 className="mt-2 text-2xl font-bold">{t.admit.title}</h2>
      <p className="text-sm text-neutral-500">
        {t.admit.hint}
      </p>

      {q.error && (
        <p className="mt-4 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">{q.error}</p>
      )}

      {beds.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-500">{t.admit.allFull}</p>
      ) : (
        <form action={admit} className="mt-6 max-w-md space-y-4">
          <label className="block text-sm">
            {t.admit.name}
            <input name="display_name" required minLength={2} maxLength={80} defaultValue={q.name} className={input} />
          </label>
          <label className="block text-sm">
            {t.admit.mrn}
            <input
              name="mrn"
              required
              pattern="[A-Za-z0-9\-]{3,20}"
              title={t.admit.mrnHint}
              defaultValue={q.mrn}
              placeholder="MRN-3001"
              className={`${input} uppercase`}
            />
          </label>
          <label className="block text-sm">
            {t.admit.bed}
            <select name="bed_id" required defaultValue={preselected} className={input}>
              {groups.map(([name, list]) => (
                <optgroup key={name} label={wardName(t, list[0]!.ward)}>
                  {list.map((b) => (
                    <option key={b.id} value={b.id}>
                      {bedLabel(b.label, locale)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <fieldset className="text-sm">
            <legend>{t.admit.observations}</legend>
            <label className="mt-1 flex items-center gap-2">
              <input type="radio" name="monitoring" value="spot" defaultChecked /> {t.admit.spot}
            </label>
            <label className="mt-1 flex items-center gap-2">
              <input type="radio" name="monitoring" value="continuous" /> {t.admit.monitor}
            </label>
          </fieldset>
          <button className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white dark:bg-white dark:text-black">
            {t.admit.submit}
          </button>
        </form>
      )}
    </main>
  );
}
