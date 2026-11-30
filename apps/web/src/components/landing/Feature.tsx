import { Users, QrCode, ClipboardList, BarChart3, Calculator, ClipboardCheck } from 'lucide-react';

const features = [
  { icon: Users, title: 'Teacher and student dashboards', description: 'Teachers manage their lectures and attendance. Students view their lectures, scan a displayed QR code and check their own records.' },
  { icon: QrCode, title: 'QR attendance sessions', description: 'Teachers display a rotating, time-limited QR code for an active lecture. Signed-in students in the lecture roster can submit a scan while the session is open.' },
  { icon: ClipboardList, title: 'Frozen lecture rosters', description: 'A frozen roster records who was eligible for a lecture. Later cohort changes do not silently change that lecture’s attendance denominator.' },
  { icon: BarChart3, title: 'History and reports', description: 'Students review attendance history. Teachers review lecture rosters and reports and export CSV records. Reports flag incomplete historical coverage.' },
  { icon: Calculator, title: 'Attendance forecast planner', description: 'Students can explore a target percentage and remaining classes. The calculation is a forecast based on recorded attendance, not an attendance decision.' },
  { icon: ClipboardCheck, title: 'Optional teacher assistance', description: 'When enabled by the institution, the lecture’s teacher can mark or correct attendance with a reason. Changes retain an audit history.' },
];

export default function Features() {
  return <section id="features" className="scroll-mt-24 px-6 py-20 text-white">
    <div className="mx-auto max-w-6xl">
      <div className="mb-12 text-center">
        <h2 className="mb-4 text-3xl font-extrabold md:text-4xl">Attendance features</h2>
        <p className="mx-auto max-w-2xl text-lg text-gray-400">A shared attendance workflow, with separate views for teachers and students.</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {features.map(({ icon: Icon, title, description }) => <article key={title} className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <Icon aria-hidden="true" className="mb-4 h-8 w-8 text-purple-400" />
          <h3 className="mb-3 text-xl font-semibold">{title}</h3>
          <p className="leading-relaxed text-gray-300">{description}</p>
        </article>)}
      </div>
    </div>
  </section>;
}
