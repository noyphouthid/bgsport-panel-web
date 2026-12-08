import { Check, ClipboardCheck, Pause, Printer, Scissors, Truck, type LucideIcon } from "lucide-react";

export type StepState = "done" | "now" | "next" | "todo" | "held";

// One icon per production step, each with its own working motion.
const STEPS: { icon: LucideIcon; motion: string; label: string }[] = [
  { icon: Scissors, motion: "motion-safe:animate-step-snip", label: "ວາງ Pattern" },     // snipping
  { icon: Printer, motion: "motion-safe:animate-step-bob", label: "ວາງພ້ອມພິມ" },        // printing
  { icon: ClipboardCheck, motion: "motion-safe:animate-step-bob", label: "ກວດກ່ອນສົ່ງ" }, // reviewing
  { icon: Truck, motion: "motion-safe:animate-step-drive", label: "ສົ່ງໂຮງງານ" },        // driving
];
const STATE_LABELS: Record<StepState, string> = { done: "ສຳເລັດ", now: "ກຳລັງເຮັດ", next: "ພ້ອມເລີ່ມ", todo: "ລໍຖ້າ", held: "ພັກງານ" };

// done: check pops in once; now: the step's icon moves inside a pinging ring;
// next: a breathing green ring invites the start; todo: still and muted; held: amber pause.
// decorative (the stepper, which spells the state out) hides it from screen readers; elsewhere it is labelled.
export function StepIcon({ index, state, size = "md", decorative = true }: { index: number; state: StepState; size?: "md" | "sm"; decorative?: boolean }) {
  const step = STEPS[Math.min(Math.max(index, 0), 3)];
  const Icon = state === "held" ? Pause : step.icon;
  const box = size === "md" ? "h-9 w-9" : "h-7 w-7";
  const glyph = size === "md" ? 18 : 14;
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": `${step.label} · ${STATE_LABELS[state]}`, title: `${step.label} · ${STATE_LABELS[state]}` };
  if (state === "done") return <span {...a11y} className={`flex ${box} flex-none items-center justify-center rounded-full bg-emerald-700 text-white`}>
    <Check size={glyph} strokeWidth={3} className="motion-safe:animate-step-pop" />
  </span>;
  if (state === "now") return <span {...a11y} className={`relative flex ${box} flex-none items-center justify-center`}>
    <span className="absolute inset-0 rounded-full bg-sky-400 opacity-60 motion-safe:animate-ping" />
    <span className={`relative flex ${box} items-center justify-center rounded-full bg-sky-700 text-white`}>
      <Icon size={glyph} className={step.motion} />
    </span>
  </span>;
  const look = state === "next" ? "border-2 border-emerald-600 bg-white text-emerald-700 motion-safe:animate-step-breathe"
    : state === "held" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-500";
  return <span {...a11y} className={`flex ${box} flex-none items-center justify-center rounded-full ${look}`}>
    <Icon size={glyph - 1} />
  </span>;
}
