import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-2xl mx-auto px-5 py-24 text-center">
      <p className="font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-ink-soft">404</p>
      <h1 className="text-3xl sm:text-4xl font-bold mt-3">We couldn&rsquo;t find that story.</h1>
      <p className="mt-3 text-ink-soft leading-relaxed">
        It may have been removed, or the link might be wrong.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center justify-center rounded-full border border-accent text-accent font-sans text-sm font-semibold px-5 py-2 hover:bg-accent-soft transition-colors"
      >
        Back to the feed
      </Link>
    </div>
  );
}
