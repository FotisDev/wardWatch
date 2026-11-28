import Link from "next/link";
import { ROLE_LABEL, type AppRole } from "@wardwatch/shared";
import { wardName } from "@/i18n/dictionary";
import { getI18n } from "@/i18n/server";
import type { Ward } from "@/lib/session";
import { LocaleSwitch } from "./locale-switch";
import { signOut } from "./login/actions";
import { PushToggle } from "./push-toggle";

const pages = [
  { href: "/", key: "board" },
  { href: "/handover", key: "handover" },
  { href: "/audit", key: "audit" },
] as const;

export async function AppHeader({
  me,
  wards,
  ward,
  path,
}: {
  me: { full_name: string | null; role: string };
  wards: Ward[];
  ward: Ward | null;
  path: string;
}) {
  const { locale, t } = await getI18n();
  const withWard = (href: string, code = ward?.code) => (code ? `${href}?ward=${code}` : href);
  const pill = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm ${
      active ? "bg-neutral-900 text-white dark:bg-white dark:text-black" : "border border-neutral-300 dark:border-neutral-700"
    }`;

  return (
    <header className="space-y-3 border-b border-neutral-200 pb-4 print:hidden dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">WardWatch</h1>
          <p className="text-sm text-neutral-500">
            {me.full_name ?? t.header.signedIn} · {ROLE_LABEL[locale][me.role as AppRole] ?? me.role}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <LocaleSwitch locale={locale} label={t.header.language} />
          <PushToggle />
          <form action={signOut}>
            <button className="rounded-md px-3 py-1.5 text-sm text-neutral-500 hover:text-foreground">{t.header.signOut}</button>
          </form>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex gap-1">
          {pages.map((p) => (
            <Link
              key={p.href}
              href={withWard(p.href)}
              className={`rounded-md px-3 py-1.5 text-sm ${
                p.href === path ? "font-semibold" : "text-neutral-500 hover:text-foreground"
              }`}
            >
              {t.header.nav[p.key]}
            </Link>
          ))}
        </nav>
        {wards.length > 1 && (
          <div className="flex gap-2">
            {wards.map((w) => (
              <Link key={w.id} href={withWard(path, w.code)} className={pill(w.id === ward?.id)}>
                {wardName(t, w)}
              </Link>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}

export async function NoWard({ userId }: { userId: string }) {
  const { t } = await getI18n();
  return (
    <>
      <h2 className="mt-8 text-lg font-semibold">{t.noWard.title}</h2>
      <p className="mt-2 text-sm text-neutral-500">{t.noWard.body}</p>
      <pre className="mt-3 overflow-x-auto rounded-md bg-neutral-100 p-3 text-sm dark:bg-neutral-900">
        {`update public.profiles set role = 'admin' where id = '${userId}';`}
      </pre>
    </>
  );
}
