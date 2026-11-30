import { serializeJsonLd } from '@/lib/public-discovery';

const questions = [
  { question: 'How does a student mark attendance?', answer: 'Sign in as a student and scan the QR code displayed by the teacher during an active lecture session. The student must be on that lecture’s frozen roster. A repeated scan does not create a second attendance record.' },
  { question: 'Does a rotating QR code prove physical presence?', answer: 'No. Time-limited QR codes restrict when a scan can be accepted, but they do not independently verify physical presence or prevent every form of sharing. Teachers still need an appropriate classroom attendance process.' },
  { question: 'What happens when the teacher stops a session?', answer: 'New scans are closed. The attendance report uses the lecture’s frozen roster to show recorded attendance and absences, with a coverage notice where historical records are incomplete.' },
  { question: 'Can teachers correct attendance?', answer: 'Teacher assistance is optional and disabled unless the institution enables it. When enabled, the lecture’s teacher can mark or correct an eligible student’s attendance with a reason, and the change is retained in an audit history.' },
  { question: 'Is the attendance planner an official decision?', answer: 'No. The planner calculates a forecast from recorded attendance, a chosen target percentage and remaining classes. It does not change attendance records or establish institutional eligibility.' },
];

export default function FAQ() {
  const schema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions.map(item => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) };
  return <section id="faq" className="mx-auto max-w-4xl scroll-mt-24 px-6 py-16">
    <h2 className="mb-10 text-center text-3xl font-extrabold">Attendance questions</h2>
    <div className="space-y-8">{questions.map(item => <article key={item.question} className="border-b border-white/10 pb-7"><h3 className="mb-3 text-xl font-semibold">{item.question}</h3><p className="leading-relaxed text-gray-300">{item.answer}</p></article>)}</div>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
  </section>;
}
