export default function HowItWorks() {
  return <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-24 px-6 py-16">
    <div className="rounded-2xl border border-white/10 bg-white/5 px-8 py-12 md:px-12">
      <h2 className="mb-10 text-center text-3xl font-extrabold md:text-4xl">How Smart Attendance works</h2>
      <ol className="grid gap-9 md:grid-cols-3">
        <li><h3 className="mb-3 text-xl font-semibold text-purple-300">1. Create a lecture</h3><p className="leading-relaxed text-gray-300">The teacher chooses the cohort and creates a lecture.</p></li>
        <li><h3 className="mb-3 text-xl font-semibold text-purple-300">2. Open the QR session</h3><p className="leading-relaxed text-gray-300">Starting attendance freezes the eligible student roster for that lecture. The teacher displays the QR code; students sign in and scan it before the session closes.</p></li>
        <li><h3 className="mb-3 text-xl font-semibold text-purple-300">3. Review attendance</h3><p className="leading-relaxed text-gray-300">Stopping the session closes new scans. Teachers review the roster and reports; students see their recorded attendance and forecast scenarios.</p></li>
      </ol>
    </div>
  </section>;
}
