// Shared layout for the privacy and terms pages. Text comes from the dictionaries (src/i18n).

type Section = { title: string; body: string };

export function LegalDocument({ title, draft, intro, sections }: { title: string; draft: string; intro: string; sections: Section[] }) {
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{draft}</p>
        <p className="text-slate-300">{intro}</p>
      </header>
      {sections.map((s) => (
        <section key={s.title} className="space-y-2">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          <p className="whitespace-pre-line text-sm leading-6 text-slate-300">{s.body}</p>
        </section>
      ))}
    </article>
  );
}
